import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Invoke } from './catalog';
import { WorkspaceHeading } from './workspace-heading';

type Folder = { id: string; parent: string | null; name: string };
type Bookmark = { id: string; parent: string | null; name: string; url: string };
type State = { revision: number; folders: Folder[]; bookmarks: Bookmark[] };
type Item = { name: string; url: string; path: string[] };
type Editor = { kind: 'folder' | 'bookmark'; id: string | null; name: string; url: string; parent: string | null };
const empty: State = { revision: 0, folders: [], bookmarks: [] };
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

function BookmarkDialog({ children, cancel, busy }: { children: React.ReactNode; cancel: () => void; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="catalog-dialog" aria-labelledby="bookmark-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) cancel(); }}>{children}</dialog>;
}

function parseHtml(text: string): Item[] {
  if (!/^\s*<!DOCTYPE NETSCAPE-Bookmark-file-1>/i.test(text)) throw new Error('请选择浏览器导出的书签 HTML。');
  const document = new DOMParser().parseFromString(text, 'text/html');
  const entries = Array.from(document.querySelectorAll('dl a[href]')).flatMap(anchor => {
    const url = anchor.getAttribute('href')?.trim() ?? '';
    try { if (!['http:', 'https:'].includes(new URL(url).protocol)) return []; } catch { return []; }
    const path: string[] = [];
    for (let element = anchor.parentElement; element; element = element.parentElement) {
      if (element.tagName !== 'DL') continue;
      let heading = element.previousElementSibling;
      while (heading?.tagName === 'P') heading = heading.previousElementSibling;
      if (heading?.tagName !== 'H3' && element.parentElement?.tagName === 'DT') {
        heading = Array.from(element.parentElement.children).find(child => child.tagName === 'H3') ?? null;
      }
      const name = heading?.tagName === 'H3' ? heading.textContent?.trim() : '';
      if (name) path.unshift(name);
    }
    return [{ name: anchor.textContent?.trim() || url, url, path }];
  });
  const directories = Array.from(document.querySelectorAll('dl h3')).flatMap(heading => {
    const name = heading.textContent?.trim();
    if (!name) return [];
    const path: string[] = [name];
    for (let element = heading.parentElement; element; element = element.parentElement) {
      if (element.tagName !== 'DL') continue;
      let parent = element.previousElementSibling;
      while (parent?.tagName === 'P') parent = parent.previousElementSibling;
      if (parent?.tagName !== 'H3' && element.parentElement?.tagName === 'DT') parent = Array.from(element.parentElement.children).find(child => child.tagName === 'H3') ?? null;
      if (parent?.tagName === 'H3' && parent.textContent?.trim()) path.unshift(parent.textContent.trim());
    }
    return [{ name, url: '', path }];
  });
  return [...directories, ...entries];
}

export function BookmarksPage({ invoke }: { invoke: Invoke }) {
  const [data, setData] = useState<State>(empty);
  const [selected, setSelected] = useState<string | null | 'all'>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pending, setPending] = useState<Item[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [choices, setChoices] = useState<Set<number>>(new Set());
  const [target, setTarget] = useState<string | null>(null);
  const [preserve, setPreserve] = useState(true);
  const [strategy, setStrategy] = useState('skip');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const hasLoaded = useRef(false);
  const readVersion = useRef(0);
  const [drag, setDrag] = useState<{ kind: 'folder' | 'bookmark'; id: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await invoke<State>('bookmarks', { action: { action: 'list' } });
      const initialToolbar = hasLoaded.current ? undefined : next.folders.find(folder => folder.parent === null && folder.name === '书签栏');
      hasLoaded.current = true;
      setData(next);
      setSelected(current => initialToolbar?.id ?? (current && current !== 'all' && !next.folders.some(folder => folder.id === current) ? 'all' : current));
      setExpanded(current => {
        const remaining = new Set([...current].filter(id => next.folders.some(folder => folder.id === id)));
        if (initialToolbar) remaining.add(initialToolbar.id);
        return remaining;
      });
      setError('');
    }
    catch (failure) { setError(errorText(failure)); }
  }, [invoke]);
  useEffect(() => { void refresh(); }, [refresh]);
  async function save(folders: Folder[], bookmarks: Bookmark[]) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true); setError('');
    try {
      const result = await invoke<{ revision: number }>('bookmarks', { action: { action: 'save', revision: data.revision, folders, bookmarks } });
      setData({ revision: result.revision, folders, bookmarks });
      return true;
    } catch (failure) { setError(errorText(failure)); return false; }
    finally { saving.current = false; setBusy(false); }
  }
  function openEditor(kind: Editor['kind'], item?: Folder | Bookmark) {
    setError('');
    setEditor({ kind, id: item?.id ?? null, name: item?.name ?? '', url: item && 'url' in item ? item.url : '', parent: item ? item.parent : selected === 'all' ? null : selected });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const id = editor.id ?? crypto.randomUUID();
    const name = editor.name.trim();
    const folders = editor.kind === 'folder' ? editor.id
      ? data.folders.map(item => item.id === id ? { id, name, parent: editor.parent } : item)
      : [...data.folders, { id, name, parent: editor.parent }] : data.folders;
    const bookmarks = editor.kind === 'bookmark' ? editor.id
      ? data.bookmarks.map(item => item.id === id ? { id, name, url: editor.url.trim(), parent: editor.parent } : item)
      : [...data.bookmarks, { id, name, url: editor.url.trim(), parent: editor.parent }] : data.bookmarks;
    if (await save(folders, bookmarks)) {
      setEditor(null);
      if (editor.kind === 'folder') {
        setSelected(id);
        if (editor.parent) setExpanded(current => new Set([...current, editor.parent!]));
      }
    }
  }
  async function remove() {
    if (!editor?.id || !window.confirm(editor.kind === 'folder' ? '删除这个空文件夹？' : '删除这条书签？')) return;
    const folders = editor.kind === 'folder' ? data.folders.filter(item => item.id !== editor.id) : data.folders;
    const bookmarks = editor.kind === 'bookmark' ? data.bookmarks.filter(item => item.id !== editor.id) : data.bookmarks;
    if (await save(folders, bookmarks)) { setSelected(editor.parent); setEditor(null); }
  }
  function options(parent: string | null, depth = 0, excluded: string | null = null, disabled = false): React.ReactNode {
    return data.folders.filter(folder => folder.parent === parent).map(folder => <option key={folder.id} value={folder.id} disabled={disabled || folder.id === excluded}>{'　'.repeat(depth)}{folder.name}</option>).flatMap(option => {
      const id = String(option.key); return [option, options(id, depth + 1, excluded, disabled || id === excluded)];
    });
  }
  async function moveTo(parent: string | null) {
    if (!drag || busy) return;
    const saved = drag.kind === 'folder'
      ? await save(data.folders.map(folder => folder.id === drag.id ? { ...folder, parent } : folder), data.bookmarks)
      : await save(data.folders, data.bookmarks.map(item => item.id === drag.id ? { ...item, parent } : item));
    if (saved && parent) setExpanded(current => new Set([...current, parent]));
    setDrag(null);
  }
  function tree(parent: string | null): React.ReactNode {
    return <ul className="bookmark-tree">{data.folders.filter(folder => folder.parent === parent).map(folder => <li key={folder.id}>
      <div className="actions" draggable onDragStart={event => { event.stopPropagation(); setDrag({ kind: 'folder', id: folder.id }); }} onDragEnd={() => setDrag(null)} onDragOver={event => { event.preventDefault(); event.stopPropagation(); }} onDrop={event => { event.preventDefault(); event.stopPropagation(); void moveTo(folder.id); }}>
        <span className="bookmark-drag" aria-hidden="true" title="拖动文件夹">⠿</span>
        <button className="button" aria-expanded={expanded.has(folder.id)} aria-label={`${expanded.has(folder.id) ? '折叠' : '展开'} ${folder.name}`} onClick={() => setExpanded(current => { const next = new Set(current); if (next.has(folder.id)) next.delete(folder.id); else next.add(folder.id); return next; })}>{expanded.has(folder.id) ? '▾' : '▸'}</button>
        <button className="button" aria-pressed={selected === folder.id} onClick={() => setSelected(folder.id)}>{folder.name}</button>
      </div>{expanded.has(folder.id) ? tree(folder.id) : null}
    </li>)}</ul>;
  }
  async function reorder(id: string, otherId: string, after: boolean) {
    const items = [...data.bookmarks];
    const source = items.findIndex(item => item.id === id);
    const destination = items.find(item => item.id === otherId);
    if (source < 0 || !destination || id === otherId) return;
    const [original] = items.splice(source, 1);
    const item = { ...original, parent: destination.parent };
    items.splice(items.indexOf(destination) + Number(after), 0, item);
    await save(data.folders, items);
  }
  function closeImport() {
    readVersion.current++;
    setImportOpen(false);
    setPending(null);
    setImportFileName('');
    setError('');
  }
  async function readFile(file: File | undefined) {
    if (!file) return;
    const version = ++readVersion.current;
    setImportFileName(file.name);
    setPending(null);
    setError('');
    try {
      const contents = await file.text();
      if (version !== readVersion.current) return;
      const items = parseHtml(contents);
      if (!items.length) { setError('文件中没有可导入的书签或文件夹。'); return; }
      setPending(items); setChoices(new Set(items.map((_, index) => index)));
    } catch (failure) { if (version === readVersion.current) { setPending(null); setError(errorText(failure)); } }
  }
  async function importItems() {
    if (!pending) return;
    const folders = [...data.folders];
    const bookmarks = data.bookmarks.map(item => ({ ...item }));
    for (const [index, item] of pending.entries()) {
      if (!choices.has(index)) continue;
      if (!item.url && !preserve) continue;
      const existing = item.url ? bookmarks.find(bookmark => bookmark.url === item.url) : undefined;
      if (existing && strategy === 'skip') continue;
      let parent = target;
      if (preserve) for (const name of item.path) {
        let folder = folders.find(value => value.parent === parent && value.name.toLowerCase() === name.toLowerCase());
        if (!folder) { folder = { id: crypto.randomUUID(), name, parent }; folders.push(folder); }
        parent = folder.id;
      }
      if (!item.url) continue;
      if (existing && strategy === 'update') Object.assign(existing, { name: item.name, parent });
      else bookmarks.push({ id: crypto.randomUUID(), name: item.name, url: item.url, parent });
    }
    if (await save(folders, bookmarks)) { closeImport(); setSelected(target); }
  }
  function exportHtml() {
    const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
    function branch(parent: string | null): string {
      return data.folders.filter(folder => folder.parent === parent).map(folder => {
        const toolbar = parent === null && folder.name === '书签栏' ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
        return `<DT><H3${toolbar}>${escape(folder.name)}</H3>\n<DL><p>\n${branch(folder.id)}</DL><p>\n`;
      }).join('') +
        data.bookmarks.filter(item => item.parent === parent).map(item => `<DT><A HREF="${escape(item.url)}">${escape(item.name)}</A>\n`).join('');
    }
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n${branch(null)}</DL><p>\n`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'bookmarks.html'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const visible = data.bookmarks.filter(item => (selected === 'all' || item.parent === selected) && `${item.name} ${item.url}`.toLowerCase().includes(query.toLowerCase()));
  function folderPath(parent: string | null) {
    const names: string[] = [];
    while (parent) {
      const folder = data.folders.find(item => item.id === parent);
      if (!folder) break;
      names.unshift(folder.name);
      parent = folder.parent;
    }
    return names.join(' / ') || '根目录';
  }
  return <>
    <WorkspaceHeading title="浏览器书签" description="按文件夹整理书签，支持导入和导出浏览器书签 HTML。">
      <button className="button" onClick={() => { setError(''); setTarget(selected === 'all' ? null : selected); setPending(null); setImportFileName(''); setImportOpen(true); }}>导入书签</button>
      <button className="button" onClick={exportHtml}>导出 HTML</button>
      <button className="button primary" onClick={() => openEditor('bookmark')}>添加书签</button>
    </WorkspaceHeading>
    <div className="actions bookmark-toolbar">
      <input aria-label="搜索书签" placeholder="搜索标题或网址" value={query} onChange={event => setQuery(event.target.value)} />
      <button className="button" disabled={busy} onClick={() => void refresh()}>刷新</button>
    </div>
    {error ? <div className="feedback" role="alert">{error} <button className="button" onClick={() => void refresh()}>刷新</button></div> : null}
    <div className="bookmark-layout"><section className="glass catalog-panel bookmark-sidebar"><h2>文件夹</h2>
      <button className="button" aria-pressed={selected === 'all'} onClick={() => setSelected('all')}>全部书签</button>
      <button className="button" aria-pressed={selected === null} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void moveTo(null); }} onClick={() => setSelected(null)}>根目录</button>
      <div className="bookmark-scroll">{tree(null)}</div>
      <div className="actions bookmark-folder-actions"><button className="button" onClick={() => openEditor('folder')}>新建文件夹</button><button className="button" disabled={!selected || selected === 'all'} onClick={() => openEditor('folder', data.folders.find(folder => folder.id === selected))}>整理文件夹</button></div></section>
      <section className="glass catalog-panel bookmark-content"><div className="section-header bookmark-list-heading"><h2>{selected === 'all' ? '全部书签' : selected === null ? '根目录' : data.folders.find(folder => folder.id === selected)?.name}</h2><span>{visible.length} 条</span></div>
        <div className="bookmark-scroll">
        {visible.map(item => { const siblings = data.bookmarks.filter(value => value.parent === item.parent); const index = siblings.indexOf(item); return <div className="bookmark-row" key={item.id} draggable onDragStart={() => setDrag({ kind: 'bookmark', id: item.id })} onDragEnd={() => setDrag(null)} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (drag?.kind === 'bookmark') void reorder(drag.id, item.id, event.clientY > event.currentTarget.getBoundingClientRect().top + event.currentTarget.offsetHeight / 2); setDrag(null); }}>
          <span className="bookmark-drag" aria-hidden="true">⠿</span><div className="bookmark-row-copy"><button className="text-button" onClick={() => { void invoke('bookmarks', { action: { action: 'open', id: item.id } }).catch(failure => setError(errorText(failure))); }}>{item.name}</button><div className="path">{item.url}</div><small>{folderPath(item.parent)}</small></div><div className="actions"><button className="button" onClick={() => openEditor('bookmark', item)}>编辑</button><button className="button" disabled={busy || index === 0} onClick={() => void reorder(item.id, siblings[index - 1].id, false)}>上移</button><button className="button" disabled={busy || index === siblings.length - 1} onClick={() => void reorder(item.id, siblings[index + 1].id, true)}>下移</button></div>
        </div>; })}{!visible.length ? <p className="overview-empty-text">{query.trim() ? '没有匹配的书签，请调整搜索条件。' : '当前目录暂无书签。'}</p> : null}</div></section></div>
    {editor ? <BookmarkDialog busy={busy} cancel={() => setEditor(null)}><form className="glass catalog-panel catalog-form" onSubmit={event => void submit(event)}><h2 id="bookmark-dialog-title">{editor.id ? '编辑' : '添加'}{editor.kind === 'folder' ? '文件夹' : '书签'}</h2>{error ? <p className="feedback" role="alert">{error}</p> : null}<label>名称<input autoFocus required value={editor.name} onChange={event => setEditor({ ...editor, name: event.target.value })} /></label>{editor.kind === 'bookmark' ? <label>网址<input required type="url" value={editor.url} onChange={event => setEditor({ ...editor, url: event.target.value })} /></label> : null}<label>所属文件夹<select value={editor.parent ?? ''} onChange={event => setEditor({ ...editor, parent: event.target.value || null })}><option value="">根目录</option>{options(null, 0, editor.kind === 'folder' ? editor.id : null)}</select></label><div className="actions"><button className="button primary" disabled={busy}>保存</button><button type="button" className="button" disabled={busy} onClick={() => setEditor(null)}>取消</button>{editor.id ? <button type="button" className="button" disabled={busy} onClick={() => void remove()}>删除</button> : null}</div></form></BookmarkDialog> : null}
    {importOpen ? <BookmarkDialog busy={busy} cancel={closeImport}><section className="glass catalog-panel catalog-form"><h2 id="bookmark-dialog-title">导入浏览器书签</h2>{error ? <p className="feedback" role="alert">{error}</p> : null}<fieldset className="bookmark-dialog-fields" disabled={busy}><label>Chrome 导出的书签 HTML<input type="file" accept=".html,.htm,text/html" onClick={event => { event.currentTarget.value = ''; }} onChange={event => void readFile(event.target.files?.[0])} />{importFileName ? <small>已选择：{importFileName}</small> : null}</label><label>目标文件夹<select value={target ?? ''} onChange={event => setTarget(event.target.value || null)}><option value="">根目录</option>{options(null)}</select></label><label><input type="checkbox" checked={preserve} onChange={event => setPreserve(event.target.checked)} /> 保留原始层级</label><label>重复网址<select value={strategy} onChange={event => setStrategy(event.target.value)}><option value="skip">跳过</option><option value="keep">全部保留</option><option value="update">更新已有网址</option></select></label><div className="section-header"><span>{pending ? `已选择 ${choices.size} / ${pending.length} 项` : '请选择书签 HTML 文件'}</span><button type="button" className="button" disabled={!pending} onClick={() => pending && setChoices(choices.size === pending.length ? new Set() : new Set(pending.map((_, index) => index)))}>{pending && choices.size === pending.length ? '取消全选' : '全选'}</button></div><div className="bookmark-import">{pending?.map((item, index) => <label key={index}><input type="checkbox" checked={choices.has(index)} onChange={event => setChoices(current => { const next = new Set(current); if (event.target.checked) next.add(index); else next.delete(index); return next; })} /> {item.url ? item.name : '文件夹'} · {item.path.join(' / ')} {item.url ? `· ${item.url}` : ''}</label>)}</div></fieldset><div className="actions"><button className="button primary" disabled={busy || !pending || !choices.size} onClick={() => void importItems()}>导入所选</button><button className="button" disabled={busy} onClick={closeImport}>取消</button></div></section></BookmarkDialog> : null}
  </>;
}
