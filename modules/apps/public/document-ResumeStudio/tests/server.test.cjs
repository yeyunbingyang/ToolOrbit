const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

function waitForReady(child, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`server startup timed out:\n${output}`)), timeoutMs);
    const onData = chunk => {
      output += chunk.toString();
      const match = output.match(/已启动：(http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        resolve({ url: match[1], output });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', chunk => { output += chunk.toString(); });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited with code ${code}:\n${output}`));
    });
  });
}

test('本地服务在首选端口被占用时自动切换，并提供可由 ToolOrbit 嵌入的简历页面', async t => {
  const busyPort = 28700;
  const blocker = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      blocker.once('error', reject);
      blocker.listen(busyPort, '127.0.0.1', resolve);
    });
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    // 已运行的同端口服务也可用于验证避让，测试不接管该服务。
  }
  const env = { ...process.env, OPEN_BROWSER: '0' };
  delete env.PORT;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.mjs')], {
    cwd: path.join(__dirname, '..'),
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    if (blocker.listening) await new Promise(resolve => blocker.close(resolve));
  });

  const { url, output } = await waitForReady(child);
  assert.match(output, new RegExp(`原端口 ${busyPort} 不可用`));
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-frame-options'), null);
  assert.equal(response.headers.get('content-security-policy').split('; ').find(
    directive => directive.startsWith('frame-ancestors ')
  ), 'frame-ancestors http://127.0.0.1:*');
  assert.match(await response.text(), /HTML RESUME DESIGNER/);
  assert.equal((await fetch(new URL("/data/resume.json", url))).status, 404);
});

test('分页预览仅接受同源请求并生成 PDF', async t => {
  const chrome=path.join(process.env.PROGRAMFILES||'C:\\Program Files','Google/Chrome/Application/chrome.exe');
  if(process.platform!=='win32'||!fs.existsSync(chrome)){t.skip('测试需要已安装 Chrome');return;}
  const child=spawn(process.execPath,[path.join(__dirname,'..','server.mjs')],{cwd:path.join(__dirname,'..'),env:{...process.env,PORT:'0',OPEN_BROWSER:'0'},stdio:['ignore','pipe','pipe']});
  t.after(()=>{if(child.exitCode===null)child.kill();});
  const {url}=await waitForReady(child);
  const options={method:'POST',headers:{'Content-Type':'application/json',Origin:'http://example.com'},body:JSON.stringify({html:'<!doctype html><html><body>Resume preview</body></html>'})};
  assert.equal((await fetch(`${url}/preview-pdf`,options)).status,403);
  options.headers.Origin=url;
  const response=await fetch(`${url}/preview-pdf`,options);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'application/pdf');
  assert.equal(response.headers.get('x-pdf-pages'),'1');
  const pdf=Buffer.from(await response.arrayBuffer());
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
});

test('个人资料操作限于指定目录，移动与重命名拒绝覆盖同名文件', async t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-files-test-'));
  const root = path.join(fixture, '资料');
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(root, '归档'));
  fs.writeFileSync(path.join(root, '说明 & 记录.txt'), '原文');
  fs.writeFileSync(path.join(root, '归档', '记录.txt'), '目标文件原文');
  fs.symlinkSync(fixture, path.join(root, '外部链接'), process.platform === 'win32' ? 'junction' : 'dir');
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.mjs')], {
    env: { ...process.env, PORT: '0', OPEN_BROWSER: '0', RESUME_PERSONAL_FILES_ROOT: root },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => {
    if (child.exitCode === null) child.kill();
    fs.rmSync(fixture, { recursive: true, force: true });
  });
  const { url } = await waitForReady(child);
  const request = (data, origin = url) => fetch(url + '/personal-files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(data)
  });
  const list = { action: 'list', path: '' };
  assert.equal((await fetch(url + '/personal-files')).status, 405);
  assert.equal((await request(list, 'http://example.com')).status, 403);
  assert.equal((await request({ ...list, path: '../' })).status, 400);
  assert.equal((await request({ ...list, path: '外部链接' })).status, 403);
  assert.equal((await request({ action: 'mkdir', path: '', name: 'CON.txt' })).status, 400);
  const response = await request(list);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).entries.map(entry => entry.name), ['归档', '说明 & 记录.txt']);
  assert.equal((await request({ action: 'mkdir', path: '', name: '新目录' })).status, 200);
  assert.equal((await request({ action: 'mkdir', path: '', name: '新目录' })).status, 409);
  if (process.platform !== 'win32') return;
  const move = (relative, target, name) => request({ action: 'move', path: relative, target, name });
  assert.equal((await move('说明 & 记录.txt', '', '记录.txt')).status, 200);
  assert.equal((await move('记录.txt', '归档')).status, 409);
  assert.equal(fs.readFileSync(path.join(root, '记录.txt'), 'utf8'), '原文');
  assert.equal(fs.readFileSync(path.join(root, '归档', '记录.txt'), 'utf8'), '目标文件原文');
  assert.equal((await move('记录.txt', '新目录')).status, 200);
  assert.equal(fs.readFileSync(path.join(root, '新目录', '记录.txt'), 'utf8'), '原文');
  assert.equal((await move('新目录', '新目录')).status, 400);
  assert.equal((await move('新目录', '', '已整理')).status, 200);
  assert.equal(fs.readFileSync(path.join(root, '已整理', '记录.txt'), 'utf8'), '原文');
});

test('手动保存仅接受同源请求并从工作区文件读回数据', async t => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-save-test-'));
  const target = path.join(fixture, 'data', 'workspace.json');
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.mjs')], {
    env: { ...process.env, PORT: '0', OPEN_BROWSER: '0', RESUME_WORKSPACE_FILE: target },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => {
    if (child.exitCode === null) child.kill();
    fs.rmSync(fixture, { recursive: true, force: true });
  });
  const { url } = await waitForReady(child);
  const post = (body, headers = {}) => fetch(url + '/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: url, ...headers },
    body: JSON.stringify(body)
  });
  const payload = { app: 'Resume Studio', version: '3.0', resume: { basics: { name: '保存测试' } }, masterResume: { basics: { name: '保存测试' } }, variants: [], activeVariantId: null };
  const workspaceUrl=url+'/api/workspace';
  assert.equal((await fetch(workspaceUrl)).status, 204);
  assert.equal((await post(payload, { Origin: 'http://example.com' })).status, 403);
  assert.equal((await post({ variants: [] })).status, 400);
  assert.equal((await post({ ...payload, resume: [] })).status, 400);
  assert.ok(!fs.existsSync(target));
  const response = await post(payload);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.ok, true);
  assert.deepEqual(fs.readdirSync(path.dirname(target)),['workspace.json']);
  assert.equal(JSON.parse(fs.readFileSync(target, 'utf8')).resume.basics.name, '保存测试');
  assert.equal((await fetch(workspaceUrl,{headers:{Origin:'http://example.com'}})).status,403);
  assert.equal((await fetch(workspaceUrl,{headers:{'Sec-Fetch-Site':'same-site'}})).status,403);
  assert.deepEqual((await (await fetch(workspaceUrl)).json()).workspace,payload);
  assert.equal((await fetch(url + '/api/save')).status, 404);
});
