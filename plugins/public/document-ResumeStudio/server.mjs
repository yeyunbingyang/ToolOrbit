import http from 'node:http';
import { readFile, writeFile, mkdtemp, rm, access, mkdir, rename, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { personalFiles } from './personal-files.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const requestedPort = Number(process.env.PORT ?? 28700);
// 工作区可通过 RESUME_WORKSPACE_FILE 指向独立的测试文件。
const WORKSPACE_FILE = process.env.RESUME_WORKSPACE_FILE
  ? path.resolve(process.env.RESUME_WORKSPACE_FILE)
  : path.join(ROOT, 'data', 'workspace.json');
const WORKSPACE_LABEL = (() => {
  const relative = path.relative(ROOT, WORKSPACE_FILE);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative)
    ? relative.split(path.sep).join('/')
    : WORKSPACE_FILE;
})();

const files = {
  '/': 'index.html', '/index.html': 'index.html', '/styles.css': 'styles.css', '/resume.css': 'resume.css',
  '/core.js': 'core.js', '/app.js': 'app.js',
  '/pagination.js': 'pagination.js', '/personal-files.js': 'personal-files.js',
  '/sample-resume.json': 'sample-resume.json', '/favicon.png': 'icon.png'
};
const types = {
  '.html': 'text/html;charset=utf-8', '.css': 'text/css;charset=utf-8',
  '.js': 'application/javascript;charset=utf-8', '.json': 'application/json;charset=utf-8', '.png': 'image/png'
};

function send(res, code, body, type = 'application/json;charset=utf-8') {
  res.writeHead(code, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; frame-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors http://127.0.0.1:*"
  });
  res.end(body);
}

function createServer() {
  let workspaceWrites=Promise.resolve();
  const server = http.createServer(async (req, res) => {
    const authority = `127.0.0.1:${server.address().port}`;
    if (req.headers.host !== authority) {
      return send(res, 403, JSON.stringify({ error: '请求地址无效' }));
    }
    const url = new URL(req.url || '/', `http://${authority}`);
    const started = performance.now();
    res.once('finish', () => {
      console.log(`[请求] ${new Date().toISOString()} ${req.method} ${url.pathname} → ${res.statusCode} · ${(performance.now() - started).toFixed(1)} ms`);
    });
    if (req.method === 'POST' && url.pathname === '/api/shutdown') {
      if (req.headers.origin !== `http://127.0.0.1:${server.address().port}`) {
        return send(res, 403, JSON.stringify({ error: '请求来源无效' }));
      }
      res.once('finish', () => {
        server.close();
        server.closeIdleConnections?.();
      });
      return send(res, 200, JSON.stringify({ ok: true }));
    }
    if (url.pathname === '/api/workspace' && req.method === 'GET') {
      if ((req.headers.origin && req.headers.origin !== `http://${authority}`) ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
        return send(res, 403, JSON.stringify({ error: '请求来源无效' }));
      }
      try {
        await workspaceWrites;
        const workspace=JSON.parse(await readFile(WORKSPACE_FILE,'utf8'));
        const savedAt=(await stat(WORKSPACE_FILE)).mtime.toISOString();
        return send(res, 200, JSON.stringify({workspace,file:WORKSPACE_LABEL,savedAt}));
      } catch (error) {
        if (error.code==='ENOENT') return send(res, 204);
        return send(res, 500, JSON.stringify({ error: '读取本机工作区失败' }));
      }
    }
    if (url.pathname === '/api/save' && req.method === 'POST') {
      if (req.headers.origin !== `http://${authority}` || !/^application\/json\b/i.test(req.headers['content-type'] || '')) {
        return send(res, 403, JSON.stringify({ error: '请求来源无效' }));
      }
      let body = '';
      try {
        req.setEncoding('utf8');
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 12_000_000) throw new Error('工作区数据超过 12 MB');
        }
      } catch (error) {
        return send(res, 413, JSON.stringify({ error: error.message }));
      }
      let payload;
      try { payload = JSON.parse(body); } catch { return send(res, 400, JSON.stringify({ error: '工作区 JSON 无法解析' })); }
      const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
      if (!isObject(payload) || !isObject(payload.resume) ||
          ('variants' in payload && !Array.isArray(payload.variants))) {
        return send(res, 400, JSON.stringify({ error: '工作区数据无效' }));
      }
      try {
        const content = JSON.stringify(payload, null, 2);
        const write=workspaceWrites.then(async()=>{
          await mkdir(path.dirname(WORKSPACE_FILE), { recursive: true });
          const temp=`${WORKSPACE_FILE}.${randomUUID()}.tmp`;
          try {
            await writeFile(temp,content,'utf8');
            await rename(temp,WORKSPACE_FILE);
          } finally {
            await rm(temp,{force:true}).catch(()=>{});
          }
        });
        workspaceWrites=write.catch(()=>{});
        await write;
        return send(res, 200, JSON.stringify({ ok: true, file: WORKSPACE_LABEL, bytes: Buffer.byteLength(content), savedAt: new Date().toISOString() }));
      } catch (error) {
        return send(res, 500, JSON.stringify({ error: `写入本地文件失败：${error.message}` }));
      }
    }
    if (url.pathname === '/personal-files') {
      return personalFiles(req, (code, body) => send(res, code, JSON.stringify(body)));
    }
    if (url.pathname === '/preview-pdf' && req.method === 'POST') {
      const origin = req.headers.origin;
      if (origin !== `http://${authority}` || !/^application\/json\b/i.test(req.headers['content-type'] || '')) return send(res,403,'请求来源无效','text/plain;charset=utf-8');
      let tempDir;
      try {
        req.setEncoding('utf8');
        let body=''; for await (const chunk of req) { body+=chunk; if (body.length>5_000_000) throw new Error('简历内容过大'); }
        const {html}=JSON.parse(body); if(typeof html!=='string'||html.length>4_000_000)throw new Error('简历内容无效');
        const candidates=process.platform==='win32'?[path.join(process.env.PROGRAMFILES||'C:\\Program Files','Google/Chrome/Application/chrome.exe'),path.join(process.env['PROGRAMFILES(X86)']||'C:\\Program Files (x86)','Microsoft/Edge/Application/msedge.exe'),path.join(process.env.PROGRAMFILES||'C:\\Program Files','Microsoft/Edge/Application/msedge.exe')]:['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'];
        let browser; for(const candidate of candidates){try{await access(candidate);browser=candidate;break;}catch{}}
        if(!browser)throw new Error('未找到 Chrome 或 Edge，无法生成分页预览');
        tempDir=await mkdtemp(path.join(os.tmpdir(),'resume-preview-'));
        const input=path.join(tempDir,'resume.html'),output=path.join(tempDir,'resume.pdf');
        await writeFile(input,html,'utf8');
        await new Promise((resolve,reject)=>{const child=spawn(browser,['--headless','--disable-gpu','--disable-extensions','--disable-javascript','--no-first-run','--no-pdf-header-footer','--host-resolver-rules=MAP * ~NOTFOUND',`--user-data-dir=${path.join(tempDir,'profile')}`,`--print-to-pdf=${output}`,pathToFileURL(input).href],{windowsHide:true,stdio:'ignore'});const timer=setTimeout(()=>{child.kill();reject(new Error('生成预览超时'));},20000);child.on('error',e=>{clearTimeout(timer);reject(e);});child.on('exit',code=>{clearTimeout(timer);code===0?resolve():reject(new Error('浏览器生成 PDF 失败'));});});
        const pdf=await readFile(output);if(pdf.length<3000)throw new Error('生成的 PDF 为空');
        const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
        if(pages)res.setHeader('X-PDF-Pages',String(pages));
        send(res,200,pdf,'application/pdf');
      } catch(error){send(res,500,String(error.message||error),'text/plain;charset=utf-8');}
      finally{if(tempDir)await rm(tempDir,{recursive:true,force:true}).catch(()=>{});}
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, 'Method Not Allowed', 'text/plain;charset=utf-8');
    }
    const file = files[url.pathname];
    if (!file) return send(res, 404, 'Not Found', 'text/plain;charset=utf-8');
    try {
      const content = await readFile(path.join(ROOT, file));
      send(res, 200, req.method === 'HEAD' ? '' : content, types[path.extname(file)] || 'application/octet-stream');
    } catch {
      return send(res, 500, 'File Error', 'text/plain;charset=utf-8');
    }
  });
  return server;
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = error => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address());
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

async function start() {
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
    throw new Error(`PORT 必须是 0 到 65535 之间的整数，当前值：${process.env.PORT}`);
  }

  const candidates = process.env.PORT !== undefined
    ? [requestedPort]
    : [requestedPort, ...Array.from({ length: 20 }, (_, index) => 28780 + index)];
  let lastError;

  for (const port of [...new Set(candidates)]) {
    const server = createServer();
    try {
      const address = await listen(server, port);
      const url = `http://127.0.0.1:${address.port}`;
      if (port !== requestedPort && requestedPort !== 0) {
        console.log(`提示：原端口 ${requestedPort} 不可用，已自动切换到 ${address.port}。`);
      }
      console.log(`Resume Studio V3.0.2 已启动：${url}`);
      console.log('编辑后自动保存；顶部「保存」或 Ctrl+S 可立即保存。');
      console.log(`工作区位置：${WORKSPACE_LABEL}`);
      console.log('按 Ctrl+C 可停止服务。');

      if (process.env.OPEN_BROWSER === '1' && process.platform === 'win32') {
        const browser = spawn('cmd.exe', ['/c', 'start', '', url], {
          detached: true, stdio: 'ignore', windowsHide: true
        });
        browser.on('error', error => console.error(`浏览器自动打开失败，请手动访问：${url}\n${error.message}`));
        browser.unref();
      }

      server.on('error', error => {
        console.error(`本地服务发生错误：${error.message}`);
        process.exitCode = 1;
      });
      return server;
    } catch (error) {
      lastError = error;
      try { server.close(); } catch { /* server never entered listening state */ }
      if (!['EADDRINUSE', 'EACCES', 'EPERM'].includes(error.code)) throw error;
    }
  }

  console.error(`无法绑定本地端口 ${candidates.join('、')}。最后错误：${lastError?.message || ''}`);
  process.exitCode = 98;
}

start().catch(error => {
  console.error(`\nResume Studio 启动失败：\n${error.message}`);
  process.exitCode = 1;
});
