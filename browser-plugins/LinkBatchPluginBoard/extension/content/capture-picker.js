(() => {
  if (globalThis.toolOrbitLinkPicker) {
    globalThis.toolOrbitLinkPicker.focus();
    return;
  }

  const host = document.createElement('div');
  host.style.setProperty('all', 'initial', 'important');
  const shadow = host.attachShadow({ mode: 'open' });
  const layer = document.createElement('div');
  const box = document.createElement('section');
  box.setAttribute('aria-label', '网页采集标记');
  box.tabIndex = -1;
  function element(tag, text = '', props = {}) {
    const node = document.createElement(tag);
    node.textContent = text;
    return Object.assign(node, props);
  }
  const header = element('header');
  const closeButton = element('button', '关闭', { type: 'button' });
  header.append(element('h2', '网页采集标记'), closeButton);
  const modes = element('fieldset');
  modes.append(element('legend', '标记方式'));
  for (const [value, caption] of [['similar', '勾选相似'], ['clear', '取消相似'], ['single', '逐个切换']]) {
    const label = element('label');
    label.append(element('input', '', { type: 'radio', name: 'mode', value, checked: value === 'similar' }), element('span', caption));
    modes.append(label);
  }
  const hint = element('p', '', { className: 'hint' });
  const selection = element('div', '', { className: 'selection' });
  const count = element('p', '', { className: 'count' });
  count.setAttribute('aria-live', 'polite');
  const clear = element('button', '取消全部', { type: 'button' });
  selection.append(count, clear);
  const selectedList = element('ol', '', { className: 'selected-list', hidden: true });
  selectedList.setAttribute('aria-label', '已标记链接');
  const directoryPanel = element('details', '', { className: 'directory-panel' });
  const directorySummary = element('summary');
  const directoryInfo = element('p', '', { className: 'hint' });
  const directoryList = element('ul', '', { className: 'directory-list' });
  directoryList.setAttribute('aria-label', '目录中未选的站内页面');
  const addDirectory = element('button', '加入本次', { type: 'button', disabled: true });
  directoryPanel.append(directorySummary, directoryInfo, directoryList, addDirectory);
  const footer = element('footer');
  const status = element('p', '', { className: 'status' });
  status.setAttribute('role', 'status');
  const task = element('a', '查看采集任务', { className: 'task', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const collect = element('button', '', { type: 'button', className: 'primary' });
  footer.append(status, task, collect);
  box.append(header, modes, hint, selection, selectedList, directoryPanel, footer);
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host{all:initial;color-scheme:light}
    *,*::before,*::after{box-sizing:border-box}
    section{position:fixed;z-index:2147483647;inset:auto 16px 16px auto;width:min(360px,calc(100vw - 32px));
      max-height:calc(100dvh - 32px);overflow:auto;padding:15px 16px;background:#fff;color:#1c293b;
      border:1px solid #c5d1e0;border-radius:11px;box-shadow:0 9px 28px #16284624;
      font:14px/1.45 system-ui,"Microsoft YaHei",sans-serif}
    header,.selection{display:flex;justify-content:space-between;align-items:center;gap:10px}
    h2,p{margin:0}
    h2{font-size:16px;font-weight:700}
    fieldset{min-width:0;margin:12px 0 0;padding:0;border:0;display:flex;flex-wrap:wrap;gap:5px}
    legend{margin-bottom:5px;padding:0;color:#43546b;font-size:12px}
    label{position:relative;cursor:pointer}
    fieldset label input{position:absolute;width:1px;height:1px;opacity:0}
    fieldset label span,button,.task{display:inline-flex;align-items:center;justify-content:center;min-height:32px;
      padding:4px 9px;border:1px solid #c5d1e0;border-radius:6px;background:#fff;color:inherit;font:inherit;cursor:pointer}
    fieldset label input:checked + span{background:#e9f1ff;border-color:#648bd2;color:#13428d;font-weight:650}
    fieldset label input:focus-visible + span,summary:focus-visible,button:focus-visible,.task:focus-visible{outline:2px solid #194ed1;outline-offset:2px}
    button:hover,.task:hover,fieldset label:hover span{border-color:#648bd2;background:#f0f5ff}
    button:disabled{opacity:.62;cursor:default}
    .hint,.status{color:#43546b;font-size:12px}
    .hint{margin-top:8px}
    .selection{margin:12px 0;padding-top:9px;border-top:1px solid #dbe3ed}
    .count{font-weight:650;font-variant-numeric:tabular-nums}
    .selected-list{margin:0 0 12px;padding:0 3px;max-height:min(164px,28dvh);overflow:auto;list-style:none}
    .selected-list li{display:flex;align-items:center;gap:5px;padding:5px 0;border-top:1px solid #dbe3ed}
    .selected-list li:first-child{border-top:0}
    .link-number{flex-shrink:0;min-width:31px;padding:2px 4px;border-radius:4px;background:#e9f1ff;color:#13428d;
      text-align:center;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums}
    .selected-link{min-width:0;flex:1;display:grid;gap:1px;font-size:13px}
    .selected-link>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .selected-link small{font-size:11px;color:#43546b}
    .selected-list button{flex-shrink:0;padding-inline:6px;font-size:12px}
    .directory-panel{padding:8px 0;margin:0 0 9px;border-top:1px solid #dbe3ed}
    .directory-panel summary{font-weight:650;font-size:13px;cursor:pointer}
    .directory-list{padding:0;margin:6px 0;max-height:min(132px,24dvh);overflow:auto;list-style:none}
    .directory-list label{display:grid;grid-template-columns:auto minmax(0,1fr);gap:7px;align-items:start;padding:4px 0}
    .directory-list span{overflow-wrap:anywhere}
    .directory-list small{display:block;color:#43546b;font-size:11px}
    .primary,.task{width:100%;min-height:37px;text-decoration:none}
    .primary{background:#194ed1;border-color:#194ed1;color:#fff;font-weight:650}
    .primary:hover:not(:disabled){background:#153fb0}
    .status:not(:empty){margin-bottom:7px}
    .status.error{color:#a12927}
    [hidden]{display:none!important}
    .outline{position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #194ed1;
      background:#194ed120;border-radius:3px}
    .outline.hover{border:2px dashed #194ed1;background:transparent}
    .outline .link-number{position:absolute;inset:-2px auto auto calc(100% + 5px);background:#194ed1;color:#fff}
    .outline .link-number.before{inset-inline:auto calc(100% + 5px)}
    .outline .link-number.inside{inset-inline:auto 0}
  `);
  shadow.adoptedStyleSheets = [style];
  shadow.append(layer, box);
  document.documentElement.append(host);

  const chosen = new Map();
  const positions = new Map();
  const events = new AbortController();
  const modeInput = () => modes.querySelector('input:checked').value;
  const directoryChoices = new Set();
  let directory;
  let missing = [];
  let directoryRevision;
  let directoryTimer;
  let sending = false;
  let requestId;
  let hovering;
  let queuedFrame = 0;

  function address(link, includeCurrent = false) {
    if (!link?.matches('a[href]')) return;
    const href = link.getAttribute('href').trim();
    if (!href || href.startsWith('#')) return;
    try {
      const url = new URL(link.href);
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== location.origin || url.username || url.password) return;
      url.hash = '';
      for (const name of [...url.searchParams.keys()]) if (/^(utm_.+|gclid|fbclid|msclkid)$/i.test(name)) url.searchParams.delete(name);
      const current = new URL(location.href);
      current.hash = '';
      for (const name of [...current.searchParams.keys()]) if (/^(utm_.+|gclid|fbclid|msclkid)$/i.test(name)) current.searchParams.delete(name);
      if ((includeCurrent || url.href !== current.href) && url.href.length <= 2048) return url.href;
    } catch { /* 忽略无法解析的链接。 */ }
  }

  function shape(node) {
    return JSON.stringify([node.localName, [...node.classList].sort(), Array.from(node.children, child => child.localName)]);
  }

  function similar(sample) {
    let branch = sample;
    const positions = [];
    const sampleShape = shape(sample);
    // 从链接向上查找最近的重复容器，保留链接在重复结构中的相对位置。
    for (let depth = 0; depth < 4; depth++) {
      const parent = branch.parentElement;
      if (!parent || parent === document.documentElement || parent === document.body) break;
      const branchShape = shape(branch);
      const group = new Map();
      for (const sibling of parent.children) {
        if (shape(sibling) !== branchShape) continue;
        let link = sibling;
        for (let i = positions.length - 1; i >= 0 && link; i--) link = link.children[positions[i]];
        if (!link || shape(link) !== sampleShape || !link.getClientRects().length || getComputedStyle(link).visibility !== 'visible') continue;
        const url = address(link);
        if (url) group.set(url, linkLabel(link, url));
      }
      if (group.size > 1) return group;
      positions.push(Array.prototype.indexOf.call(parent.children, branch));
      branch = parent;
    }
    const url = address(sample);
    return new Map([[url, linkLabel(sample, url)]]);
  }

  function linkLabel(link, url) {
    return (link.getAttribute('aria-label')?.trim() || link.textContent?.trim() ||
      link.querySelector('img[alt]')?.alt.trim() || new URL(url).pathname).replace(/\s+/g, ' ').slice(0, 160);
  }

  function draw() {
    queuedFrame = 0;
    const paint = document.createDocumentFragment();
    const links = chosen.size ? document.querySelectorAll('a[href]') : hovering ? [hovering] : [];
    for (const link of links) {
      const number = positions.get(address(link, true));
      if ((!number && link !== hovering) || !link.isConnected || getComputedStyle(link).visibility !== 'visible') continue;
      let showNumber = Boolean(number);
      for (const rect of link.getClientRects()) {
        if (!(rect.width && rect.height && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth)) continue;
        const outline = document.createElement('div');
        outline.className = number ? 'outline' : 'outline hover';
        Object.assign(outline.style, { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
        if (showNumber) {
          const badge = numberBadge(number);
          if (rect.right + 44 > innerWidth) badge.classList.add(rect.left >= 44 ? 'before' : 'inside');
          badge.setAttribute('aria-hidden', 'true');
          outline.append(badge);
          showNumber = false;
        }
        paint.append(outline);
      }
    }
    layer.replaceChildren(paint);
  }

  function redraw() {
    if (!queuedFrame) queuedFrame = requestAnimationFrame(draw);
  }

  function numberBadge(number) {
    return element('span', String(number).padStart(3, '0'), { className: 'link-number' });
  }

  function report(message = '', error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  function updateDirectoryControls() {
    addDirectory.disabled = sending || !directoryChoices.size || chosen.size + directoryChoices.size > 1000;
    directoryInfo.textContent = [!directory.navigation ? '可在原网页直接标记链接。' : '',
      directory.external ? '外部链接 ' + directory.external + ' 个' : '',
      directory.truncated ? '目录超出核对范围，显示可识别的前部分条目' : '',
      chosen.size + directoryChoices.size > 1000 ? '每次最多标记 1000 个链接' : ''].filter(Boolean).join(' · ');
    directoryInfo.hidden = !directoryInfo.textContent;
    for (const box of directoryList.querySelectorAll('input')) box.disabled = sending;
  }

  function refreshDirectory() {
    directory = globalThis.toolOrbitReadDirectory();
    missing = [...directory.targets].filter(([url]) => !chosen.has(url));
    const title = directory.navigation ? '目录中有 ' + missing.length + ' 个站内页面未选' : '当前页未识别到目录';
    directorySummary.textContent = title;
    directoryList.hidden = addDirectory.hidden = !missing.length;
    const revision = JSON.stringify(missing);
    if (revision === directoryRevision) { updateDirectoryControls(); return; }
    directoryRevision = revision;
    const valid = new Set(missing.map(([address]) => address));
    for (const address of directoryChoices) if (!valid.has(address)) directoryChoices.delete(address);
    const rows = document.createDocumentFragment();
    for (const [url, title] of missing) {
      const row = element('li');
      const label = element('label');
      const input = element('input', '', { type: 'checkbox', checked: directoryChoices.has(url) });
      const name = element('span', title);
      name.append(element('small', new URL(url).pathname));
      input.addEventListener('change', () => {
        if (input.checked) directoryChoices.add(url); else directoryChoices.delete(url);
        updateDirectoryControls();
      });
      label.append(input, name);
      row.append(label);
      rows.append(row);
    }
    directoryList.replaceChildren(rows);
    updateDirectoryControls();
  }

  function update() {
    hint.textContent = {
      similar: '点一个样本链接，自动勾选同组相似链接。',
      clear: '点一个样本链接，取消同组相似链接。',
      single: '单击同站链接，切换它的勾选状态。'
    }[modeInput()];
    count.textContent = '已标记 ' + chosen.size + ' 个链接';
    clear.disabled = sending || !chosen.size;
    collect.disabled = sending || !chosen.size;
    collect.textContent = sending ? '提交中…' : chosen.size === 1 ? '确认采集 1 个链接' : '确认并开始采集';
    collect.hidden = !task.hidden;
    for (const button of selectedList.querySelectorAll('button')) button.disabled = sending;
    updateDirectoryControls();
    redraw();
  }

  function updateSelectedList() {
    const rows = document.createDocumentFragment();
    const count = chosen.size;
    positions.clear();
    for (const [url, label] of chosen) {
      const position = positions.size;
      positions.set(url, position + 1);
      const row = element('li');
      const title = element('span', '', { className: 'selected-link' });
      const path = new URL(url).pathname;
      title.append(element('span', label, { title: label }), element('small', path, { title: path }));
      const keep = element('button', '仅保留', { type: 'button', hidden: count === 1 });
      keep.setAttribute('aria-label', '仅保留 ' + label);
      keep.addEventListener('click', event => {
        if (!event.isTrusted || sending) return;
        chosen.clear();
        chosen.set(url, label);
        changed();
        collect.focus();
      });
      const remove = element('button', '取消', { type: 'button' });
      remove.setAttribute('aria-label', '取消 ' + label);
      remove.addEventListener('click', event => {
        if (!event.isTrusted || sending) return;
        chosen.delete(url);
        changed();
        const next = selectedList.children[Math.min(position, selectedList.children.length - 1)];
        (next?.lastElementChild ?? modes.querySelector('input:checked')).focus();
      });
      row.append(numberBadge(position + 1), title, keep, remove);
      rows.append(row);
    }
    selectedList.replaceChildren(rows);
    selectedList.hidden = !count;
  }

  function changed() {
    requestId = undefined;
    task.hidden = true;
    report();
    updateSelectedList();
    refreshDirectory();
    update();
  }

  function linkFrom(event) {
    if (event.composedPath().includes(host) || !(event.target instanceof Element)) return;
    return event.target.closest('a[href]');
  }

  function pick(event) {
    if (!task.hidden || !event.isTrusted || event.altKey || event.metaKey || event.ctrlKey || event.button !== 0) return;
    const link = linkFrom(event);
    const url = address(link);
    if (!url) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (sending) return;
    const mode = modeInput();
    const urls = mode === 'single' ? new Map([[url, linkLabel(link, url)]]) : similar(link);
    if (mode === 'clear' || (mode === 'single' && chosen.has(url))) {
      for (const address of urls.keys()) chosen.delete(address);
    } else {
      if (new Set([...chosen.keys(), ...urls.keys()]).size > 1000) {
        report('每次最多标记 1000 个链接，请分批采集。', true);
        return;
      }
      for (const [address, label] of urls) if (!chosen.has(address)) chosen.set(address, label);
    }
    changed();
  }

  function close() {
    events.abort();
    observer.disconnect();
    clearTimeout(directoryTimer);
    cancelAnimationFrame(queuedFrame);
    host.remove();
    delete globalThis.toolOrbitLinkPicker;
  }

  const observer = new MutationObserver(records => {
    redraw();
    if (directoryPanel.hidden || directoryTimer || !records.some(record => record.type === 'childList' || record.attributeName === 'href')) return;
    directoryTimer = setTimeout(() => { directoryTimer = undefined; refreshDirectory(); }, 140);
  });
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['class', 'style', 'href', 'hidden'] });
  globalThis.toolOrbitLinkPicker = box;
  const listener = { capture: true, signal: events.signal };
  window.addEventListener('click', pick, listener);
  window.addEventListener('pointerover', event => {
    const link = linkFrom(event);
    hovering = address(link) ? link : undefined;
    redraw();
  }, listener);
  window.addEventListener('pointerout', event => {
    if (!event.relatedTarget) { hovering = undefined; redraw(); }
  }, listener);
  window.addEventListener('scroll', redraw, { ...listener, passive: true });
  window.addEventListener('resize', redraw, listener);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented) close();
  }, { signal: events.signal });

  box.addEventListener('change', update);
  closeButton.addEventListener('click', event => { if (event.isTrusted) close(); });
  clear.addEventListener('click', event => {
    if (!event.isTrusted) return;
    chosen.clear();
    changed();
    modes.querySelector('input:checked').focus();
  });
  directoryPanel.addEventListener('toggle', () => {
    if (directoryPanel.open) refreshDirectory();
  });
  addDirectory.addEventListener('click', event => {
    if (!event.isTrusted || addDirectory.disabled) return;
    for (const [url, title] of missing) if (directoryChoices.has(url)) chosen.set(url, title);
    directoryChoices.clear();
    changed();
    collect.focus();
  });
  collect.addEventListener('click', async event => {
    if (!event.isTrusted || !chosen.size || sending) return;
    sending = true;
    refreshDirectory();
    // 普通 HTTP 页面也可使用随机字节生成提交编号。
    requestId ??= 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, letter => {
      const digit = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
      return (letter === 'x' ? digit : (digit & 3) | 8).toString(16);
    });
    report();
    update();
    try {
      const result = await chrome.runtime.sendMessage({ type: 'collect', urls: [...chosen.keys()], navigation: directory.navigation, requestId });
      if (!result?.task) throw new Error(result?.error || '未收到本机服务响应，可以重试提交。');
      chosen.clear();
      updateSelectedList();
      task.href = result.task;
      task.hidden = false;
      modes.hidden = hint.hidden = selection.hidden = directoryPanel.hidden = true;
      report('采集任务已提交。');
    } catch (error) {
      report(error.message || '提交失败，可以重试。', true);
    } finally {
      sending = false;
      update();
    }
  });
  refreshDirectory();
  update();
  box.focus();
})();
