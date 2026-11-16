const csrfToken = document.querySelector('meta[name="csrf-token"]').content;
const $ = (id) => document.getElementById(id);
const STATUS_NAMES = {pending: '待处理', success: '成功', failed: '失败', skipped: '已跳过'};
let mode = 'transfer';
let lastTask = null;
let lastRenderedTask = '';
let selectedRows = new Set();
let folderLoaded = false;
let previewTimer = null;

async function api(path, method = 'GET', body = null) {
  const response = await fetch(path, {
    method,
    headers: method === 'GET' ? {} : {'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken},
    body: body === null ? null : JSON.stringify(body),
    cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求失败');
  return data;
}

function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.add('hidden'), 3500);
}

function setMode(value) {
  mode = value;
  document.querySelectorAll('input[name=mode]').forEach((node) => { node.checked = node.value === mode; });
  const startLabels = {transfer: '开始批量转存', check: '开始链接检测', share: '开始批量分享'};
  $('start-task').textContent = startLabels[mode];
  const isShare = mode === 'share';
  // 对齐桌面端：分享模式下链接框禁用并改标题，不隐藏
  $('links-title').textContent = isShare ? '分享来源目录中的文件'
                                        : '分享链接 · 每行一条，支持 ?pwd=xxxx 或链接后附提取码';
  $('links').disabled = isShare;
  $('custom-mode').disabled = !isShare && mode !== 'transfer';
  $('share-options').classList.toggle('hidden', !isShare);
}

function renderLogin(data) {
  const status = data.status;
  $('login-message').textContent = data.message;
  const connected = status === 'connected';
  $('chrome-login').disabled = status === 'waiting';
  $('browser-login').disabled = status === 'waiting';
  $('cancel-login').disabled = status !== 'waiting';
  $('logout').disabled = !connected && status !== 'expired';
}

function renderChromeStatus(data) {
  $('chrome-status').textContent = data.message;
  $('chrome-check').disabled = data.status === 'checking';
}

function renderTask(task) {
  lastTask = task;
  if (!task) return;
  // 对齐桌面端进度文案：message · completed/total
  $('task-message').textContent = `${task.message} · ${task.completed}/${task.total}`;
  const percent = task.total ? Math.round(task.completed * 100 / task.total) : 0;
  $('progress-fill').style.width = percent + '%';
  const active = task.status === 'running' || task.status === 'paused';
  $('start-task').disabled = active;
  $('pause-task').disabled = !active;
  $('pause-task').textContent = task.status === 'paused' ? '继续' : '暂停';
  $('copy-results').disabled = task.items.length === 0;
  const signature = [task.id, task.status, task.completed, task.total, task.message,
                     ...task.items.map((item) => item.status + item.message)].join('|');
  if (signature === lastRenderedTask) return;
  lastRenderedTask = signature;
  const list = $('result-list');
  list.replaceChildren();
  if (task.items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = '任务准备中，逐条结果即将显示。';
    list.append(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  task.items.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'result-row ' + item.status + (selectedRows.has(index) ? ' selected' : '');
    row.dataset.index = index;
    const status = document.createElement('span');
    status.className = 'cell-status';
    status.textContent = STATUS_NAMES[item.status] || item.status;
    const source = document.createElement('span');
    source.className = 'cell-source';
    source.textContent = item.source;
    const message = document.createElement('span');
    message.className = 'cell-message';
    message.textContent = item.message;
    row.append(status, source, message);
    row.addEventListener('click', () => {
      if (selectedRows.has(index)) {
        selectedRows.delete(index);
        row.classList.remove('selected');
      } else {
        selectedRows.add(index);
        row.classList.add('selected');
      }
    });
    fragment.append(row);
  });
  list.append(fragment);
}

function buildResultLines(indexes) {
  return indexes.map((index) => {
    const item = lastTask.items[index];
    return [STATUS_NAMES[item.status] || item.status, item.source, item.message].join('\t');
  });
}

async function copyToClipboard(lines) {
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    toast('结果已复制');
  } catch (error) {
    toast('复制失败，请检查浏览器剪贴板权限');
  }
}

async function refresh() {
  try {
    const [session, task] = await Promise.all([api('/api/session'), api('/api/tasks/current')]);
    renderLogin(session.login);
    renderChromeStatus(session.chrome);
    if (!folderLoaded) {
      $('folder').value = session.folder || '';
      folderLoaded = true;
    }
    // 目录历史变化时刷新下拉候选
    const datalist = $('folder-history');
    const folderSignature = (session.folders || []).join('\n');
    if (datalist.dataset.signature !== folderSignature) {
      datalist.dataset.signature = folderSignature;
      datalist.replaceChildren(...(session.folders || []).map((folder) => new Option(folder)));
    }
    renderTask(task.task);
  } catch (error) {
    $('login-message').textContent = '本地服务连接中断';
  }
}

async function previewLinks() {
  try {
    const info = await api('/api/links/preview', 'POST', {links: $('links').value});
    $('link-counter').textContent = info.count + ' 条链接';
    const parts = [];
    if (info.duplicates.length) parts.push(info.duplicates.length + ' 条重复');
    if (info.invalid.length) parts.push('无效行：' + info.invalid.slice(0, 8).join('、'));
    $('link-feedback').textContent = parts.join(' · ') || '支持无提取码链接、链接后附提取码和 ?pwd=xxxx。';
    $('link-feedback').classList.toggle('error', info.invalid.length > 0);
  } catch (error) {
    $('link-feedback').textContent = error.message;
  }
}

document.querySelectorAll('input[name=mode]').forEach((node) => node.addEventListener('change', () => setMode(node.value)));
$('links').addEventListener('input', () => {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(previewLinks, 220);
});
$('shutdown-service').addEventListener('click', async () => {
  $('shutdown-service').disabled = true;
  $('shutdown-status').textContent = '正在退出服务…';
  try {
    const result = await api('/api/shutdown', 'POST');
    if (result.waiting) $('shutdown-status').textContent = '任务完成后退出。若任务已暂停，请先恢复。';
  } catch (error) {
    $('shutdown-status').textContent = error.message;
    $('shutdown-service').disabled = false;
  }
});
$('toggle-manual').addEventListener('click', () => $('manual-panel').classList.toggle('hidden'));
$('chrome-login').addEventListener('click', async () => {
  try { await api('/api/login/chrome', 'POST', {}); refresh(); }
  catch (error) { toast(error.message); }
});
$('chrome-check').addEventListener('click', async () => {
  try { await api('/api/login/chrome/check', 'POST', {}); refresh(); }
  catch (error) { toast(error.message); }
});
$('chrome-authorization').addEventListener('click', async () => {
  try { const result = await api('/api/login/chrome/authorization', 'POST', {}); toast(result.message); }
  catch (error) { toast(error.message); }
});
$('browser-login').addEventListener('click', async () => {
  try { await api('/api/login/browser', 'POST', {}); refresh(); }
  catch (error) { toast(error.message); }
});
$('cancel-login').addEventListener('click', async () => {
  try { await api('/api/login/cancel', 'POST', {}); refresh(); }
  catch (error) { toast(error.message); }
});
$('logout').addEventListener('click', async () => {
  try { await api('/api/login/logout', 'POST', {}); refresh(); }
  catch (error) { toast(error.message); }
});
$('manual-login').addEventListener('click', async () => {
  const cookie = $('cookie-input').value;
  $('cookie-input').value = '';
  try { await api('/api/login/manual', 'POST', {cookie}); refresh(); }
  catch (error) { toast(error.message); }
});
$('start-task').addEventListener('click', async () => {
  const request = {mode, folder: $('folder').value, links: $('links').value,
                   trust_env: $('trust-env').checked, custom_mode: $('custom-mode').checked,
                   expiry: $('expiry').value, password: $('password').value,
                   random_password: $('random-password').checked};
  try { await api('/api/tasks', 'POST', request); refresh(); }
  catch (error) { toast(error.message); }
});
$('pause-task').addEventListener('click', async () => {
  if (!lastTask) return;
  const action = lastTask.status === 'paused' ? 'resume' : 'pause';
  try { await api('/api/tasks/' + lastTask.id + '/' + action, 'POST', {}); refresh(); }
  catch (error) { toast(error.message); }
});
$('copy-results').addEventListener('click', () => {
  if (!lastTask || lastTask.items.length === 0) return;
  // 对齐桌面端 Ctrl+C：优先复制选中行，未选中时复制全部
  const indexes = selectedRows.size ? [...selectedRows].sort((a, b) => a - b)
                                   : lastTask.items.map((_, index) => index);
  copyToClipboard(buildResultLines(indexes));
});
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && selectedRows.size) {
    event.preventDefault();
    copyToClipboard(buildResultLines([...selectedRows].sort((a, b) => a - b)));
  }
});
setMode('transfer');
refresh();
setInterval(refresh, 1000);
