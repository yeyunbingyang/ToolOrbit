(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const dialog = $('personal-files-dialog');
  const actionDialog = $('files-action-dialog');
  const search = $('files-search');
  const nameInput = $('files-name');
  const confirm = $('files-action-confirm');
  const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });
  let directory = '';
  let entries = [];
  let listing = 0;
  let destinationListing = 0;
  let action;
  let busy = false;

  async function request(action, data) {
    const response = await fetch('/personal-files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || '无法连接资料管理服务，请刷新后重试。');
    return result;
  }

  function status(id, message, isError = false) {
    $(id).textContent = message;
    $(id).classList.toggle('error', isError);
  }

  function button(label, onClick, className = 'tiny-btn') {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.textContent = label;
    element.addEventListener('click', onClick);
    return element;
  }

  function join(parent, name) {
    return parent ? parent + '/' + name : name;
  }

  function breadcrumbs(container, current, navigate) {
    const parts = current ? current.split('/') : [];
    const crumbs = ['个人资料', ...parts].map((label, index) => {
      if (index === parts.length) {
        const currentItem = document.createElement('span');
        currentItem.textContent = label;
        currentItem.setAttribute('aria-current', 'location');
        return currentItem;
      }
      return button(label, () => navigate(parts.slice(0, index).join('/')), '');
    });
    container.replaceChildren();
    for (const [index, crumb] of crumbs.entries()) {
      if (index) container.append(' / ');
      container.append(crumb);
    }
  }

  function formatSize(bytes) {
    if (bytes === null) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  }

  async function reveal(path) {
    try {
      await request('reveal', { path });
      status('files-status', '已请求在资源管理器中打开。');
    } catch (error) {
      status('files-status', error.message, true);
    }
  }

  function renderEntries(message) {
    const query = search.value.trim().toLocaleLowerCase();
    const results = entries.filter(entry => entry.name.toLocaleLowerCase().includes(query));
    const rows = results.map(entry => {
      const path = join(directory, entry.name);
      const row = document.createElement('tr');
      const name = row.insertCell();
      name.append(entry.directory ? '▸ ' : '', button(entry.name,
        () => entry.directory ? showDirectory(path) : reveal(path), 'files-name'));
      row.insertCell().textContent = date.format(entry.modified);
      row.insertCell().textContent = formatSize(entry.size);
      row.insertCell().append(
        button('定位', () => reveal(path)),
        button('重命名', () => openAction('rename', entry)),
        button('移动', () => openAction('move', entry))
      );
      return row;
    });
    $('files-list').replaceChildren(...rows);
    status('files-status', message || (results.length ? '显示 ' + results.length + ' 项' :
      query ? '没有匹配的文件。' : '此文件夹为空。'));
  }

  async function showDirectory(relative, message) {
    const version = ++listing;
    $('files-new').disabled = true;
    $('files-reveal').disabled = true;
    search.disabled = true;
    $('files-list').replaceChildren();
    status('files-status', '正在读取文件夹…');
    try {
      const result = await request('list', { path: relative });
      if (version !== listing || !dialog.open) return;
      if (relative !== directory) search.value = '';
      directory = relative;
      entries = result.entries;
      breadcrumbs($('files-path'), directory, showDirectory);
      renderEntries(message);
      $('files-new').disabled = false;
      $('files-reveal').disabled = false;
      search.disabled = false;
    } catch (error) {
      if (version !== listing || !dialog.open) return;
      status('files-status', error.message, true);
    }
  }

  async function browseDestination(relative) {
    const version = ++destinationListing;
    const list = $('files-destination-list');
    list.replaceChildren();
    confirm.disabled = true;
    status('files-action-status', '正在读取文件夹…');
    try {
      const { entries } = await request('list', { path: relative });
      if (version !== destinationListing || !actionDialog.open) return;
      action.target = relative;
      breadcrumbs($('files-destination-path'), relative, browseDestination);
      const folders = entries.filter(entry => entry.directory && join(relative, entry.name) !== action.path);
      list.replaceChildren(...folders.map(entry => {
        const item = document.createElement('li');
        item.append(button(entry.name, () => browseDestination(join(relative, entry.name)), 'files-name'));
        return item;
      }));
      status('files-action-status', folders.length ? '' : '没有可进入的子文件夹。');
      confirm.disabled = relative === directory;
    } catch (error) {
      if (version !== destinationListing || !actionDialog.open) return;
      status('files-action-status', error.message, true);
    }
  }

  function openAction(kind, entry) {
    const moving = kind === 'move';
    action = { kind, path: entry ? join(directory, entry.name) : directory, target: directory };
    $('files-action-title').textContent = { mkdir: '新建文件夹', rename: '重命名', move: '移动到文件夹' }[kind];
    $('files-action-description').textContent = entry ? entry.name : (directory || '个人资料');
    $('files-name-field').hidden = moving;
    $('files-destination-field').hidden = !moving;
    nameInput.disabled = moving;
    nameInput.value = kind === 'rename' ? entry.name : '';
    confirm.textContent = moving ? '移到这里' : kind === 'rename' ? '保存名称' : '创建';
    confirm.disabled = moving;
    status('files-action-status', '');
    actionDialog.showModal();
    if (moving) {
      $('files-destination-path').replaceChildren();
      browseDestination(directory);
    } else {
      nameInput.select();
    }
  }

  $('open-personal-files').addEventListener('click', () => {
    search.value = '';
    breadcrumbs($('files-path'), '', showDirectory);
    dialog.showModal();
    showDirectory('');
  });
  search.addEventListener('input', () => renderEntries());
  $('files-reveal').addEventListener('click', () => reveal(directory));
  $('files-new').addEventListener('click', () => openAction('mkdir'));
  $('files-action-cancel').addEventListener('click', () => { if (!busy) actionDialog.close(); });
  actionDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  $('files-action-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || confirm.disabled) return;
    const { kind, path, target } = action;
    const name = kind === 'move' ? undefined : nameInput.value;
    busy = true;
    confirm.disabled = true;
    $('files-action-cancel').disabled = true;
    $('files-destination-field').inert = true;
    status('files-action-status', '正在处理…');
    try {
      await request(kind === 'mkdir' ? 'mkdir' : 'move', { path, target, name });
      actionDialog.close();
      showDirectory(directory, { mkdir: '已创建文件夹。', rename: '已保存名称。', move: '已移动。' }[kind]);
    } catch (error) {
      status('files-action-status', error.message, true);
      confirm.disabled = false;
    } finally {
      busy = false;
      $('files-action-cancel').disabled = false;
      $('files-destination-field').inert = false;
    }
  });
})();
