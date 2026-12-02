import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createMeshyGateway } from './meshy.mjs'
import { createHunyuanGateway } from './hunyuan.mjs'
import { createTencentGateway, signTencentRequest } from './tencent.mjs'

const image = 'data:image/png;base64,aGVsbG8='
const glb = Buffer.alloc(12)
glb.write('glTF', 0)

test('Meshy：提交、处理中、成功下载 GLB', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-meshy-'))
  let pollCount = 0
  const fetchImpl = async (url, init) => {
    if (init?.method === 'POST') {
      assert.equal(JSON.parse(init.body).ai_model, 'meshy-7.1')
      return Response.json({ result: 'task-1' })
    }
    if (url === 'https://assets.meshy.ai/model.glb') return new Response(glb)
    pollCount++
    return Response.json(pollCount === 1
      ? { status: 'IN_PROGRESS', progress: 45 }
      : { status: 'SUCCEEDED', progress: 100, model_urls: { glb: 'https://assets.meshy.ai/model.glb' } })
  }
  const gateway = createMeshyGateway({ apiKey: 'fake-key', fetchImpl, projectsRoot: root })
  assert.equal((await gateway.create(image)).status, 'PENDING')
  assert.equal((await gateway.poll('task-1', 'demo')).status, 'IN_PROGRESS')
  const done = await gateway.poll('task-1', 'demo')
  assert.equal(done.status, 'SUCCEEDED')
  assert.deepEqual(await readFile(path.join(root, 'demo', 'assets', 'meshy-task-1.glb')), glb)
})

test('Meshy：失败状态返回错误', async () => {
  const gateway = createMeshyGateway({ apiKey: 'fake-key', projectsRoot: tmpdir(), fetchImpl: async () => Response.json({ status: 'FAILED', task_error: { message: '模拟失败' } }) })
  assert.deepEqual(await gateway.poll('task-2', 'demo'), { id: 'task-2', status: 'FAILED', progress: 0, error: '模拟失败' })
})

test('Hunyuan3D：本机异步任务可保存 GLB', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-hunyuan-'))
  let pollCount = 0
  const fetchImpl = async (url, init) => {
    if (url.endsWith('/send')) {
      const request = JSON.parse(init.body)
      assert.equal(request.image, 'aGVsbG8=')
      assert.equal(request.texture, true)
      return Response.json({ uid: 'hy-1' })
    }
    pollCount++
    return Response.json(pollCount === 1 ? { status: 'processing' } : { status: 'completed', model_base64: glb.toString('base64') })
  }
  const gateway = createHunyuanGateway({ baseUrl: 'http://localhost:8081', fetchImpl, projectsRoot: root })
  assert.equal((await gateway.create(image)).status, 'PENDING')
  assert.equal((await gateway.poll('hy-1', 'demo')).status, 'IN_PROGRESS')
  assert.equal((await gateway.poll('hy-1', 'demo')).status, 'SUCCEEDED')
  assert.deepEqual(await readFile(path.join(root, 'demo', 'assets', 'hunyuan-hy-1.glb')), glb)
})

test('Hunyuan3D：拒绝远程服务地址并传递失败状态', async () => {
  assert.throws(() => createHunyuanGateway({ baseUrl: 'https://example.com', projectsRoot: tmpdir() }), /仅支持本机/)
  const gateway = createHunyuanGateway({ baseUrl: 'http://localhost:8081', projectsRoot: tmpdir(), fetchImpl: async () => Response.json({ status: 'failed', message: '模拟失败' }) })
  assert.equal((await gateway.poll('hy-2', 'demo')).status, 'FAILED')
})

test('腾讯云：签名请求、处理中与成功下载 GLB', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-tencent-'))
  const seen = []
  const fetchImpl = async (url, init) => {
    if (url.includes('tencentcos.cn')) return new Response(glb)
    assert.match(init.headers.Authorization, /^TC3-HMAC-SHA256 Credential=secret-id\/2026-10-12\/ai3d\/tc3_request/)
    seen.push(init.headers['X-TC-Action'])
    if (seen.length === 1) {
      assert.deepEqual(JSON.parse(init.body), { ImageBase64: 'aGVsbG8=', Model: '3.1' })
      return Response.json({ Response: { JobId: '12345' } })
    }
    if (seen.length === 2) return Response.json({ Response: { Status: 'RUN' } })
    return Response.json({ Response: { Status: 'DONE', ResultFile3Ds: [{ Type: 'GLB', Url: 'https://demo.cos.ap-guangzhou.tencentcos.cn/model.glb' }] } })
  }
  const gateway = createTencentGateway({ secretId: 'secret-id', secretKey: 'secret-key', projectsRoot: root, fetchImpl, now: () => 1791763200 })
  assert.equal((await gateway.create(image, '3.1')).status, 'PENDING')
  assert.equal((await gateway.poll('12345', 'demo')).status, 'IN_PROGRESS')
  assert.equal((await gateway.poll('12345', 'demo')).status, 'SUCCEEDED')
  assert.deepEqual(await readFile(path.join(root, 'demo', 'assets', 'tencent-12345.glb')), glb)
  assert.deepEqual(seen, ['SubmitHunyuanTo3DProJob', 'QueryHunyuanTo3DProJob', 'QueryHunyuanTo3DProJob'])
})

test('腾讯云：失败状态和签名稳定性', async () => {
  const signature = signTencentRequest({ secretId: 'id', secretKey: 'key', payload: '{}', timestamp: 1791763200 })
  assert.match(signature, /SignedHeaders=content-type;host, Signature=[a-f0-9]{64}$/)
  const gateway = createTencentGateway({ secretId: 'id', secretKey: 'key', projectsRoot: tmpdir(), fetchImpl: async () => Response.json({ Response: { Status: 'FAIL', ErrorMessage: '模拟失败' } }) })
  assert.equal((await gateway.poll('12345', 'demo')).error, '模拟失败')
})
