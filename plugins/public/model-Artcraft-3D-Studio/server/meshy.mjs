import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const API_ROOT = 'https://api.meshy.ai/openapi/v1/image-to-3d'

function providerError(response, body) {
  const detail = body?.message || body?.error || `Meshy 返回 HTTP ${response.status}`
  return new Error(typeof detail === 'string' ? detail : JSON.stringify(detail))
}

export function createMeshyGateway({ apiKey, fetchImpl = fetch, projectsRoot }) {
  if (!apiKey) throw new Error('尚未配置 MESHY_API_KEY')

  async function create(imageDataUri) {
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUri)) {
      throw new Error('仅支持 PNG、JPEG 或 WebP 图片')
    }
    if (Buffer.byteLength(imageDataUri) > 20 * 1024 * 1024) {
      throw new Error('图片不能超过 20 MB')
    }
    const response = await fetchImpl(API_ROOT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: imageDataUri, ai_model: 'meshy-7.1', should_remesh: true }),
    })
    const body = await response.json()
    if (!response.ok) throw providerError(response, body)
    if (!body.result || typeof body.result !== 'string') throw new Error('Meshy 未返回任务 ID')
    return { id: body.result, status: 'PENDING', progress: 0 }
  }

  async function poll(taskId, projectId) {
    const response = await fetchImpl(`${API_ROOT}/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    })
    const body = await response.json()
    if (!response.ok) throw providerError(response, body)
    const status = body.status || 'PENDING'
    const result = { id: taskId, status, progress: Number(body.progress || 0) }
    if (status === 'FAILED' || status === 'CANCELED') {
      result.error = body.task_error?.message || body.message || '生成失败'
    }
    if (status === 'SUCCEEDED') {
      const modelUrl = body.model_urls?.glb
      if (!modelUrl) throw new Error('任务成功，但没有返回 GLB 文件')
      const parsed = new URL(modelUrl)
      if (parsed.protocol !== 'https:' || !(parsed.hostname === 'meshy.ai' || parsed.hostname.endsWith('.meshy.ai'))) {
        throw new Error('Meshy 返回了非预期的模型下载地址')
      }
      const modelResponse = await fetchImpl(modelUrl)
      if (!modelResponse.ok) throw new Error(`GLB 下载失败：HTTP ${modelResponse.status}`)
      const bytes = Buffer.from(await modelResponse.arrayBuffer())
      if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'glTF') throw new Error('下载结果不是有效的 GLB')
      const assetDir = path.join(projectsRoot, projectId, 'assets')
      await mkdir(assetDir, { recursive: true })
      const filename = `meshy-${taskId.replace(/[^a-zA-Z0-9_-]/g, '')}.glb`
      await writeFile(path.join(assetDir, filename), bytes)
      result.assetPath = `/api/assets/${projectId}/${filename}`
    }
    return result
  }

  return { create, poll }
}
