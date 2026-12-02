import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

function localBaseUrl(value) {
  if (!value) throw new Error('尚未配置 HUNYUAN3D_URL')
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('HUNYUAN3D_URL 仅支持本机 HTTP 服务')
  }
  return url.origin
}

function validGlb(bytes) {
  return bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'glTF'
}

export function createHunyuanGateway({ baseUrl, fetchImpl = fetch, projectsRoot }) {
  const base = localBaseUrl(baseUrl)

  async function create(imageDataUri) {
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(imageDataUri)
    if (!match) throw new Error('仅支持 PNG、JPEG 或 WebP 图片')
    if (Buffer.byteLength(imageDataUri) > 20 * 1024 * 1024) throw new Error('图片不能超过 20 MB')
    const response = await fetchImpl(`${base}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: match[2], texture: true, type: 'glb' }),
    })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || body.message || `Hunyuan3D 返回 HTTP ${response.status}`)
    if (!body.uid || typeof body.uid !== 'string') throw new Error('Hunyuan3D 未返回任务 ID')
    return { id: body.uid, status: 'PENDING', progress: 0 }
  }

  async function poll(taskId, projectId) {
    const response = await fetchImpl(`${base}/status/${encodeURIComponent(taskId)}`)
    const body = await response.json()
    if (!response.ok) throw new Error(body.message || body.error || `Hunyuan3D 返回 HTTP ${response.status}`)
    if (body.status === 'error' || body.status === 'failed') return { id: taskId, status: 'FAILED', progress: 0, error: body.message || '本地生成失败' }
    if (body.status !== 'completed') return { id: taskId, status: 'IN_PROGRESS', progress: body.status === 'texturing' ? 80 : 20 }
    const bytes = Buffer.from(body.model_base64 || '', 'base64')
    if (!validGlb(bytes)) throw new Error('Hunyuan3D 返回的模型不是有效 GLB')
    const dir = path.join(projectsRoot, projectId, 'assets')
    await mkdir(dir, { recursive: true })
    const filename = `hunyuan-${taskId.replace(/[^a-zA-Z0-9_-]/g, '')}.glb`
    await writeFile(path.join(dir, filename), bytes)
    return { id: taskId, status: 'SUCCEEDED', progress: 100, assetPath: `/api/assets/${projectId}/${filename}` }
  }

  return { create, poll }
}
