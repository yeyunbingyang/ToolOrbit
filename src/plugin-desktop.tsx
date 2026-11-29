import { AudioLines, Blocks, Globe, HardDrive, LayoutGrid, List, ScanLine } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Invoke } from './catalog';
import { baiduPluginName, isRunning, type Runtime } from './running';
import { needsWebConfig, PluginConfig, type LaunchParameter, type Manifest, type Project, type Role } from './plugin-config';
import type { Session, TerminalCall } from './plugin-terminal';
import { privacyToken, setPrivacyToken } from './privacy-session';
import { TiltedCard } from './tilted-card';
import { WorkspaceHeading } from './workspace-heading';

const PluginTerminal = lazy(() => import('./plugin-terminal'));
type Row = { id?: string; name?: string; path: string; plugin?: { manifest: Manifest }; error?: string; iconData?: string };
type Builtin = { id: string; name: string; description: string; path: string; missing: string | null; iconData?: string };
type Metadata = { category: string; tags: string[]; favorite: boolean };
type Layout = { order: string[]; builtins?: Builtin[]; metadata?: Record<string, Metadata>; baiduIconData?: string };
type Tile = { id: string; name: string; description?: string; icon: string; iconData?: string; path: string; row?: Row; builtin?: Builtin };
type Requirements = { actions: Role[]; hasStart: boolean; web: Manifest['web'] };
type Baidu = { project: string; state: string; port: number | null; instanceId: string | null;
  operation: string | null; managed: boolean; forceAvailable: boolean; task: string | null };
export type PluginTab = { id: string; name: string };
type Target = 'embedded' | 'browser' | 'service';
const detailViews = { overview: '概览', logs: '运行日志', terminal: '综合脚本', config: '脚本配置' };
type DetailView = keyof typeof detailViews;
type Selections = Record<string, string>;
type LaunchRequest = {
  parameters: LaunchParameter[]; values: Selections; title: string; name: string; plannedPort: number | null;
  resolve: (values: Selections | null) => void;
};

function SortDialog({ close, children }: { close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="catalog-dialog plugin-sort-dialog" aria-labelledby="plugin-sort-title" onCancel={event => { event.preventDefault(); close(); }}>
    <section className="catalog-panel"><h2 id="plugin-sort-title">插件排序</h2><p>收藏和其他插件分别排序。</p>{children}<div className="actions"><button className="button primary" onClick={close}>完成</button></div></section>
  </dialog>;
}

function MetadataDialog({ close, children, busy }: { close: () => void; children: ReactNode; busy: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="catalog-dialog" aria-labelledby="plugin-metadata-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>{children}</dialog>;
}

function UnlockDialog({ close, busy, children }: { close: () => void; busy: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="catalog-dialog" aria-labelledby="plugin-unlock-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>{children}</dialog>;
}

function LaunchParameters({ request }: { request: LaunchRequest }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState(request.values);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const choices = request.parameters.filter(parameter => parameter.choices.length > 1);
  const fields = (advanced: boolean) => choices.filter(parameter => !!parameter.advanced === advanced).map(parameter =>
    <label key={parameter.id}>{parameter.label}
      <select value={values[parameter.id]} onChange={event => setValues({ ...values, [parameter.id]: event.target.value })}>
        {parameter.choices.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>
    </label>);
  return <dialog ref={dialog} className="launch-dialog" aria-labelledby="plugin-launch-title"
    onClose={event => request.resolve(event.currentTarget.returnValue === 'launch' ? values : null)}>
    <header className="launch-dialog-header"><div><h2 id="plugin-launch-title">启动参数</h2><p>{request.name}</p>{request.plannedPort ? <p>预选本机端口 {request.plannedPort}，启动前会再次检查。</p> : null}</div></header>
    <form method="dialog" className="catalog-form">
      <div className="catalog-fields">{fields(false)}</div>
      {choices.some(parameter => parameter.advanced) ? <details><summary>高级参数</summary>
        <div className="catalog-fields">{fields(true)}</div></details> : null}
      <div className="launch-dialog-actions">
        <button type="submit" className="button" value="cancel">取消</button>
        <button type="submit" className="button primary" value="launch">{request.title}</button>
      </div>
    </form>
  </dialog>;
}

const baiduId = 'baidu-pan-transfers';
const iconFor = (icon: string) => icon === 'audio' ? AudioLines : icon === 'drive' ? HardDrive : icon === 'web' ? Globe : Blocks;

function PluginTileIcon({ icon, source }: { icon: string; source?: string }) {
  const [failed, setFailed] = useState(false);
  const Icon = iconFor(icon);
  return <span className="plugin-tile-icon" aria-hidden="true">
    {source && !failed
      ? <img src={source} alt="" onError={() => setFailed(true)} />
      : <Icon size={25} strokeWidth={1.65} />}
  </span>;
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function PluginOutput({ invoke, act, id }: { invoke: Invoke; act: Runtime['act']; id: string }) {
  const [text, setText] = useState('');
  useEffect(() => {
    let active = true;
    let timer = 0;
    async function read() {
      try {
        const logs = id === baiduId ? await invoke<Record<string, string>>('plugin_logs') : await act<Record<string, string>>({ action: 'logs', id });
        if (active) setText(Object.values(logs).filter(Boolean).join('\n'));
      } catch (failure) { if (active) setText(message(failure)); }
      finally { if (active) timer = window.setTimeout(read, 850); }
    }
    void read();
    return () => { active = false; window.clearTimeout(timer); };
  }, [act, id, invoke]);
  return <pre className="plugin-inline-log" tabIndex={0}>{text || '暂无输出。'}</pre>;
}

function PluginPage({ tab, instance, active, desktop, port, act, renderNative, releaseNative }: {
  tab: PluginTab; instance?: string | null; active: boolean; desktop: boolean; port?: number | null;
  act: Runtime['act']; renderNative: (id: string, managed: boolean) => ReactNode; releaseNative: (id: string) => void;
}) {
  const [address, setAddress] = useState<{ instance: string; url: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!instance) return;
    if (desktop) return () => releaseNative(instance);
    let alive = true;
    setError('');
    const validated = tab.id === baiduId
      ? Promise.resolve(`http://127.0.0.1:${port}/`)
      : act<string>({ action: 'plugin_web_address', id: instance });
    void validated.then(url => { if (alive) setAddress({ instance, url }); })
      .catch(failure => { if (alive) setError(message(failure)); });
    return () => { alive = false; };
  }, [act, desktop, instance, port, releaseNative, tab.id]);
  return <div className="plugin-page" hidden={!active}>
    {!instance ? <p role="status">插件尚未就绪。可在右侧启动或查看运行日志。</p>
      : desktop ? active && renderNative(instance, tab.id !== baiduId)
      : address?.instance === instance ? <iframe key={instance} title={tab.name} src={address.url}
          sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" />
      : <p role="status">{error || '正在连接插件…'}</p>}
  </div>;
}

export function PluginDesktop({ invoke, runtime, baidu, refreshBaidu, tabs, activeTab, visible, desktop, showControls, onOpen, renderNative, releaseNative, space, setSpace }: {
  invoke: Invoke; runtime: Runtime; baidu: Baidu | null; refreshBaidu: () => Promise<void>;
  tabs: PluginTab[]; activeTab: string; visible: boolean; desktop: boolean; showControls: boolean; onOpen: (tab: PluginTab) => void;
  renderNative: (id: string, managed: boolean) => ReactNode; releaseNative: (id: string) => void;
  space: 'public' | 'private'; setSpace: (space: 'public' | 'private') => void;
}) {
  const act = useCallback(<T,>(action: Record<string, unknown>) => invoke<T>('assets', { action }), [invoke]);
  const terminal = useCallback<TerminalCall>(request => act({ action: 'terminal', request }), [act]);
  const [layout, setLayout] = useState<Layout>({ order: [] });
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockOpen, setUnlockOpen] = useState(false);
  const locked = space === 'private' && !privacyToken();
  const [privateIds, setPrivateIds] = useState<string[]>([]);
  const [sorting, setSorting] = useState(false);
  const [editingMetadata, setEditingMetadata] = useState<{ id: string; category: string; tags: string; private: boolean } | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [configDirty, setConfigDirty] = useState(false);
  const [configError, setConfigError] = useState('');
  const [requirements, setRequirements] = useState<Record<string, Requirements>>({});
  const [panels, setPanels] = useState<Partial<Record<string, DetailView>>>({});
  const [sessions, setSessions] = useState<Session[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'attention'>('all');
  const [directoryView, setDirectoryView] = useState<'cards' | 'list'>('cards');
  const [scanResults, setScanResults] = useState<Record<string, { message: string; needsAttention: boolean }>>({});
  const [launchRequest, setLaunchRequest] = useState<LaunchRequest | null>(null);
  const launchResolver = useRef<LaunchRequest['resolve'] | null>(null);
  useEffect(() => () => launchResolver.current?.(null), []);
  const [operation, setOperation] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pending = useRef(new Set<string>());
  const dragged = useRef('');
  const detailRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const tileButtons = useRef(new Map<string, HTMLButtonElement>());
  const [dropTarget, setDropTarget] = useState('');
  const load = useCallback(async (selection?: { before: string; after: string }) => {
    const [next, discovered] = await Promise.all([act<Layout>({ action: 'plugin_layout' }), act<Row[]>({ action: 'scan_plugins' })]);
    const token = privacyToken();
    const privateItems = token ? await invoke<string[]>('privacy', { action: { action: 'plugins', token } }) : [];
    setPrivateIds(privateItems);
    setLayout(next); setRows(discovered);
    if (selection) setSelected(previous => previous === selection.before ? selection.after : previous);
    const ids = new Set([baiduId, ...(next.builtins ?? []).map(item => item.id), ...discovered.flatMap(row => row.id && row.plugin ? [row.id] : [])]);
    const entries = await Promise.all(Array.from(ids, async id => {
      try { return [id, await act<Requirements>({ action: 'plugin_requirements', id })] as const; }
      catch { return null; }
    }));
    setRequirements(Object.fromEntries(entries.filter(entry => entry !== null)));
    return { next, discovered };
  }, [act, invoke]);
  const refresh = useCallback(async () => {
    await Promise.all([runtime.refresh(), refreshBaidu(), terminal<Session[]>({ action: 'list' }).then(setSessions)]);
  }, [runtime.refresh, refreshBaidu, terminal]);

  function setError(id: string, error: string) { setErrors(current => ({ ...current, [id]: error })); }
  useEffect(() => {
    if (!visible) return;
    const read = () => { void load().catch(failure => setError('scan', message(failure))); };
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [load, visible]);
  useEffect(() => { if (visible) void refresh().catch(failure => setError('scan', message(failure))); }, [refresh, visible]);

  const tiles = new Map<string, Tile>();
  if (layout.order.includes(baiduId)) tiles.set(baiduId, { id: baiduId, name: baiduPluginName, description: '批量转存、链接检测与分享', icon: 'drive', iconData: layout.baiduIconData, path: baidu?.project || '' });
  for (const item of layout.builtins ?? []) tiles.set(item.id, { ...item, icon: 'audio', builtin: item });
  for (const row of rows) {
    const manifest = row.plugin?.manifest;
    const id = row.id ?? row.path;
    tiles.set(id, { id, name: manifest?.name || row.name || id, description: manifest?.description, icon: manifest?.icon || 'app', iconData: row.iconData, path: row.path, row });
  }
  const active = (key: string) => runtime.runs.find(run => run.target === `plugin:${key}` && isRunning(run));

  async function perform(key: string, label: string, run: () => Promise<void>) {
    if (pending.current.has(key)) return;
    pending.current.add(key);
    setOperation(previous => ({ ...previous, [key]: label }));
    setError(key, '');
    try { await run(); }
    catch (failure) { setError(key, message(failure)); }
    finally {
      pending.current.delete(key);
      setOperation(previous => ({ ...previous, [key]: '' }));
      void refresh().catch(failure => setError(key, message(failure)));
    }
  }

  async function scan() {
    const { next, discovered } = await load();
    const keys = [baiduId, ...(next.builtins || []).map(item => item.id), ...discovered.flatMap(row => row.id && row.plugin ? [row.id] : [])];
    setScanResults({});
    await Promise.all(keys.map(checkEnvironment));
  }

  async function checkEnvironment(key: string) {
    let result: { message: string; needsAttention: boolean };
    try {
      if (key === baiduId) {
        const check = await invoke<{ needsSetup: boolean }>('inspect_start');
        result = { message: check.needsSetup ? '打开时会补装依赖' : '环境可用', needsAttention: check.needsSetup };
      } else {
        const check = await runtime.act<{ exitCode: number | null; missing: string[] }>({ action: 'check_plugin', id: key });
        const needsAttention = Boolean(check.exitCode || check.missing.length);
        result = { message: needsAttention ? check.missing.join('、') || '环境有缺项，请查看运行日志' : '环境可用', needsAttention };
      }
    } catch (failure) { result = { message: message(failure), needsAttention: true }; }
    setScanResults(previous => ({ ...previous, [key]: result }));
  }

  function open(item: Tile, target: Target, fromDirectory = false) {
    if (launchResolver.current || pending.current.has(item.id)) return;
    const manifest = item.row?.plugin?.manifest;
    const missingWebConfig = needsWebConfig(manifest);
    const startSession = sessions.find(session => session.target === `plugin:${item.id}` && session.exitCode === null);
    if (!activeTab && (fromDirectory || missingWebConfig || startSession || manifest?.actions?.start?.execution === 'terminal') && !selectPlugin(item.id)) return;
    if (missingWebConfig) {
      changePanel(item.id, 'config');
      return;
    }
    const web = item.id === baiduId || !!item.builtin || !!item.row?.plugin?.manifest.web;
    const browser = target === 'browser' && !desktop ? window.open('about:blank', '_blank') : null;
    if (target === 'browser' && !desktop && !browser) {
      setError(item.id, '浏览器拦截了新标签页，请允许弹出窗口后重试。');
      return;
    }
    if (browser) {
      browser.opener = null;
      browser.document.title = item.name;
      browser.document.body.textContent = '正在等待插件就绪…';
    }
    void perform(item.id, '正在检查本机端口', async () => {
      const showLaunchStatus = (port: number | null) => {
        const status = port ? `正在检查环境并启动，预选端口 ${port}` : '正在检查环境并启动';
        setOperation(previous => ({ ...previous, [item.id]: status }));
        if (browser) browser.document.body.textContent = status;
      };
      let opened = false;
      try {
        if (item.id === baiduId) {
          const check = await invoke<{ project: string; needsSetup: boolean; existing: boolean; plannedPort: number }>('inspect_start');
          showLaunchStatus(check.plannedPort);
          if (!check.existing) await invoke('start_plugin', {
            approved: true, install: check.needsSetup, project: check.project, plannedPort: check.plannedPort,
          });
          if (target === 'browser') {
            if (browser) {
              const state = await invoke<Baidu>('plugin_status');
              if (!state.port) throw new Error('插件尚未就绪');
              browser.location.replace(`http://127.0.0.1:${state.port}/`);
            } else await invoke('open_plugin_browser');
            opened = true;
          }
        } else {
          if (startSession && target !== 'browser') {
            setPanels(previous => ({ ...previous, [item.id]: 'terminal' }));
            return;
          }
          const plannedPort = web ? await runtime.act<number | null>({ action: 'inspect_plugin_port', id: item.id }) : null;
          showLaunchStatus(plannedPort);
          let parameterSchema: LaunchParameter[] | undefined;
          let parameters: Selections = {};
          let allowDownload = false;
          while (true) {
            const result = await runtime.act<{ id?: string; needsModel?: boolean; sessionId?: string; parameters?: LaunchParameter[] }>({
              action: 'ensure_plugin', id: item.id, plannedPort, options: { parameters, parameterSchema, allowDownload },
            });
            if (result.parameters !== undefined || (result.needsModel &&
              !window.confirm(`${item.name} 缺少模型，需要下载安装。继续启动？`))) {
              if (result.parameters !== undefined) {
                parameterSchema = result.parameters;
                parameters = Object.fromEntries(parameterSchema.map(parameter => [parameter.id,
                  parameter.choices.some(choice => choice.value === parameters[parameter.id]) ? parameters[parameter.id] : parameter.default]));
              }
              if (parameterSchema?.some(parameter => parameter.choices.length > 1)) {
                if (launchResolver.current) throw new Error('请先完成当前的启动参数选择');
                const selected = await new Promise<Selections | null>(resolve => {
                  const finish = (values: Selections | null) => {
                    launchResolver.current = null;
                    setLaunchRequest(null);
                    resolve(values);
                  };
                  launchResolver.current = finish;
                  setLaunchRequest({ parameters: parameterSchema!, values: parameters, resolve: finish, name: item.name, plannedPort,
                    title: target === 'browser' ? '浏览器打开' : target === 'service' ? '运行' : '打开' });
                });
                if (!selected) return;
                parameters = selected;
              } else if (result.parameters === undefined) return;
              allowDownload = false;
              continue;
            }
            if (result.needsModel) {
              if (allowDownload) throw new Error('模型准备尚未完成');
              allowDownload = true;
              continue;
            }
            if (result.sessionId) setPanels(previous => ({ ...previous, [item.id]: 'terminal' }));
            if (target === 'browser') {
              if (!result.id) throw new Error('插件尚未就绪');
              if (browser) browser.location.replace(await runtime.act<string>({ action: 'plugin_web_address', id: result.id }));
              else await runtime.act({ action: 'open_web', id: result.id });
              opened = true;
            }
            break;
          }
        }
        await refresh();
        if (target === 'embedded' && web) onOpen(item);
      } finally { if (!opened) browser?.close(); }
    });
  }

  function stop(key: string, force = false) {
    if (force && !window.confirm('强制结束插件及其受管进程？')) return;
    const current = active(key);
    const startSession = sessions.find(session => session.target === `plugin:${key}` && session.exitCode === null);
    void perform(key, '正在关闭', async () => {
      if (key === baiduId) await invoke(force ? 'force_stop' : 'stop_plugin');
      else if (current) await runtime.act({ action: 'stop', id: current.id, force });
      else if (startSession) await terminal({ action: 'close', id: startSession.id });
    });
  }
  function restart(key: string) {
    void perform(key, '正在重启', async () => {
      if (key === baiduId) await invoke('restart_plugin');
      else await runtime.act({ action: 'restart_managed_plugin', id: key });
    });
  }
  function canDiscardConfig() {
    if (panels[id] === 'config' && pending.current.has(id)) return false;
    return !configDirty || window.confirm('脚本配置有未保存的修改，放弃修改？');
  }
  function selectPlugin(key: string) {
    if (key === listItem?.id) return true;
    if (!canDiscardConfig()) return false;
    setSelected(key);
    if (key) setPanels(previous => ({ ...previous, [key]: 'overview' }));
    return true;
  }
  function changePanel(key: string, view: DetailView) {
    if (panels[key] === view) return true;
    if (key === id && !canDiscardConfig()) return false;
    setPanels(previous => ({ ...previous, [key]: view }));
    return true;
  }
  function editMetadata(item: Tile) {
    if (!selectPlugin(item.id) || !changePanel(item.id, 'overview')) return;
    setError(item.id, '');
    const info = metadata(item.id);
    setEditingMetadata({ id: item.id, category: info.category, tags: info.tags.join('，'), private: privateIds.includes(item.id) });
  }
  const clearSelection = useCallback(() => {
    setSelected('');
    setStatusFilter('all');
    setPanels({});
    setProject(null);
    setConfigDirty(false);
    setEditingMetadata(null);
  }, []);
  async function openMenu(key: string) {
    const spec = await runtime.act({ action: 'inspect_plugin_action', id: key, role: 'menu' });
    await runtime.act({ action: 'start', id: `plugin-action:menu:${key}`, confirmed: spec });
    await refresh();
    setPanels(previous => ({ ...previous, [key]: 'terminal' }));
  }
  const ordered = [...layout.order, ...Array.from(tiles.keys()).filter(key => !layout.order.includes(key))];
  const metadata = (key: string): Metadata => layout.metadata?.[key] ?? { category: '', tags: [], favorite: false };
  const spaceItems = locked ? [] : ordered.filter(key => space === 'private' ? privateIds.includes(key) : !privateIds.includes(key));
  const categories = [...new Set(spaceItems.map(key => metadata(key).category).filter(Boolean))].sort();
  const tags = [...new Set(spaceItems.flatMap(key => metadata(key).tags))].sort();
  const selectedCategory = categories.includes(category) ? category : '';
  const selectedTag = tags.includes(tag) ? tag : '';
  function tileStatus(tile: Tile) {
    const key = tile.id;
    const run = active(key);
    if ((key === baiduId && baidu?.state === 'stopping') || run?.state === 'stopping') return { label: '正在停止', tone: 'stopping', group: 'running' };
    if ((key === baiduId && baidu?.port) || run?.webReady) return { label: '运行中', tone: 'online', group: 'running' };
    if (run?.state === 'running' && !tile.row?.plugin?.manifest.web && !tile.builtin) return { label: '运行中', tone: 'online', group: 'running' };
    if (run) return { label: '正在启动', tone: 'stopping', group: 'running' };
    if (sessions.some(session => session.target === `plugin:${key}` && session.exitCode === null)) return { label: '运行中', tone: 'online', group: 'running' };
    if (tile.row && !tile.row.plugin) return { label: tile.row.error ? '配置异常' : '缺少启动入口', tone: 'failed', group: 'attention' };
    if (tile.builtin?.missing || requirements[key]?.hasStart === false || needsWebConfig(tile.row?.plugin?.manifest) || errors[key] || scanResults[key]?.needsAttention) return { label: '需要检查', tone: 'failed', group: 'attention' };
    if (scanResults[key]) return { label: '环境就绪', tone: 'offline', group: 'all' };
    return { label: '未启动', tone: 'offline', group: 'all' };
  }
  const matching = (locked ? [] : ordered).flatMap(key => {
    const tile = tiles.get(key);
    const info = metadata(key);
    return tile && (space === 'private' ? privateIds.includes(key) : !privateIds.includes(key)) && `${tile.name} ${tile.description || ''} ${key} ${info.category} ${info.tags.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!selectedCategory || selectedCategory === info.category) && (!selectedTag || info.tags.includes(selectedTag)) && (!favorites || info.favorite) ? [tile] : [];
  }).sort((a, b) => Number(metadata(b.id).favorite) - Number(metadata(a.id).favorite));
  const runningCount = matching.filter(tile => tileStatus(tile).group === 'running').length;
  const attentionCount = matching.filter(tile => tileStatus(tile).group === 'attention').length;
  const filtered = statusFilter === 'all' ? matching : matching.filter(tile => tileStatus(tile).group === statusFilter);
  const selectedMatch = filtered.find(tile => tile.id === selected);
  const keepConfig = !activeTab && panels[selected] === 'config' && (configDirty || !!operation[selected]);
  const editingOutsideResults = keepConfig && !selectedMatch && spaceItems.includes(selected);
  const listItem = locked ? undefined : selectedMatch ?? (editingOutsideResults ? tiles.get(selected) : filtered[0]);
  const id = activeTab || listItem?.id || '';
  const item = tiles.get(id);
  const configured = !!item && !item.row?.error && (!item.row || !!item.row.plugin);
  const detailItem = activeTab ? (showControls && item) || undefined : listItem;
  const configPath = detailItem && panels[detailItem.id] === 'config' ? detailItem.path : '';
  useEffect(() => {
    if (!visible || !id || !configured) return;
    let alive = true;
    void act<Requirements>({ action: 'plugin_requirements', id }).then(info => {
      if (alive) setRequirements(current => ({ ...current, [id]: info }));
    }).catch(failure => { if (alive) setError(id, message(failure)); });
    return () => { alive = false; };
  }, [act, configured, id, rows, visible]);
  useEffect(() => {
    const next = listItem?.id ?? '';
    if (selected === next) return;
    setSelected(next);
    setEditingMetadata(null);
    if (next) setPanels(previous => ({ ...previous, [next]: 'overview' }));
  }, [selected, listItem?.id]);
  useEffect(() => {
    const reset = () => { if (!privacyToken()) clearSelection(); };
    window.addEventListener('privacy-session-change', reset);
    return () => window.removeEventListener('privacy-session-change', reset);
  }, [clearSelection]);
  useEffect(() => {
    setProject(null);
    setConfigDirty(false);
    setConfigError('');
    if (!configPath) return;
    let current = true;
    void act<Project>({ action: 'read_plugin_config', path: configPath })
      .then(value => { if (current) setProject(value); })
      .catch(failure => { if (current) setConfigError(message(failure)); });
    return () => { current = false; };
  }, [act, configPath]);
  async function saveMetadata(key: string, info: Metadata) {
    await act({ action: 'set_plugin_metadata', id: key, ...info });
    await load();
  }
  const sortedTiles = ordered.flatMap(key => tiles.has(key) && (space === 'private' ? privateIds.includes(key) : !privateIds.includes(key)) ? [tiles.get(key)!] : [])
    .sort((a, b) => Number(metadata(b.id).favorite) - Number(metadata(a.id).favorite));
  async function moveWithinGroup(from: string, target: string, after: boolean) {
    const group = ordered.filter(key => metadata(key).favorite === metadata(from).favorite && privateIds.includes(key) === privateIds.includes(from) && key !== from);
    const index = group.indexOf(target);
    if (index < 0) throw new Error('插件已变化，请刷新列表');
    const before = after ? group[index + 1] ?? null : target;
    await act({ action: 'move_plugin', id: from, before });
    await load();
  }

  function renderMetadataDialog(tile: Tile) {
    return editingMetadata?.id === tile.id ? <MetadataDialog busy={!!operation[tile.id]} close={() => setEditingMetadata(null)}><form className="catalog-panel catalog-form" onSubmit={event => { event.preventDefault(); void perform(tile.id, '正在保存分类', async () => { await saveMetadata(tile.id, { ...metadata(tile.id), category: editingMetadata.category.trim(), tags: [...new Set(editingMetadata.tags.split(/[,，]/).map(value => value.trim()).filter(Boolean))] }); if (editingMetadata.private !== privateIds.includes(tile.id)) { const token = privacyToken(); if (!token) throw new Error('请先解锁隐私空间。分类与标签已保存。'); try { await invoke('privacy', { action: { action: 'set_plugin', token, id: tile.id, private: editingMetadata.private } }); } catch (failure) { throw new Error(`分类与标签已保存，但隐私空间设置未保存：${message(failure)}`); } if (privacyToken() === token) setPrivacyToken(token); } setEditingMetadata(null); }); }}><h2 id="plugin-metadata-title">分类与标签</h2><p>{tile.name}</p>{errors[tile.id] ? <p role="alert" className="feedback">{errors[tile.id]}</p> : null}<fieldset className="catalog-form-fields" disabled={!!operation[tile.id]}><label>分类<input value={editingMetadata.category} onChange={event => setEditingMetadata({ ...editingMetadata, category: event.target.value })} list="plugin-categories" /></label><datalist id="plugin-categories">{categories.map(value => <option key={value} value={value} />)}</datalist><div className="actions" role="group" aria-label="已有分类">{categories.map(value => <button type="button" className="button" key={value} aria-pressed={editingMetadata.category === value} onClick={() => setEditingMetadata({ ...editingMetadata, category: value })}>{value}</button>)}</div><label>标签<input value={editingMetadata.tags} onChange={event => setEditingMetadata({ ...editingMetadata, tags: event.target.value })} placeholder="输入新标签，用逗号分隔" aria-describedby="plugin-tag-help" /><small id="plugin-tag-help" className="skill-muted">可多选已有标签，也可输入自定义标签。</small></label><div className="actions" role="group" aria-label="已有标签">{tags.map(value => { const selected = editingMetadata.tags.split(/[,，]/).map(item => item.trim()).filter(Boolean); return <button type="button" className="button" key={value} aria-pressed={selected.includes(value)} onClick={() => setEditingMetadata({ ...editingMetadata, tags: (selected.includes(value) ? selected.filter(item => item !== value) : [...selected, value]).join('，') })}>{value}</button>; })}</div><label className="check-label"><input type="checkbox" checked={editingMetadata.private} disabled={!privacyToken()} onChange={event => setEditingMetadata({ ...editingMetadata, private: event.target.checked })} />放入隐私空间</label>{!privacyToken() ? <small className="skill-muted">请先解锁隐私空间，再调整此设置。</small> : null}</fieldset><div className="actions"><button className="button primary" disabled={!!operation[tile.id]}>保存</button><button type="button" className="button" disabled={!!operation[tile.id]} onClick={() => setEditingMetadata(null)}>取消</button></div></form></MetadataDialog> : null;
  }

  function pluginControls(item: Tile) {
    const id = item.id;
    const configured = !item.row?.error && (!item.row || !!item.row.plugin);
    const current = active(id);
    const startSession = sessions.find(session => session.target === `plugin:${id}` && session.exitCode === null);
    const web = id === baiduId || !!item.builtin || !!item.row?.plugin?.manifest.web;
    const online = id === baiduId ? !!baidu?.port : web ? !!current?.webReady : current?.state === 'running' || !!startSession;
    const running = id === baiduId ? !!baidu?.port : !!current || !!startSession;
    const stopping = id === baiduId ? baidu?.state === 'stopping' : current?.state === 'stopping';
    const canStop = id !== baiduId || !!baidu?.managed;
    const busy = !!operation[id] || (id === baiduId && !!baidu?.operation);
    return { configured, current, startSession, web, online, running, stopping, canStop, busy };
  }

  function renderServiceActions(item: Tile, controls: ReturnType<typeof pluginControls>, fromDirectory = false) {
    const { configured, current, startSession, online, running, stopping, canStop, busy } = controls;
    const runAction = (action: () => void) => {
      if (!fromDirectory || selectPlugin(item.id)) action();
    };
    return <div className="actions plugin-service-actions" role="group" aria-label={`${item.name}服务操作`}>
      <div className="plugin-switch" role="group" aria-label="服务开关">
        <button className="button" aria-pressed={running && !stopping} disabled={busy || running || !configured || requirements[item.id]?.hasStart === false} onClick={() => open(item, 'service', fromDirectory)}>运行</button>
        <button className="button" aria-pressed={!running} disabled={busy || stopping || !running || !canStop} onClick={() => runAction(() => stop(item.id))}>关闭</button>
      </div>
      <button className="button" disabled={busy || stopping || !online || !canStop || !!startSession} onClick={() => runAction(() => restart(item.id))}>重启</button>
      {(item.id === baiduId ? baidu?.forceAvailable : current?.canForce) ? <button className="button danger" disabled={busy} onClick={() => runAction(() => stop(item.id, true))}>强制结束</button> : null}
    </div>;
  }

  function renderInspector(item: Tile) {
    const id = item.id;
    const req = requirements[id];
    const controls = pluginControls(item);
    const { configured, current, startSession, web, online, running, stopping, canStop, busy } = controls;
    const last = runtime.runs.find(run => run.target === `plugin:${id}`);
    const setup = runtime.runs.find(run => run.target === `plugin-action:prepare:${id}` || run.target === `plugin-action:check:${id}`);
    const logId = id === baiduId ? id : (setup && (!last || setup.started >= last.started) ? setup.id : last?.id);
    const menu = sessions.find(session => session.target === `plugin-action:menu:${id}` && session.exitCode === null);
    const terminalSession = menu || startSession;
    const view = panels[id] ?? 'overview';
    const hasStart = configured && (req?.hasStart !== false || id === baiduId);
    const canOpen = !busy && !stopping && hasStart;
    const missingWebConfig = needsWebConfig(item.row?.plugin?.manifest);
    const browserAction = (web || missingWebConfig) && <button className="button" disabled={!canOpen} onClick={() => open(item, 'browser')}>浏览器打开</button>;
    const summary = tileStatus(item);
    const status = <span className={`state ${summary.tone}`}><i />{summary.label}</span>;
    const launchActions = <div className="plugin-launch-actions">
      <div className="actions">
        <button className="button primary" disabled={!canOpen} onClick={() => open(item, 'embedded')}>打开</button>
        {browserAction}
      </div>
      {renderServiceActions(item, controls)}
    </div>;
    return <section ref={activeTab ? undefined : detailRef} className={activeTab ? 'plugin-inspector glass catalog-panel' : 'plugin-detail glass catalog-panel'} aria-label={`${item.name}详情`} tabIndex={activeTab ? undefined : -1}>
      <header className="plugin-detail-header">
        {!activeTab ? <button type="button" className="button plugin-return" onClick={() => {
          const target = tileButtons.current.get(id) ?? searchRef.current;
          target?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: 'nearest' });
        }}>返回{selectedMatch ? directoryView === 'cards' ? '原卡片' : '原列表项' : '搜索结果'}</button> : null}
        <div className="section-header"><h2>{item.name}</h2>
        </div>
        {view === 'config' && (configDirty || editingOutsideResults) ? <p className="plugin-config-notice" role="status">
          {editingOutsideResults ? '当前插件不在筛选结果中。' : ''}{configDirty ? '有未保存的配置修改。' : ''}
        </p> : null}
        <div className="actions plugin-detail-nav" role="group" aria-label="详情视图">
          {(Object.keys(detailViews) as DetailView[]).filter(value => value !== 'config' || item.path).map(value =>
            <button className="button plugin-view-button" key={value} aria-pressed={value === view} onClick={() => changePanel(id, value)}>{detailViews[value]}</button>)}
        </div>
      </header>
      <div className="plugin-detail-body" key={`${id}:${view}`}>
        {errors[id] ? <p role="alert" className="feedback">{errors[id]}</p> : null}
        {view === 'overview' ? <>
        {item.description ? <p>{item.description}</p> : null}
        <div className="plugin-service" role="status">{status}
          <span>{operation[id] || (stopping ? baidu?.task === 'paused' && id === baiduId ? '请恢复当前任务，完成后退出' : '正在等待服务退出'
            : current && !online ? '正在启动' : scanResults[id]?.message || item.row?.error)}</span></div>
        {missingWebConfig ? <p>请先在「脚本配置」中补齐托管 WebUI 设置。</p> : null}
        {activeTab ? launchActions : <div className="plugin-task-overview">
          <div className="actions">
            {hasStart ? <button className="button primary" disabled={!canOpen} onClick={() => open(item, 'embedded')}>{online ? '进入工作区' : '打开'}</button>
              : summary.group === 'attention' && item.path ? <button className="button primary" onClick={() => changePanel(id, 'config')}>检查脚本配置</button> : null}
            {browserAction}
            {configured && summary.group === 'attention' ? <button className="button" disabled={busy} onClick={() => void perform(id, '正在检查环境', () => checkEnvironment(id))}>检查环境</button> : null}
            <button className="button" onClick={() => changePanel(id, 'logs')}>查看运行日志</button>
          </div>
          <div className="plugin-task-summary">
          <section className="plugin-task-activity" aria-label="需要检查的插件">
            <h3>需要检查</h3>
            {attentionCount ? <button className="button" onClick={() => { if (canDiscardConfig()) setStatusFilter('attention'); }}>查看 {attentionCount} 个插件</button>
              : <p>当前结果没有需要检查的插件。</p>}
          </section>
          <section className="plugin-task-activity" aria-label="当前插件最近活动">
            <h3>最近活动</h3>
            {last ? <p><time dateTime={new Date(last.started * 1000).toISOString()}>{new Date(last.started * 1000).toLocaleTimeString()}</time>
              {' · '}{isRunning(last) ? '启动当前实例' : last.exitCode === null ? '上次运行已结束' : `上次运行退出码 ${last.exitCode}`}</p>
              : <p>暂无托管运行记录。</p>}
          </section>
          </div>
        </div>}
        {!canStop && running ? <p>此实例由外部入口启动，请从原入口关闭。</p> : null}
        {!activeTab ? <div className="plugin-detail-metadata">
          <div className="plugin-card-tags">{[metadata(id).category || '未分类', ...metadata(id).tags].map((value, index) =>
            <span key={`${value}-${index}`}>{value}</span>)}</div>
          <div className="actions">
            <button className="button" onClick={() => editMetadata(item)}>分类与标签</button>
            <button className="button plugin-favorite" disabled={busy} aria-pressed={metadata(id).favorite}
              onClick={() => void perform(id, '正在保存收藏', () => saveMetadata(id, { ...metadata(id), favorite: !metadata(id).favorite }))}>
              {metadata(id).favorite ? '取消收藏' : '收藏此插件'}
            </button>
          </div>
        </div> : null}
        </> : null}
        {view === 'config' ? (project?.path === item.path ? <PluginConfig key={item.path} project={project} busy={busy}
          onDirtyChange={setConfigDirty} save={manifest => perform(id, '正在保存配置', async () => {
            const saved = await act<{ id: string }>({ action: 'save_plugin_config', path: project.path, expected: project.source, manifest });
            setConfigDirty(false);
            setPanels(previous => ({ ...previous, [id]: 'overview', [saved.id]: 'overview' }));
            await load({ before: id, after: saved.id });
          })} /> : configError ? <p role="alert" className="feedback">{configError}</p> : <p role="status">正在读取脚本配置…</p>) : null}
        {view === 'terminal' ? terminalSession ? <>
          <button className="button" onClick={() => void perform(id, '正在结束会话', async () => { await terminal({ action: 'close', id: terminalSession.id }); })}>结束会话</button>
          <Suspense fallback={<p>正在加载终端…</p>}><PluginTerminal key={terminalSession.id} call={terminal} id={terminalSession.id} /></Suspense>
        </> : <>
          {operation[id] ? <p role="status">{operation[id]}</p> : null}
          <button className="button" disabled={busy || !req?.actions.includes('menu')} onClick={() => void perform(id, '正在打开综合脚本', () => openMenu(id))}>打开综合脚本</button>
          {req && !req.actions.includes('menu') ? <p>此插件没有配置综合脚本。</p> : null}
        </> : null}
        {view === 'logs' ? logId ? <PluginOutput key={logId} invoke={invoke} act={runtime.act} id={logId} /> : <p>暂无运行日志。</p> : null}
      </div>
      {!activeTab ? renderMetadataDialog(item) : null}
    </section>;
  }

  return <section className="plugin-desktop">
    {launchRequest ? <LaunchParameters request={launchRequest} /> : null}
    {!activeTab && locked && unlockOpen ? <UnlockDialog busy={!!operation.privacy} close={() => { setUnlockOpen(false); setUnlockPassword(''); }}><form className="catalog-panel catalog-form" onSubmit={event => { event.preventDefault(); void perform('privacy', '正在解锁', async () => { const result = await invoke<{ token: string }>('privacy', { action: { action: 'unlock', password: unlockPassword } }); setUnlockPassword(''); setUnlockOpen(false); setPrivacyToken(result.token); }); }}><h2 id="plugin-unlock-title">解锁隐私空间</h2><label>密码<input autoFocus type="password" autoComplete="current-password" required disabled={!!operation.privacy} value={unlockPassword} onChange={event => setUnlockPassword(event.target.value)} /></label>{errors.privacy ? <p className="feedback" role="alert">{errors.privacy}</p> : null}<div className="actions"><button type="button" className="button" disabled={!!operation.privacy} onClick={() => { setUnlockOpen(false); setUnlockPassword(''); }}>取消</button><button className="button primary" disabled={!!operation.privacy}>解锁</button></div></form></UnlockDialog> : null}
    {sorting && !activeTab && !locked ? <SortDialog close={() => setSorting(false)}>{errors.scan ? <p className="feedback" role="alert">{errors.scan}</p> : null}{operation.scan ? <p role="status">{operation.scan}</p> : null}{!sortedTiles.length ? <p>当前空间没有插件。</p> : null}{sortedTiles.map((tile, index) => {
      const previous = sortedTiles[index - 1];
      const next = sortedTiles[index + 1];
      return <div className="section-header" key={tile.id}><span>{metadata(tile.id).favorite ? '★ ' : ''}{tile.name}</span><div className="actions">
        <button className="button" disabled={!!operation.scan || !previous || metadata(previous.id).favorite !== metadata(tile.id).favorite} onClick={() => void perform('scan', '正在保存排序', () => moveWithinGroup(tile.id, previous.id, false))}>上移</button>
        <button className="button" disabled={!!operation.scan || !next || metadata(next.id).favorite !== metadata(tile.id).favorite} onClick={() => void perform('scan', '正在保存排序', () => moveWithinGroup(tile.id, next.id, true))}>下移</button>
      </div></div>;
    })}</SortDialog> : null}
    {!activeTab ? <WorkspaceHeading title="插件" description="查找已接入的插件并查看运行状态。">
      <input ref={searchRef} className="plugin-search" aria-label="搜索插件" placeholder="搜索插件" value={query} onChange={event => setQuery(event.target.value)} />
      <button className="button" disabled={!!operation.scan} onClick={() => void perform('scan', '正在检查插件环境', scan)}>
        <ScanLine size={16} />{operation.scan || '扫描插件'}
      </button>
    </WorkspaceHeading> : null}
    <div className={`plugin-workspace ${activeTab ? detailItem ? 'with-inspector' : '' : 'with-plugin-detail'}`}>
      <div className="plugin-main">
        {errors.scan ? <p role="alert" className="feedback">{errors.scan}</p> : null}
        {!activeTab ? <div className="actions" role="group" aria-label="插件空间"><button className="button" aria-pressed={space === 'public'} onClick={() => { if (space === 'public' || !canDiscardConfig()) return; clearSelection(); setSpace('public'); setCategory(''); setTag(''); setUnlockPassword(''); setError('privacy', ''); }}>公共空间</button><button className="button" aria-pressed={space === 'private'} onClick={() => { if (space === 'private' || !canDiscardConfig()) return; clearSelection(); setSpace('private'); setCategory(''); setTag(''); }}>隐私空间</button>{privacyToken() ? <button className="button" disabled={!!operation.privacy} onClick={() => void perform('privacy', '正在锁定', async () => { await invoke('privacy', { action: { action: 'lock' } }); setPrivacyToken(null); })}>快速锁定</button> : null}</div> : null}
        {!activeTab && locked ? <section className="glass catalog-panel plugin-locked"><p>隐私空间已锁定</p><button className="button primary" onClick={() => { setError('privacy', ''); setUnlockPassword(''); setUnlockOpen(true); }}>输入密码解锁</button><p>请先在设置中配置密码和自动锁定时间。</p></section> : null}
        {!activeTab ? <div className="actions"><select aria-label="插件分类" disabled={locked} value={selectedCategory} onChange={event => setCategory(event.target.value)}><option value="">全部分类</option>{categories.map(value => <option key={value}>{value}</option>)}</select><select aria-label="插件标签" disabled={locked} value={selectedTag} onChange={event => setTag(event.target.value)}><option value="">全部标签</option>{tags.map(value => <option key={value}>{value}</option>)}</select><label className="check-label"><input type="checkbox" disabled={locked} checked={favorites} onChange={event => setFavorites(event.target.checked)} />仅收藏</label><button className="button" disabled={locked} onClick={() => { setError('scan', ''); setSorting(true); }} aria-expanded={sorting}>排序设置</button></div> : null}
        {!activeTab && !locked ? <div className="actions plugin-directory-controls"><div className="actions plugin-status-filters" role="group" aria-label="插件状态筛选">
          {([['all', '全部', matching.length], ['running', '运行中', runningCount], ['attention', '需要检查', attentionCount]] as const).map(([value, label, count]) =>
            <button key={value} className="button" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>{label} {count}</button>)}
        </div><div className="actions plugin-directory-view" role="group" aria-label="插件目录视图">
          <button type="button" className="button" aria-pressed={directoryView === 'cards'} onClick={() => setDirectoryView('cards')}><LayoutGrid size={15} aria-hidden="true" />卡片</button>
          <button type="button" className="button" aria-pressed={directoryView === 'list'} onClick={() => setDirectoryView('list')}><List size={15} aria-hidden="true" />列表</button>
        </div></div> : null}
        <div className="plugin-tiles plugin-task-list" data-view={directoryView} hidden={!!activeTab || locked}>
          {filtered.map(tile => {
            const state = tileStatus(tile);
            const controls = pluginControls(tile);
            const sortable = statusFilter === 'all' && layout.order.includes(tile.id) && !query.trim() && !selectedCategory && !selectedTag && !favorites;
            const canDrop = () => sortable && !!dragged.current && dragged.current !== tile.id &&
              metadata(dragged.current).favorite === metadata(tile.id).favorite;
            return <TiltedCard key={tile.id}
              data-selected={listItem?.id === tile.id}
              data-drop-position={dropTarget === `${tile.id}:before` ? 'before' : dropTarget === `${tile.id}:after` ? 'after' : undefined}
              onDragOver={event => {
                if (!canDrop()) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const rect = event.currentTarget.getBoundingClientRect();
                setDropTarget(`${tile.id}:${event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'}`);
              }}
              onDragLeave={event => {
                if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                setDropTarget(previous => previous.startsWith(`${tile.id}:`) ? '' : previous);
              }}
              onDrop={event => {
                if (!canDrop()) return;
                event.preventDefault();
                const from = dragged.current;
                const rect = event.currentTarget.getBoundingClientRect();
                const after = event.clientY > rect.top + rect.height / 2;
                dragged.current = '';
                setDropTarget('');
                void perform('scan', '正在保存排序', () => moveWithinGroup(from, tile.id, after));
              }}><div className="plugin-card-heading"><button type="button" className="plugin-card-button" aria-label={tile.name}
              ref={button => { if (button) tileButtons.current.set(tile.id, button); else tileButtons.current.delete(tile.id); }}
              aria-pressed={listItem?.id === tile.id}
              draggable={sortable}
              title={sortable ? '点击查看详情，拖动排序' : '查看详情'}
              onDragStart={event => {
                if (!sortable) return;
                dragged.current = tile.id;
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', tile.name);
              }}
              onDragEnd={() => { dragged.current = ''; setDropTarget(''); }}
              onClick={event => {
                if (!selectPlugin(tile.id)) return;
                const workspace = event.currentTarget.closest('.plugin-workspace');
                if (workspace && workspace.clientWidth < 760) {
                  requestAnimationFrame(() => {
                    detailRef.current?.focus({ preventScroll: true });
                    detailRef.current?.scrollIntoView({ block: 'start' });
                  });
                }
              }}>
              <PluginTileIcon key={tile.iconData} icon={tile.icon} source={tile.iconData} />
              <span className="plugin-card-copy"><strong>{tile.name}</strong>{tile.description ? <small>{tile.description}</small> : null}</span>
            </button>
            <div className="plugin-card-operations">
              <span className={`state ${state.tone}`}><i />{state.label}</span>
              {controls.configured ? renderServiceActions(tile, controls, true) : null}
            </div>
            </div>
            </TiltedCard>;
          })}
          {!filtered.length ? <div className="glass overview-empty"><p>{query.trim() || selectedCategory || selectedTag || favorites || statusFilter !== 'all' ? '没有匹配的插件，请调整筛选条件。' : '当前空间没有插件。'}</p>{query.trim() || selectedCategory || selectedTag || favorites || statusFilter !== 'all' ? <button className="button" onClick={() => { setQuery(''); setCategory(''); setTag(''); setFavorites(false); setStatusFilter('all'); }}>清除筛选</button> : null}</div> : null}
        </div>
        {tabs.map(tab => <PluginPage key={tab.id} tab={tab} active={visible && activeTab === tab.id}
          desktop={desktop} act={runtime.act} port={tab.id === baiduId ? baidu?.port : undefined}
          instance={tab.id === baiduId ? baidu?.instanceId : runtime.runs.find(run => run.target === `plugin:${tab.id}` && run.webReady)?.id}
          renderNative={renderNative} releaseNative={releaseNative} />)}
      </div>
      {detailItem ? renderInspector(detailItem) : !activeTab ? <section className="plugin-detail glass catalog-panel" aria-label="插件详情">
        <header className="plugin-detail-header"><h2>插件详情</h2></header>
        <div className="plugin-detail-body"><p>{locked ? '解锁后可查看插件详情。' : '没有可显示的插件。'}</p></div>
      </section> : null}
    </div>
  </section>;
}
