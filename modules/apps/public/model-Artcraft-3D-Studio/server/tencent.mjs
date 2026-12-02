import { createHash, createHmac } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const HOST = 'ai3d.tencentcloudapi.com'
const SERVICE = 'ai3d'
const VERSION = '2025-05-13'
const CONTENT_TYPE = 'application/json; charset=utf-8'

function hash(value) { return createHash('sha256').update(value).digest('hex') }
function hmac(key, value) { return createHmac('sha256', key).update(value).digest() }

// 腾讯云 API 3.0 的 TC3-HMAC-SHA256 签名；密钥只在本地服务端使用。
export function signTencentRequest({ secretId, secretKey, payload, timestamp }) {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  const scope = `${date}/${SERVICE}/tc3_request`
  const canonical = `POST\n/\n\ncontent-type:${CONTENT_TYPE}\nhost:${HOST}\n\ncontent-type;host\n${hash(payload)}`
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${scope}\n${hash(canonical)}`
  const dateKey = hmac(`TC3${secretKey}`, date)
  const serviceKey = hmac(dateKey, SERVICE)
  const signingKey = hmac(serviceKey, 'tc3_request')
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
  return `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`
}

export function createTencentGateway({ secretId, secretKey, region = 'ap-guangzhou', fetchImpl = fetch, projectsRoot, now = () => Math.floor(Date.now() / 1000) }) {
  if (!secretId || !secretKey) throw new Error('尚未配置 TENCENTCLOUD_SECRET_ID 和 TENCENTCLOUD_SECRET_KEY')

  async function request(action, params) {
    const payload = JSON.stringify(params)
    const timestamp = now()
    const response = await fetchImpl(`https://${HOST}/`, {
      method: 'POST',
      headers: {
        'Content-Type': CONTENT_TYPE,
        'X-TC-Action': action,
        'X-TC-Version': VERSION,
        'X-TC-Region': region,
        'X-TC-Timestamp': String(timestamp),
        Authorization: signTencentRequest({ secretId, secretKey, payload, timestamp }),
      },
      body: payload,
    })
    const body = await response.json()
    if (!response.ok || body.Response?.Error) {
      throw new Error(body.Response?.Error?.Message || body.message || `腾讯云返回 HTTP ${response.status}`)
    }
    if (!body.Response) throw new Error('腾讯云响应格式无效')
    return body.Response
  }

  async function create(imageDataUri, model = '3.1') {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(imageDataUri)
    if (!match) throw new Error('仅支持 PNG、JPEG 或 WebP 图片')
    if (Buffer.from(match[2], 'base64').length > 6 * 1024 * 1024) throw new Error('腾讯云输入图片不能超过 6 MB')
    if (!['3.0', '3.1'].includes(model)) throw new Error('不支持的混元生 3D 模型版本')
    const result = await request('SubmitHunyuanTo3DProJob', { ImageBase64: match[2], Model: model })
    if (!result.JobId) throw new Error('腾讯云未返回任务 ID')
    return { id: String(result.JobId), status: 'PENDING', progress: 0 }
  }

  async function poll(taskId, projectId) {
    const result = await request('QueryHunyuanTo3DProJob', { JobId: taskId })
    if (result.Status === 'FAIL') return { id: taskId, status: 'FAILED', progress: 0, error: result.ErrorMessage || result.ErrorCode || '生成失败' }
    if (result.Status === 'WAIT') return { id: taskId, status: 'PENDING', progress: 0 }
    if (result.Status === 'RUN') return { id: taskId, status: 'IN_PROGRESS', progress: 50 }
    if (result.Status !== 'DONE') throw new Error(`未知的腾讯云任务状态：${result.Status}`)
    const file = result.ResultFile3Ds?.find(item => item.Type?.toUpperCase() === 'GLB')
    if (!file?.Url) throw new Error('任务成功，但没有返回 GLB 文件')
    const url = new URL(file.Url)
    if (url.protocol !== 'https:' || !(url.hostname.endsWith('.tencentcos.cn') || url.hostname.endsWith('.myqcloud.com'))) {
      throw new Error('腾讯云返回了非预期的 GLB 下载地址')
    }
    const download = await fetchImpl(file.Url)
    if (!download.ok) throw new Error(`GLB 下载失败：HTTP ${download.status}`)
    const bytes = Buffer.from(await download.arrayBuffer())
    if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'glTF') throw new Error('下载结果不是有效的 GLB')
    const dir = path.join(projectsRoot, projectId, 'assets')
    await mkdir(dir, { recursive: true })
    const filename = `tencent-${taskId.replace(/[^a-zA-Z0-9_-]/g, '')}.glb`
    await writeFile(path.join(dir, filename), bytes)
    return { id: taskId, status: 'SUCCEEDED', progress: 100, assetPath: `/api/assets/${projectId}/${filename}` }
  }

  return { create, poll }
}
