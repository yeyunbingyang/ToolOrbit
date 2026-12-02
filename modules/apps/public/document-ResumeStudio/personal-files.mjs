import { spawn } from 'node:child_process';
import { lstat, mkdir, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

const root = process.env.RESUME_PERSONAL_FILES_ROOT || '';

class FileError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validateName(name) {
  if (typeof name !== 'string' || !name || name.length > 255 ||
      /[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(name)) {
    throw new FileError(400, '请输入有效的文件或文件夹名称。');
  }
  return name;
}

async function resolveEntry(relative) {
  if (typeof relative !== 'string') throw new FileError(400, '目录路径无效。');
  if (!root || !path.isAbsolute(root)) throw new FileError(503, '个人资料目录不可用。');
  const base = await realpath(root).catch(() => { throw new FileError(503, '个人资料目录不可用。'); });
  let absolute = base;
  let info = await lstat(absolute);
  for (const segment of relative ? relative.split('/') : []) {
    absolute = path.join(absolute, validateName(segment));
    info = await lstat(absolute);
    if (info.isSymbolicLink()) throw new FileError(403, '此入口指向链接，无法在这里操作。');
  }
  const resolved = await realpath(absolute);
  const fromRoot = path.relative(base, resolved);
  if (fromRoot === '..' || fromRoot.startsWith('..' + path.sep) || path.isAbsolute(fromRoot)) {
    throw new FileError(403, '只能操作个人资料目录中的文件。');
  }
  return { absolute: resolved, info };
}

async function resolveDirectory(relative) {
  const entry = await resolveEntry(relative);
  if (!entry.info.isDirectory()) throw new FileError(400, '目标必须是文件夹。');
  return entry.absolute;
}

async function listDirectory(relative) {
  const directory = await resolveDirectory(relative);
  const children = await readdir(directory, { withFileTypes: true });
  const entries = [];
  for (const child of children) {
    if (!child.isFile() && !child.isDirectory()) continue;
    let info;
    try {
      info = await lstat(path.join(directory, child.name));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (!info.isFile() && !info.isDirectory()) continue;
    entries.push({
      name: child.name, directory: info.isDirectory(),
      size: info.isFile() ? info.size : null, modified: info.mtimeMs
    });
  }
  entries.sort((a, b) => Number(b.directory) - Number(a.directory) ||
    a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
  return { entries };
}

function reveal(absolute, directory) {
  if (process.platform !== 'win32') throw new FileError(501, '资源管理器定位仅支持 Windows。');
  const explorer = path.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe');
  const args = directory ? [absolute] : ['/select,', absolute];
  return new Promise((resolve, reject) => {
    const child = spawn(explorer, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve({}); });
  });
}

async function moveEntry(relative, targetDirectory, name) {
  if (process.platform !== 'win32') throw new FileError(501, '重命名和移动仅支持 Windows。');
  if (!relative) throw new FileError(400, '无法移动个人资料根目录。');
  const { absolute, info } = await resolveEntry(relative);
  const directory = await resolveDirectory(targetDirectory);
  const destination = path.join(directory, validateName(name ?? path.basename(absolute)));
  if (destination === absolute) return {};
  const childPath = path.relative(absolute, destination);
  if (info.isDirectory() && childPath && !path.isAbsolute(childPath) &&
      childPath !== '..' && !childPath.startsWith('..' + path.sep)) {
    throw new FileError(400, '无法将文件夹移入它自己的子目录。');
  }
  // Windows 的 File.Move 和 Directory.Move 在目标已存在时拒绝覆盖。
  const mover = info.isDirectory() ? 'Directory' : 'File';
  const command = "try { [System.IO." + mover + "]::Move($env:RESUME_MOVE_SOURCE, $env:RESUME_MOVE_TARGET) }" +
    " catch { if ($_.Exception.InnerException.HResult -in @(-2147024816,-2147024713) -or" +
    " [System.IO.File]::Exists($env:RESUME_MOVE_TARGET) -or [System.IO.Directory]::Exists($env:RESUME_MOVE_TARGET)) { exit 3 }; exit 1 }";
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  await new Promise((resolve, reject) => {
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', command], {
      windowsHide: true, stdio: 'ignore',
      env: { ...process.env, RESUME_MOVE_SOURCE: absolute, RESUME_MOVE_TARGET: destination }
    });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) resolve();
      else if (code === 3) reject(new FileError(409, '目标位置已有同名文件或文件夹。'));
      else reject(new FileError(409, '无法完成操作，请检查文件是否被占用或目录是否可写。'));
    });
  });
  return {};
}

export async function personalFiles(req, send) {
  if (req.method !== 'POST') return send(405, { error: '请求方法无效。' });
  const address = req.socket.localAddress;
  const origin = 'http://' + address + ':' + req.socket.localPort;
  if (req.headers.host !== origin.slice(7) || req.headers.origin !== origin ||
      !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    return send(403, { error: '请从本地 Resume Studio 页面访问个人资料。' });
  }
  try {
    req.setEncoding('utf8');
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 32_768) return send(413, { error: '请求过大。' });
    }
    let data;
    try { data = JSON.parse(body); } catch { throw new FileError(400, '请求格式无效。'); }
    const relative = data?.path;
    let result;
    switch (data?.action) {
      case 'list':
        result = await listDirectory(relative);
        break;
      case 'mkdir':
        await mkdir(path.join(await resolveDirectory(relative), validateName(data.name)));
        result = {};
        break;
      case 'move':
        result = await moveEntry(relative, data.target, data.name);
        break;
      case 'reveal': {
        const { absolute, info } = await resolveEntry(relative);
        result = await reveal(absolute, info.isDirectory());
        break;
      }
      default:
        throw new FileError(400, '无法识别的文件操作。');
    }
    return send(200, result);
  } catch (error) {
    if (error instanceof FileError) return send(error.status, { error: error.message });
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return send(404, { error: '文件或文件夹已不存在。' });
    if (error.code === 'EEXIST') return send(409, { error: '目标位置已有同名文件或文件夹。' });
    if (['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) return send(409, { error: '文件被占用或当前目录无法访问。' });
    return send(500, { error: '无法访问个人资料，请重试。' });
  }
}
