import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
export type EntryKind = 'file' | 'project' | 'web' | 'folder';
type Draft = {
  name: string;
  kind: EntryKind;
  location: string;
  category: string;
  tags: string[];
  notes: string;
  favorite: boolean;
};
export type Entry = Draft & { id: string; available: boolean; managed: boolean; lastOpened: number | null };
type Snapshot = { root: string | null; entries: Entry[] };
type ImportRow = { name: string; status: 'new' | 'missing' | 'duplicate' | 'invalid'; message?: string };
const labels: Record<EntryKind, string> = { file: '程序或脚本', project: '项目目录', web: '网址', folder: '文件夹' };
const importLabels = { new: '新增', missing: '新增，待重新定位', duplicate: '重复，跳过', invalid: '无效，跳过' };
const formatError = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useCatalog(invoke: Invoke, active: boolean, page: string) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ root: null, entries: [] });
  const [error, setError] = useState('');
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!active) return;
    const request = ++sequence.current;
    try {
      const value = await invoke<Snapshot>('catalog', { action: { action: 'list' } });
      if (request === sequence.current) {
        setSnapshot(value);
        setError('');
      }
    } catch (failure) {
      if (request === sequence.current) setError(formatError(failure));
    }
  }, [active, invoke]);
  useEffect(() => {
    if (!active || !['overview', 'software', 'folders', 'appearance', 'projects', 'developer', 'plugins'].includes(page)) return;
    void refresh();
    window.addEventListener('focus', refresh);
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => {
      window.removeEventListener('focus', refresh);
      window.clearInterval(interval);
    };
  }, [active, page, refresh]);
  const act = useCallback(async <T,>(action: Record<string, unknown>, update = true) => {
    const value = await invoke<T>('catalog', { action });
    if (update) await refresh();
    return value;
  }, [invoke, refresh]);
  return { ...snapshot, act, refresh, error };
}

export type Catalog = ReturnType<typeof useCatalog>;
export function matchesEntry(entry: Entry, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  const content = [entry.name, entry.location, entry.category, ...entry.tags].join(' ').toLowerCase();
  return words.every(word => content.includes(word));
}

function emptyDraft(kind: EntryKind): Draft {
  return { name: '', kind, location: '', category: '', tags: [], notes: '', favorite: false };
}

function entryDraft({ name, kind, location, category, tags, notes, favorite }: Draft): Draft {
  return { name, kind, location, category, tags, notes, favorite };
}

type Executable = { name: string; location: string };
type ScanExecutables = (path: string) => Promise<{ entries: Executable[]; truncated: boolean }>;

function suggestedName(location: string, kind: EntryKind) {
  if (kind === 'web') {
    try { return new URL(location).hostname; } catch { return ''; }
  }
  const name = location.trim().replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
  return kind === 'file' ? name.replace(/\.(exe|lnk|cmd|bat|ps1|py|js|mjs|cjs|dll)$/i, '') : name;
}

function EntryForm({ initial, folder, busy, save, cancel, pickPath, scanExecutables }: {
  initial: Draft;
  folder: boolean;
  busy: boolean;
  save: (draft: Draft) => Promise<void>;
  cancel: () => void;
  pickPath: (directory: boolean, location: string) => Promise<string | null>;
  scanExecutables: ScanExecutables;
}) {
  const [draft, setDraft] = useState(initial);
  const [tags, setTags] = useState(initial.tags.join('，'));
  const [nameEdited, setNameEdited] = useState(!!initial.name);
  const [pathBusy, setPathBusy] = useState('');
  const [pathError, setPathError] = useState('');
  const [scan, setScan] = useState<Awaited<ReturnType<ScanExecutables>> | null>(null);
  const name = nameEdited ? draft.name : suggestedName(draft.location, draft.kind);
  const unavailable = busy || !!pathBusy;

  function field<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft(previous => ({ ...previous, [key]: value }));
  }
  function changeLocation(location: string) {
    field('location', location);
    setPathError('');
    setScan(null);
  }
  async function lookForExecutables(path: string) {
    const result = await scanExecutables(path);
    result.entries.sort((first, second) =>
      first.location.split('\\').length - second.location.split('\\').length ||
      first.location.localeCompare(second.location, 'zh-CN', { numeric: true }));
    setScan(result);
  }
  async function pathOperation(label: string, run: () => Promise<void>) {
    setPathBusy(label);
    setPathError('');
    try { await run(); } catch (failure) { setPathError(formatError(failure)); }
    finally { setPathBusy(''); }
  }
  function browse(directory: boolean) {
    void pathOperation('等待 Windows 路径选择窗口…', async () => {
      const location = await pickPath(directory, draft.location);
      if (!location) return;
      changeLocation(location);
      if (directory && draft.kind === 'file') {
        setPathBusy('正在扫描 EXE…');
        await lookForExecutables(location);
      }
    });
  }
  return <form className="glass catalog-panel catalog-form" onSubmit={event => {
    event.preventDefault();
    if (!unavailable) void save({ ...draft, name, tags: tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean) });
  }}>
    <div className="catalog-fields">
      <label>名称<input required value={name} onChange={event => {
        setNameEdited(true);
        field('name', event.target.value);
      }} /></label>
      {folder ? null : <fieldset className="catalog-entry-types" disabled={unavailable}>
        <legend>类型</legend>
        <div className="actions">{(['file', 'project', 'web'] as const).map(kind =>
          <label className="check-label" key={kind}><input type="radio" name="entry-kind" checked={draft.kind === kind} onChange={() => {
            field('kind', kind); setPathError(''); setScan(null);
          }} /> {labels[kind]}</label>)}</div>
      </fieldset>}
      <div className="full-field catalog-entry-path">
        <label>{draft.kind === 'web' ? '网址' : '绝对路径'}
          <input required autoFocus value={draft.location} disabled={unavailable} onChange={event => changeLocation(event.target.value)} />
        </label>
        {draft.kind !== 'web' ? <div className="actions">
          {draft.kind === 'file' ? <button type="button" className="button" disabled={unavailable} onClick={() => browse(false)}>选择文件</button> : null}
          <button type="button" className="button" disabled={unavailable} onClick={() => browse(true)}>选择文件夹</button>
          {draft.kind === 'file' ? <button type="button" className="button" disabled={unavailable || !draft.location.trim()} onClick={() => {
            setScan(null);
            void pathOperation('正在扫描 EXE…', () => lookForExecutables(draft.location));
          }}>扫描 EXE</button> : null}
        </div> : null}
        {pathBusy ? <p role="status">{pathBusy}</p> : null}
        {pathError ? <p className="feedback" role="alert">{pathError}</p> : null}
        {scan ? <>
          <p role="status">{scan.entries.length ? `找到 ${scan.entries.length} 个 EXE，选择一个作为启动入口。` : '没有找到 EXE 文件。'}
            {scan.truncated ? ' 已达到扫描上限，可选择更具体的子目录。' : ''}</p>
          {scan.entries.length ? <ul className="catalog-executables" aria-label="EXE 扫描结果">{scan.entries.map(entry =>
            <li key={entry.location}><button type="button" className="button" disabled={unavailable}
              aria-pressed={entry.location === draft.location} onClick={() => field('location', entry.location)}>
              <strong>{entry.name}.exe</strong><span className="path">{entry.location}</span>
            </button></li>)}</ul> : null}
        </> : null}
      </div>
      <label>分类<input value={draft.category} onChange={event => field('category', event.target.value)} /></label>
      <label>标签<input placeholder="用逗号分隔" value={tags} onChange={event => setTags(event.target.value)} /></label>
      <label className="full-field">备注<textarea rows={2} value={draft.notes} onChange={event => field('notes', event.target.value)} /></label>
    </div>
    <label className="check-label"><input type="checkbox" checked={draft.favorite} onChange={event => field('favorite', event.target.checked)} /> 加入收藏</label>
    <div className="actions"><button className="button primary" disabled={unavailable}>保存</button>
      <button type="button" className="button" onClick={cancel}>取消</button></div>
  </form>;
}

export function CatalogPage({ catalog, folder, query, setQuery, launch, stop, running, scanExecutables }: {
  catalog: Catalog;
  folder: boolean;
  query: string;
  setQuery: (value: string) => void;
  launch?: (entry: Entry) => void;
  stop?: (entry: Entry) => void;
  running?: (entry: Entry) => boolean;
  scanExecutables: ScanExecutables;
}) {
  const [editor, setEditor] = useState<Entry | 'new' | null>(null);
  const [category, setCategory] = useState('');
  const [kind, setKind] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = catalog.entries.filter(entry => (entry.kind === 'folder') === folder);
  const categories = [...new Set(list.map(entry => entry.category).filter(Boolean))].sort();
  const visible = list.filter(entry => matchesEntry(entry, query) && (!category || entry.category === category) &&
    (!kind || entry.kind === kind) && (!favorites || entry.favorite));
  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try { await action(); } catch (failure) { setError(formatError(failure)); }
    finally { setBusy(false); }
  }
  return <>
    <h1>{folder ? '文件夹' : '软件'}</h1>
    <div className="actions catalog-tools">
      <button className="button primary" onClick={() => setEditor('new')}>{folder ? '添加文件夹' : '登记软件'}</button>
      <input aria-label="搜索资源" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索名称、路径或标签" />
      <select aria-label="分类" value={category} onChange={event => setCategory(event.target.value)}>
        <option value="">全部分类</option>{categories.map(value => <option key={value}>{value}</option>)}
      </select>
      {folder ? null : <select aria-label="类型" value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">全部类型</option><option value="file">程序或脚本</option><option value="project">项目目录</option><option value="web">网址</option>
      </select>}
      <label className="check-label"><input type="checkbox" checked={favorites} onChange={event => setFavorites(event.target.checked)} /> 仅收藏</label>
    </div>
    {error || catalog.error ? <p className="feedback" role="alert">{error || catalog.error}</p> : null}
    {editor ? <EntryForm key={editor === 'new' ? 'new' : editor.id}
      initial={editor === 'new' ? emptyDraft(folder ? 'folder' : 'file') : entryDraft(editor)}
      folder={folder} busy={busy} cancel={() => setEditor(null)} scanExecutables={scanExecutables}
      pickPath={(directory, location) => catalog.act({ action: 'pick_path', directory, location }, false)}
      save={draft => perform(async () => {
        await catalog.act({ action: 'save', id: editor === 'new' ? null : editor.id, draft });
        setEditor(null);
      })} /> : null}
    <div className="catalog-list">
      {visible.length ? visible.map(entry => <article className="glass catalog-panel" key={entry.id}>
        <div className="section-header"><h2>{entry.name}</h2>
          <span className={`state ${entry.available ? '' : 'missing'}`}><i />{entry.available ? entry.managed ? '入库' : '外部' : '待重新定位'}</span>
        </div>
        <p className="path" title={entry.location}>{entry.location}</p>
        <p>{[labels[entry.kind], entry.category, ...entry.tags].filter(Boolean).join(' · ')}</p>
        {entry.notes ? <p>{entry.notes}</p> : null}
        <div className="actions">
          {folder ? <button className="button" disabled={!entry.available || busy}
            onClick={() => void perform(() => catalog.act({ action: 'open_folder', id: entry.id }))}>打开目录</button> : null}
          {launch && !folder && entry.kind !== 'project' ? running?.(entry)
            ? <button className="button" disabled={busy} onClick={() => stop?.(entry)}>停止运行</button>
            : <button className="button" disabled={!entry.available || busy} onClick={() => launch(entry)}>启动</button> : null}
          <button className="button" onClick={() => void perform(() => navigator.clipboard.writeText(entry.location))}>复制入口</button>
          <button className="button" onClick={() => setEditor(entry)}>编辑</button>
          <button className="button" disabled={busy} onClick={() => void perform(() => catalog.act({
            action: 'save', id: entry.id, draft: { ...entryDraft(entry), favorite: !entry.favorite },
          }))}>{entry.favorite ? '取消收藏' : '收藏'}</button>
          {entry.favorite ? <>
            <button className="button" disabled={busy} onClick={() => void perform(() => catalog.act({ action: 'move', id: entry.id, direction: -1 }))}>上移</button>
            <button className="button" disabled={busy} onClick={() => void perform(() => catalog.act({ action: 'move', id: entry.id, direction: 1 }))}>下移</button>
          </> : null}
          <button className="button" disabled={busy} onClick={() => {
            if (window.confirm(`移除「${entry.name}」的登记？源文件将保留。`)) void perform(() => catalog.act({ action: 'remove', id: entry.id }));
          }}>移除登记</button>
        </div>
      </article>) : <p className="glass catalog-panel">{list.length ? '没有匹配的资源。' : '暂无登记。'}</p>}
    </div>
  </>;
}

export function CatalogOverview({ catalog, openPage, setQuery, focusRef }: {
  catalog: Catalog;
  openPage: (page: 'software' | 'folders') => void;
  setQuery: (value: string) => void;
  focusRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const found = catalog.entries.filter(entry => search.trim() ? matchesEntry(entry, search) : entry.favorite);
  const recent = catalog.entries.filter(entry => entry.lastOpened)
    .sort((first, second) => (second.lastOpened ?? 0) - (first.lastOpened ?? 0)).slice(0, 5);
  return <>
    <section className="glass catalog-panel catalog-overview">
      <form className="actions" onSubmit={event => { event.preventDefault(); setQuery(search); openPage('software'); }}>
        <input ref={focusRef} aria-label="全局搜索" placeholder="搜索资源 · Ctrl + K" value={search} onChange={event => setSearch(event.target.value)} />
        <button className="button" type="button" onClick={() => { setQuery(''); openPage('software'); }}>管理软件</button>
        <button className="button" type="button" onClick={() => { setQuery(''); openPage('folders'); }}>管理文件夹</button>
      </form>
      {error || catalog.error ? <p role="alert">{error || catalog.error}</p> : null}
      {(['software', 'folders'] as const).map(page => {
        const entries = found.filter(entry => (entry.kind === 'folder') === (page === 'folders')).slice(0, 8);
        return <div key={page}><h2>{search.trim() ? page === 'folders' ? '匹配的文件夹' : '匹配的软件' : page === 'folders' ? '常用目录' : '收藏软件'}</h2>
          {entries.length ? <div className="actions">{entries.map(entry => <button className="button" key={entry.id} onClick={() => {
            if (entry.kind === 'folder' && entry.available) {
              setError('');
              void catalog.act({ action: 'open_folder', id: entry.id }).catch(failure => setError(formatError(failure)));
            } else {
              setQuery(entry.name);
              openPage(page);
            }
          }}>{entry.name}{entry.available ? '' : ' · 待定位'}</button>)}</div> : <p>{search.trim() ? '无匹配结果。' : '暂无收藏。'}</p>}
        </div>;
      })}
      {recent.length ? <div><h2>最近使用</h2><div className="actions">{recent.map(entry => <button className="button" key={entry.id}
        onClick={() => { setQuery(entry.name); openPage(entry.kind === 'folder' ? 'folders' : 'software'); }}>{entry.name}</button>)}</div></div> : null}
    </section>
  </>;
}

export function CatalogSettings({ catalog }: { catalog: Catalog }) {
  const [path, setPath] = useState<string | null>(null);
  const [file, setFile] = useState<{ document: unknown; report: ImportRow[] } | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setFeedback('');
    setError('');
    try { await action(); } catch (failure) { setError(formatError(failure)); }
    finally { setBusy(false); }
  }
  function setRoot(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      await catalog.act({ action: 'set_root', path: path ?? catalog.root ?? '' });
      setPath(null);
      setFeedback('工作区已保存。');
    });
  }
  function exportData() {
    void perform(async () => {
      const document = await catalog.act({ action: 'export' }, false);
      const url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }));
      const link = window.document.createElement('a');
      link.href = url;
      link.download = 'baigong-catalog.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <section className="glass catalog-panel catalog-settings">
    <h2>工作区与资源数据</h2>
    <form className="catalog-form" onSubmit={setRoot}>
      <label>工作区根目录<input value={path ?? catalog.root ?? ''} onChange={event => setPath(event.target.value)} placeholder="输入现有本机目录的绝对路径" required /></label>
      <div className="actions"><button className="button primary" disabled={busy}>保存根目录</button>
        <button className="button" type="button" disabled={busy || !catalog.root} onClick={() => {
          if (window.confirm('在当前根目录创建 Apps、Tools、Projects 和 Scripts？')) void perform(async () => {
            await catalog.act({ action: 'create_directories', path: catalog.root });
            setFeedback('标准目录已就绪。');
          });
        }}>创建标准目录</button></div>
    </form>
    <div className="actions">
      <button className="button" disabled={busy} onClick={exportData}>导出 JSON</button>
      <label>选择 JSON 导入文件 <input type="file" accept=".json,application/json" disabled={busy} onChange={event => {
        const selected = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!selected) return;
        setFile(null);
        void perform(async () => {
          if (selected.size > 4 * 1024 * 1024 - 1024) throw new Error('导入文件超过 4 MiB。');
          const document: unknown = JSON.parse(await selected.text());
          const report = await catalog.act<ImportRow[]>({ action: 'import', document, commit: false }, false);
          setFile({ document, report });
        });
      }} /></label>
    </div>
    {file ? <div className="import-preview">
      <h3>导入预览</h3>
      <ul>{file.report.map((row, index) => <li key={index}>{row.name} · {importLabels[row.status]}{row.message ? ` · ${row.message}` : ''}</li>)}</ul>
      <div className="actions">
        <button className="button primary" disabled={busy || !file.report.some(row => row.status === 'new' || row.status === 'missing')} onClick={() => void perform(async () => {
          const result = await catalog.act<ImportRow[]>({ action: 'import', document: file.document, commit: true });
          setFile(null);
          setFeedback(`已导入 ${result.filter(row => row.status === 'new' || row.status === 'missing').length} 项。`);
        })}>确认导入</button>
        <button className="button" disabled={busy} onClick={() => setFile(null)}>取消</button>
      </div>
    </div> : null}
    {error ? <p role="alert" className="feedback">{error}</p> : null}
    {feedback ? <p role="status">{feedback}</p> : null}
  </section>;
}
