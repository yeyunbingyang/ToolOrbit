import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Box, FolderOpen, Globe, ArrowUpRight } from 'lucide-react';
import { WorkspaceHeading } from './workspace-heading';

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
  const content = [entry.name, entry.location, entry.category, entry.notes, ...entry.tags].join(' ').toLowerCase();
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

function EntryForm({ initial, folder, busy, save, cancel, pickPath, scanExecutables, availableTags, initialScan, error, onPathBusy }: {
  initial: Draft;
  folder: boolean;
  busy: boolean;
  save: (draft: Draft) => Promise<void>;
  cancel: () => void;
  pickPath: (directory: boolean, location: string) => Promise<string | null>;
  scanExecutables: ScanExecutables;
  availableTags: string[];
  initialScan: { path: string; result: Awaited<ReturnType<ScanExecutables>> } | null;
  error: string;
  onPathBusy: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [tags, setTags] = useState(initial.tags.join('，'));
  const [nameEdited, setNameEdited] = useState(!!initial.name);
  const [pathBusy, setPathBusy] = useState('');
  const [pathError, setPathError] = useState('');
  const [scan, setScan] = useState<Awaited<ReturnType<ScanExecutables>> | null>(initialScan?.result ?? null);
  const [scanDirectory, setScanDirectory] = useState(initialScan?.path ?? '');
  const name = nameEdited ? draft.name : suggestedName(draft.location, draft.kind);
  const unavailable = busy || !!pathBusy;
  const selectedTags = tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean);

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
    setScanDirectory(path);
  }
  async function pathOperation(label: string, run: () => Promise<void>) {
    setPathBusy(label);
    onPathBusy(true);
    setPathError('');
    try { await run(); } catch (failure) { setPathError(formatError(failure)); }
    finally { setPathBusy(''); onPathBusy(false); }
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
    if (!unavailable && !(scan && draft.location === scanDirectory)) void save({ ...draft, name, tags: [...new Set(selectedTags)] });
  }}>
    <div className="catalog-dialog-heading"><h2 id="catalog-dialog-title">{initial.name ? '编辑' : '登记'}{folder ? '文件夹' : '软件'}</h2><button className="icon-button" type="button" aria-label="关闭" disabled={unavailable} onClick={cancel}>×</button></div>
    {error ? <p className="feedback" role="alert">{error}</p> : null}
    <fieldset className="catalog-form-fields" disabled={unavailable}><div className="catalog-fields">
      <label>名称<input required placeholder="根据路径自动填写" value={name} onChange={event => {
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
          <input required autoFocus placeholder={draft.kind === 'web' ? '输入网址' : '输入文件或文件夹的绝对路径'} value={draft.location} disabled={unavailable} onChange={event => changeLocation(event.target.value)} />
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
      <label>分类<input placeholder="例如：开发" value={draft.category} onChange={event => field('category', event.target.value)} /></label>
      <label>标签<input placeholder="自定义标签，用逗号分隔" aria-describedby="catalog-tag-help" value={tags} onChange={event => setTags(event.target.value)} /><small id="catalog-tag-help" className="skill-muted">可点选已有标签，也可输入新标签。</small></label>
      {availableTags.length ? <div className="full-field"><span>已有标签</span><div className="actions" role="group" aria-label="已有标签">
        {availableTags.map(tag => <button className="button" type="button" key={tag} aria-pressed={selectedTags.includes(tag)} onClick={() => {
          const next = selectedTags.includes(tag) ? selectedTags.filter(value => value !== tag) : [...selectedTags, tag];
          setTags(next.join('，'));
        }}>{tag}</button>)}
      </div></div> : null}
      <label className="full-field">备注<textarea rows={2} value={draft.notes} onChange={event => field('notes', event.target.value)} /></label>
    </div>
    <label className="check-label"><input type="checkbox" checked={draft.favorite} onChange={event => field('favorite', event.target.checked)} /> 加入收藏</label></fieldset>
    <div className="actions"><button type="button" className="button" disabled={unavailable} onClick={cancel}>取消</button>
      <button className="button primary" disabled={unavailable || !!(scan && draft.location === scanDirectory)}>保存登记</button></div>
  </form>;
}

function CatalogDialog({ children, cancel, busy }: { children: React.ReactNode; cancel: () => void; busy: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className="catalog-dialog" aria-labelledby="catalog-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) cancel(); }}>{children}</dialog>;
}

export function CatalogPage({ catalog, folder, query, setQuery, launch, stop, running, scanExecutables, configure, multipleProfiles }: {
  catalog: Catalog;
  folder: boolean;
  query: string;
  setQuery: (value: string) => void;
  launch?: (entry: Entry) => void;
  stop?: (entry: Entry) => void;
  running?: (entry: Entry) => boolean;
  scanExecutables: ScanExecutables;
  configure: (entry: Entry) => void;
  multipleProfiles: (entry: Entry) => boolean;
}) {
  const [editor, setEditor] = useState<Entry | 'new' | null>(null);
  const [initialScan, setInitialScan] = useState<{ path: string; result: Awaited<ReturnType<ScanExecutables>>; key: number } | null>(null);
  const scanSequence = useRef(0);
  const [category, setCategory] = useState('');
  const [kind, setKind] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [view, setView] = useState<'list' | 'cards'>('list');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pathBusy, setPathBusy] = useState(false);
  const list = catalog.entries.filter(entry => (entry.kind === 'folder') === folder);
  const categories = [...new Set(list.map(entry => entry.category).filter(Boolean))].sort();
  const selectedCategory = categories.includes(category) ? category : '';
  const visible = list.filter(entry => matchesEntry(entry, query) && (!selectedCategory || entry.category === selectedCategory) &&
    (!kind || entry.kind === kind) && (!favorites || entry.favorite));
  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try { await action(); } catch (failure) { setError(formatError(failure)); }
    finally { setBusy(false); }
  }
  function favoriteButton(entry: Entry) {
    return <button type="button" className="catalog-favorite" disabled={busy} aria-pressed={entry.favorite} aria-label={`${entry.favorite ? '取消收藏' : '收藏'} ${entry.name}`} onClick={() => void perform(() => catalog.act({ action: 'save', id: entry.id, draft: { ...entryDraft(entry), favorite: !entry.favorite } }))}>★</button>;
  }
  function entryActions(entry: Entry) {
    return <div className="actions catalog-entry-actions">
      {folder ? <button className="button" disabled={!entry.available || busy} onClick={() => void perform(() => catalog.act({ action: 'open_folder', id: entry.id }))}>打开目录</button> : null}
      {launch && !folder && entry.kind !== 'project' ? running?.(entry)
        ? <button className="button" disabled={busy} onClick={() => stop?.(entry)}>{multipleProfiles(entry) ? '管理运行' : '停止运行'}</button>
        : <button className="button" disabled={!entry.available || busy} onClick={() => launch(entry)}>启动</button> : null}
      {!folder && (entry.kind === 'file' || entry.kind === 'project') ? <button className="button" onClick={() => configure(entry)}>启动配置</button> : null}
      <button className="button" onClick={() => void perform(() => navigator.clipboard.writeText(entry.location))}>复制入口</button>
      <button className="button" onClick={() => { setError(''); setInitialScan(null); setEditor(entry); }}>编辑</button>
      {!folder && view === 'list' ? favoriteButton(entry) : null}
      {entry.favorite ? <><button className="button" disabled={busy} onClick={() => void perform(() => catalog.act({ action: 'move', id: entry.id, direction: -1 }))}>上移</button><button className="button" disabled={busy} onClick={() => void perform(() => catalog.act({ action: 'move', id: entry.id, direction: 1 }))}>下移</button></> : null}
      <button className="button" disabled={busy} onClick={() => { if (window.confirm(`移除「${entry.name}」的登记？源文件将保留。`)) void perform(() => catalog.act({ action: 'remove', id: entry.id })); }}>移除登记</button>
    </div>;
  }
  return <>
    <WorkspaceHeading title={folder ? '文件夹' : '软件库'}
      description={folder ? '登记和管理常用文件夹，移除登记不会删除磁盘上的文件夹。' : '登记、分类和启动本机软件，可直接使用原安装路径。'}>
      <button className="button primary" onClick={() => { setError(''); setInitialScan(null); setEditor('new'); }}>{folder ? '添加文件夹' : '登记软件'}</button>
      {!folder ? <button className="button" disabled={busy} onClick={() => void perform(async () => {
        const path = await catalog.act<string | null>({ action: 'pick_path', directory: true, location: '' }, false);
        if (!path) return;
        const result = await scanExecutables(path);
        result.entries.sort((a, b) => a.location.split('\\').length - b.location.split('\\').length || a.location.localeCompare(b.location, 'zh-CN', { numeric: true }));
        setInitialScan({ path, result, key: ++scanSequence.current });
        setEditor('new');
      })}>扫描目录</button> : null}
    </WorkspaceHeading>
    <div className="actions catalog-tools catalog-filters">
      <input aria-label="搜索资源" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索名称、路径或标签" />
      <select aria-label="分类" value={selectedCategory} onChange={event => setCategory(event.target.value)}>
        <option value="">全部分类</option>{categories.map(value => <option key={value}>{value}</option>)}
      </select>
      {folder ? null : <select aria-label="类型" value={kind} onChange={event => setKind(event.target.value)}>
        <option value="">全部类型</option><option value="file">程序或脚本</option><option value="project">项目目录</option><option value="web">网址</option>
      </select>}
      <label className="check-label"><input type="checkbox" checked={favorites} onChange={event => setFavorites(event.target.checked)} /> 仅收藏</label>
      {query || selectedCategory || kind || favorites ? <button className="button" type="button" onClick={() => { setQuery(''); setCategory(''); setKind(''); setFavorites(false); }}>清除筛选</button> : null}
      <div className="actions" role="group" aria-label="显示方式">
        <button className="button" type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>列表</button>
        <button className="button" type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>卡片</button>
      </div>
    </div>
    {!editor && (error || catalog.error) ? <p className="feedback" role="alert">{error || catalog.error}</p> : null}
    {editor ? <CatalogDialog busy={busy || pathBusy} cancel={() => setEditor(null)}><EntryForm key={editor === 'new' ? initialScan?.key ?? 'new' : editor.id}
      initial={editor === 'new' ? { ...emptyDraft(folder ? 'folder' : 'file'), location: initialScan?.path ?? '' } : entryDraft(editor)}
      initialScan={editor === 'new' ? initialScan : null}
      availableTags={[...new Set(catalog.entries.flatMap(entry => entry.tags))].sort((a, b) => a.localeCompare(b, 'zh-CN'))}
      folder={folder} busy={busy} error={error || catalog.error} onPathBusy={setPathBusy} cancel={() => setEditor(null)} scanExecutables={scanExecutables}
      pickPath={(directory, location) => catalog.act({ action: 'pick_path', directory, location }, false)}
      save={draft => perform(async () => {
        await catalog.act({ action: 'save', id: editor === 'new' ? null : editor.id, draft });
        setEditor(null);
      })} /></CatalogDialog> : null}
    {view === 'list' ? <div className="glass catalog-table-wrap"><table className="catalog-table"><thead><tr><th>{folder ? '文件夹' : '资源'}</th>{folder ? null : <th>类型</th>}<th>{folder ? '路径' : '位置'}</th><th>标签</th><th>{folder ? '收藏' : '状态'}</th><th>操作</th></tr></thead><tbody>
      {visible.length ? visible.map(entry => <tr key={entry.id}><td><strong>{entry.name}</strong>{entry.notes ? <small>{entry.notes}</small> : null}</td>{folder ? null : <td>{labels[entry.kind]}</td>}<td className="path" title={entry.location}>{entry.location}</td><td><div className="catalog-tags">{entry.tags.length ? entry.tags.map(tag => <span key={tag}>{tag}</span>) : <small>无标签</small>}</div></td><td>{folder ? favoriteButton(entry) : <span className={`state ${running?.(entry) ? 'online' : entry.available ? '' : 'missing'}`}><i />{running?.(entry) ? '运行中' : entry.available ? entry.managed ? '入库' : '外部' : '待重新定位'}</span>}</td><td>{entryActions(entry)}</td></tr>) : <tr><td className="catalog-table-empty" colSpan={folder ? 5 : 6}><span>{list.length ? '没有匹配的资源，请调整筛选条件。' : '暂无登记。'}</span></td></tr>}
    </tbody></table></div> : <div className="catalog-list catalog-card-view">
      {visible.length ? visible.map(entry => <article className="glass catalog-panel catalog-entry" key={entry.id}>
        <div className="catalog-card-top"><span className="overview-tool-icon">{folder ? <FolderOpen size={21} /> : entry.kind === 'web' ? <Globe size={21} /> : <Box size={21} />}</span>{favoriteButton(entry)}</div>
        <h2>{entry.name}</h2>
        <div className="catalog-entry-details"><p className="path" title={entry.location}>{entry.location}</p>
        {entry.notes ? <p>{entry.notes}</p> : null}<div className="catalog-tags">{entry.tags.length ? entry.tags.map(tag => <span key={tag}>{tag}</span>) : <small>无标签</small>}</div></div>
        <span className={`state ${running?.(entry) ? 'online' : entry.available ? '' : 'missing'}`}><i />{running?.(entry) ? '运行中' : entry.available ? entry.managed ? '入库' : '外部' : '待重新定位'}</span>
        {entryActions(entry)}
      </article>) : <p className="glass catalog-panel">{list.length ? '没有匹配的资源，请调整筛选条件。' : '暂无登记。'}</p>}
    </div>}
  </>;
}

export function CatalogOverview({ catalog, openPage, setQuery, search, openEntry, running, stop, runningItems, stopRun, busy, openProcesses, multipleProfiles }: {
  catalog: Catalog;
  openPage: (page: 'software' | 'folders') => void;
  setQuery: (value: string) => void;
  search: string;
  openEntry: (entry: Entry) => void;
  running: (entry: Entry) => boolean;
  stop: (entry: Entry) => void;
  runningItems: { id: string; label: string; stopping: boolean }[];
  stopRun: (id: string) => void;
  busy: boolean;
  multipleProfiles: (entry: Entry) => boolean;
  openProcesses: () => void;
}) {
  const [category, setCategory] = useState('');
  const [favoriteBusy, setFavoriteBusy] = useState('');
  const [error, setError] = useState('');
  const found = catalog.entries.filter(entry => entry.favorite && (!search.trim() || matchesEntry(entry, search)));
  const candidates = found.filter(entry => entry.kind !== 'folder');
  const categories = [...new Set(candidates.map(entry => entry.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const selectedCategory = categories.includes(category) ? category : '';
  const tools = candidates.filter(entry => !selectedCategory || entry.category === selectedCategory);
  const folderMatches = catalog.entries.filter(entry => entry.favorite && entry.kind === 'folder');
  const folders = folderMatches.slice(0, 4);
  const recent = catalog.entries.filter(entry => entry.lastOpened && entry.kind !== 'folder')
    .sort((first, second) => (second.lastOpened ?? 0) - (first.lastOpened ?? 0)).slice(0, 5);
  return <>
    <section className="catalog-overview">
      {catalog.error || error ? <p role="alert">{catalog.error || error}</p> : null}
      <div><div className="section-header overview-section-heading"><h2>{search.trim() ? '匹配的收藏工具' : '收藏工具'}</h2><div className="overview-filters" role="group" aria-label="收藏工具分类"><button type="button" aria-pressed={!selectedCategory} onClick={() => setCategory('')}>全部</button>{categories.map(value => <button type="button" key={value} aria-pressed={selectedCategory === value} onClick={() => setCategory(value)}>{value}</button>)}<button className="text-button" onClick={() => { setQuery(''); openPage('software'); }}>管理软件 <ArrowUpRight size={15} /></button></div></div>
        {tools.length ? <div className="overview-tool-grid">{tools.map(entry => {
          const Icon = entry.kind === 'web' ? Globe : Box;
          const active = running(entry);
          const action = entry.kind === 'project' || (active && multipleProfiles(entry)) ? '管理' : active ? '停止' : !entry.available ? '查看' : '启动';
          return <article className="glass overview-tool" key={entry.id}><div className="overview-tool-top"><span className="overview-tool-icon"><Icon size={21} /></span><button type="button" className="overview-favorite" disabled={!!favoriteBusy} aria-label={`${entry.favorite ? '取消收藏' : '收藏'} ${entry.name}`} aria-pressed={entry.favorite} onClick={() => { setFavoriteBusy(entry.id); setError(''); void catalog.act({ action: 'save', id: entry.id, draft: { ...entryDraft(entry), favorite: !entry.favorite } }).catch(failure => setError(formatError(failure))).finally(() => setFavoriteBusy('')); }}>★</button></div><strong>{entry.name}</strong><small title={entry.notes || labels[entry.kind]}>{entry.notes || labels[entry.kind]}</small><div className="overview-tool-tags">{[...new Set([entry.category, ...entry.tags].filter(Boolean))].map(tag => <span key={tag}>{tag}</span>)}</div><div className="overview-tool-status"><span className={active ? 'overview-running' : ''}>{active ? '运行中' : !entry.available ? '待重新定位' : entry.kind === 'web' ? '已登记' : '已停止'}</span><button type="button" disabled={busy} aria-label={`${action} ${entry.name}`} className={`overview-launch${action === '停止' ? ' stop' : ''}`} onClick={() => active && entry.kind !== 'project' ? stop(entry) : openEntry(entry)}>{action}</button></div></article>;
        })}</div> : <div className="glass overview-empty">{search.trim() ? '没有匹配的收藏工具。按 Enter 搜索全部已登记软件。' : '暂无收藏的软件。'}</div>}
      </div>
      <div className="glass catalog-panel overview-history"><div className="section-header"><div><h2>最近使用</h2><p>快速返回最近打开的软件</p></div></div>
        {recent.length ? <div className="overview-recent-list">{recent.map(entry => <div className="overview-recent-row" key={entry.id}><span className="overview-recent-icon">{entry.kind === 'web' ? <Globe size={17} /> : <Box size={17} />}</span><span><strong>{entry.name}</strong><small>{labels[entry.kind]}</small></span><time className="overview-recent-time" dateTime={new Date(entry.lastOpened! * 1000).toISOString()}>{new Date(entry.lastOpened! * 1000).toLocaleString()}</time><button className="overview-launch" aria-label={`打开 ${entry.name}`} onClick={() => openEntry(entry)}>打开</button></div>)}</div> : <p className="overview-empty-text">暂无最近使用记录。</p>}
      </div>
      <div className="glass catalog-panel overview-recent"><div className="section-header"><div><h2>运行中进程</h2><p>由工作台启动并跟踪的任务</p></div><button className="text-button" onClick={openProcesses}>查看全部 <ArrowUpRight size={15} /></button></div>
        {runningItems.length ? <div className="overview-recent-list">{runningItems.map(item => <div className="overview-recent-row" key={item.id}><span className="overview-recent-icon"><Box size={17} /></span><span><strong>{item.label}</strong><small>{item.stopping ? '正在停止' : '运行中'}</small></span><button className="overview-launch stop" aria-label={`停止进程 ${item.label}`} disabled={busy || item.stopping} onClick={() => stopRun(item.id)}>停止</button></div>)}</div> : <p className="overview-empty-text">暂无运行中的工具。</p>}
      </div>
      <div className="glass catalog-panel overview-folders"><div className="section-header"><div><h2>常用文件夹</h2><p>常用目录快捷入口{folderMatches.length > folders.length ? ` · 显示 ${folders.length} / ${folderMatches.length}` : ''}</p></div><button className="text-button" onClick={() => { setQuery(''); openPage('folders'); }}>管理 <ArrowUpRight size={15} /></button></div>
        {folders.length ? <div className="overview-folder-grid">{folders.map(entry => <button className="overview-folder" key={entry.id} onClick={() => openEntry(entry)}><FolderOpen size={19} /><span><strong>{entry.name}</strong><small>{entry.location}</small></span></button>)}</div> : <p className="overview-empty-text">暂无收藏的文件夹。</p>}
      </div>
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
      link.download = 'toolorbit-catalog.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  return <section className="glass catalog-panel catalog-settings">
    <h2>工作区目录</h2><p>已有软件可保留原位置并登记，也可在工作区中创建标准目录。</p>
    <form className="catalog-form" onSubmit={setRoot}>
      <label>工作区根目录<input value={path ?? catalog.root ?? ''} onChange={event => setPath(event.target.value)} placeholder="输入现有本机目录的绝对路径" required /></label>
      <div className="actions"><button className="button" type="button" disabled={busy} onClick={() => void perform(async () => {
        const selected = await catalog.act<string | null>({ action: 'pick_path', directory: true, location: path ?? catalog.root ?? '' }, false);
        if (selected) setPath(selected);
      })}>选择目录</button><button className="button primary" disabled={busy}>保存根目录</button>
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
