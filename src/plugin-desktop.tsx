import { AudioLines, Blocks, Globe, HardDrive, ScanLine, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Invoke } from './catalog';
import { baiduPluginName, isRunning, type Runtime } from './running';
import { PluginConfig, type Manifest, type Project, type Role } from './plugin-config';
import type { Session, TerminalCall } from './plugin-terminal';

const PluginTerminal = lazy(() => import('./plugin-terminal'));
type Row = { id?: string; name?: string; path: string; plugin?: { manifest: Manifest }; error?: string };
type Builtin = { id: string; name: string; description: string; path: string; missing: string | null; models: string[] };
type Layout = { order: string[]; builtins?: Builtin[] };
type Tile = { id: string; name: string; description?: string; icon: string; path: string; row?: Row; builtin?: Builtin };
type Requirements = { actions: Role[]; hasStart: boolean; web: Manifest['web'] };
type Baidu = { project: string; state: string; port: number | null; instanceId: string | null;
  operation: string | null; managed: boolean; forceAvailable: boolean; task: string | null };
export type PluginTab = { id: string; name: string };
type Target = 'embedded' | 'browser' | 'service';
const baiduId = 'baidu-pan-transfers';
const iconFor = (icon: string) => icon === 'audio' ? AudioLines : icon === 'drive' ? HardDrive : icon === 'web' ? Globe : Blocks;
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

export function PluginDesktop({ invoke, runtime, baidu, refreshBaidu, tabs, activeTab, visible, desktop, showControls, onOpen, renderNative, releaseNative }: {
  invoke: Invoke; runtime: Runtime; baidu: Baidu | null; refreshBaidu: () => Promise<void>;
  tabs: PluginTab[]; activeTab: string; visible: boolean; desktop: boolean; showControls: boolean; onOpen: (tab: PluginTab) => void;
  renderNative: (id: string, managed: boolean) => ReactNode; releaseNative: (id: string) => void;
}) {
  const act = useCallback(<T,>(action: Record<string, unknown>) => invoke<T>('assets', { action }), [invoke]);
  const terminal = useCallback<TerminalCall>(request => act({ action: 'terminal', request }), [act]);
  const [layout, setLayout] = useState<Layout>({ order: [baiduId] });
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [project, setProject] = useState<Project | null>(null);
  const [requirements, setRequirements] = useState<{ id: string; info: Requirements } | null>(null);
  const [panels, setPanels] = useState<Record<string, 'terminal' | 'logs'>>({});
  const [sessions, setSessions] = useState<Session[]>([]);
  const [scanResults, setScanResults] = useState<Record<string, string>>({});
  const [mode, setMode] = useState('official');
  const [model, setModel] = useState('0.6B-Base');
  const [operation, setOperation] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const pending = useRef(new Set<string>());
  const dragged = useRef('');
  const load = useCallback(async () => {
    const [next, discovered] = await Promise.all([act<Layout>({ action: 'plugin_layout' }), act<Row[]>({ action: 'scan_plugins' })]);
    setLayout(next); setRows(discovered);
    return { next, discovered };
  }, [act]);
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

  const id = activeTab || selected;
  const tiles = new Map<string, Tile>([[baiduId, { id: baiduId, name: baiduPluginName, description: '批量转存、链接检测与分享', icon: 'drive', path: baidu?.project || '' }]]);
  for (const item of layout.builtins ?? []) tiles.set(item.id, { ...item, icon: 'audio', builtin: item });
  for (const row of rows) {
    const manifest = row.plugin?.manifest;
    const id = row.id ?? row.path;
    tiles.set(id, { id, name: manifest?.name || row.name || id, description: manifest?.description, icon: manifest?.icon || 'app', path: row.path, row });
  }
  const item = tiles.get(id);
  const showInspector = item && (!activeTab || showControls);
  const configured = !!item && !item.row?.error && (!item.row || !!item.row.plugin);
  const req = requirements?.id === id ? requirements.info : null;
  const active = (key: string) => runtime.runs.find(run => run.target === `plugin:${key}` && isRunning(run));
  const current = active(id);
  const startSession = sessions.find(session => session.target === `plugin:${id}` && session.exitCode === null);
  const last = runtime.runs.find(run => run.target === `plugin:${id}`);
  const setup = runtime.runs.find(run => run.target === `plugin-action:prepare:${id}` || run.target === `plugin-action:check:${id}`);
  const logId = id === baiduId ? id : (setup && (!last || setup.started >= last.started) ? setup.id : last?.id);
  const web = id === baiduId || !!item?.builtin || !!item?.row?.plugin?.manifest.web;
  const online = id === baiduId ? !!baidu?.port : web ? !!current?.webReady : current?.state === 'running' || !!startSession;
  const running = id === baiduId ? !!baidu?.port : !!current || !!startSession;
  const stopping = id === baiduId ? baidu?.state === 'stopping' : current?.state === 'stopping';
  const canStop = id !== baiduId || !!baidu?.managed;
  const busy = !!operation[id] || (id === baiduId && !!baidu?.operation);
  const menu = sessions.find(session => session.target === `plugin-action:menu:${id}` && session.exitCode === null);
  const terminalSession = menu || startSession;
  useEffect(() => {
    if (!visible || !id || !configured) return;
    let alive = true;
    void act<Requirements>({ action: 'plugin_requirements', id }).then(info => {
      if (alive) setRequirements({ id, info });
    }).catch(failure => { if (alive) setError(id, message(failure)); });
    return () => { alive = false; };
  }, [act, configured, id, rows, visible]);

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
    await Promise.all(keys.map(async key => {
      let result: string;
      try {
        if (key === baiduId) {
          const check = await invoke<{ needsSetup: boolean }>('inspect_start');
          result = check.needsSetup ? '打开时会补装依赖' : '环境可用';
        } else {
          const check = await runtime.act<{ exitCode: number | null; missing: string[] }>({ action: 'check_plugin', id: key });
          result = check.exitCode || check.missing.length ? check.missing.join('、') || '环境有缺项，请查看运行日志' : '环境可用';
        }
      } catch (failure) { result = message(failure); }
      setScanResults(previous => ({ ...previous, [key]: result }));
    }));
  }

  function open(item: Tile, target: Target) {
    if (pending.current.has(item.id)) return;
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
    void perform(item.id, '正在检查环境并启动', async () => {
      let opened = false;
      try {
        if (item.id === baiduId) {
          const check = await invoke<{ project: string; needsSetup: boolean; existing: boolean }>('inspect_start');
          if (!check.existing) await invoke('start_plugin', { approved: true, install: check.needsSetup, project: check.project });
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
            showPanel('terminal');
            return;
          }
          const start = (allowDownload: boolean) => runtime.act<{ id?: string; needsModel?: boolean; sessionId?: string }>({
            action: 'ensure_plugin', id: item.id, options: { mode, model, allowDownload },
          });
          let result = await start(false);
          if (result.needsModel) {
            if (!window.confirm(`${item.name} 缺少模型，需要下载安装。继续打开？`)) return;
            result = await start(true);
          }
          if (result.sessionId) showPanel('terminal');
          if (target === 'browser') {
            if (!result.id) throw new Error('插件尚未就绪');
            if (browser) browser.location.replace(await runtime.act<string>({ action: 'plugin_web_address', id: result.id }));
            else await runtime.act({ action: 'open_web', id: result.id });
            opened = true;
          }
        }
        await refresh();
        if (target === 'embedded' && web) onOpen(item);
      } finally { if (!opened) browser?.close(); }
    });
  }

  function stop(force = false) {
    if (force && !window.confirm('强制结束插件及其受管进程？')) return;
    void perform(id, '正在关闭', async () => {
      if (id === baiduId) await invoke(force ? 'force_stop' : 'stop_plugin');
      else if (current) await runtime.act({ action: 'stop', id: current.id, force });
      else if (startSession) await terminal({ action: 'close', id: startSession.id });
    });
  }
  function restart() {
    void perform(id, '正在重启', async () => {
      if (id === baiduId) await invoke('restart_plugin');
      else await runtime.act({ action: 'restart_managed_plugin', id });
    });
  }
  function showPanel(type: 'terminal' | 'logs') { setPanels(previous => ({ ...previous, [id]: type })); }
  async function openMenu() {
    const spec = await runtime.act({ action: 'inspect_plugin_action', id, role: 'menu' });
    await runtime.act({ action: 'start', id: `plugin-action:menu:${id}`, confirmed: spec });
    await refresh();
    showPanel('terminal');
  }
  const ordered = [...layout.order, ...Array.from(tiles.keys()).filter(key => !layout.order.includes(key))];
  const filtered = ordered.flatMap(key => {
    const tile = tiles.get(key);
    return tile && `${tile.name} ${tile.description || ''} ${key}`.toLowerCase().includes(query.trim().toLowerCase()) ? [tile] : [];
  });

  return <section className="plugin-desktop">
    {!activeTab ? <div className="section-header">
      <h1>插件</h1>
      <input className="plugin-search" aria-label="搜索插件" placeholder="搜索插件" value={query} onChange={event => setQuery(event.target.value)} />
      <button className="button" disabled={!!operation.scan} onClick={() => void perform('scan', '正在检查插件环境', scan)}>
        <ScanLine size={16} />{operation.scan || '扫描插件'}
      </button>
    </div> : null}
    {errors.scan ? <p role="alert" className="feedback">{errors.scan}</p> : null}
    <div className={`plugin-workspace ${showInspector ? 'with-inspector' : ''}`}>
      <div className="plugin-main">
        <div className="plugin-tiles plugin-card-grid" hidden={!!activeTab}>
          {filtered.map(tile => {
            const Icon = iconFor(tile.icon);
            const sortable = layout.order.includes(tile.id) && !query.trim();
            return <button type="button" key={tile.id} className="plugin-card-button" aria-label={tile.name}
              aria-pressed={selected === tile.id} draggable={sortable} onDragStart={() => { dragged.current = tile.id; }}
              onDragEnd={() => { dragged.current = ''; }}
              onDragOver={event => { if (sortable && dragged.current) event.preventDefault(); }}
              onDrop={event => {
                event.preventDefault();
                const from = dragged.current;
                if (!from || from === tile.id) return;
                void perform('scan', '正在保存排序', async () => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const after = event.clientX > rect.left + rect.width / 2;
                  const before = after ? layout.order[layout.order.indexOf(tile.id) + 1] ?? null : tile.id;
                  if (from === before) return;
                  await act({ action: 'move_plugin', id: from, before }); await load();
                });
              }}
              onClick={() => { setSelected(tile.id); setProject(null); }}>
              <span className="plugin-tile-icon"><Icon size={25} strokeWidth={1.65} aria-hidden="true" /></span>
              <span className="plugin-card-copy"><strong>{tile.name}</strong>{tile.description ? <small>{tile.description}</small> : null}</span>
            </button>;
          })}
          {!filtered.length ? <p>没有匹配的插件。</p> : null}
        </div>
        {tabs.map(tab => <PluginPage key={tab.id} tab={tab} active={visible && activeTab === tab.id}
          desktop={desktop} act={runtime.act} port={tab.id === baiduId ? baidu?.port : undefined}
          instance={tab.id === baiduId ? baidu?.instanceId : runtime.runs.find(run => run.target === `plugin:${tab.id}` && run.webReady)?.id}
          renderNative={renderNative} releaseNative={releaseNative} />)}
      </div>
      {showInspector ? <section className="plugin-inspector glass catalog-panel" aria-label={`${item.name}详情`}>
        <div className="section-header"><h2>{item.name}</h2>{!activeTab ? <button className="icon-button" aria-label="关闭插件详情"
          onClick={() => { setSelected(''); setProject(null); }}><X size={18} /></button> : null}</div>
        <div className="plugin-service" role="status"><span className={`state ${online ? 'online' : 'offline'}`}><i />{online ? '在线' : '离线'}</span>
          <span>{operation[id] || (stopping ? baidu?.task === 'paused' && id === baiduId ? '请恢复当前任务，完成后退出' : '正在等待服务退出'
            : current && !online ? '正在启动' : scanResults[id] || item.row?.error)}</span></div>
        {errors[id] ? <p role="alert" className="feedback">{errors[id]}</p> : null}
        {item.builtin?.models.length && !running ? <div className="actions">
          <label>模式 <select value={mode} disabled={busy} onChange={event => setMode(event.target.value)}><option value="official">官方 WebUI</option><option value="tutorial">教学模式</option></select></label>
          <label>模型 <select value={model} disabled={busy} onChange={event => setModel(event.target.value)}>{item.builtin.models.map(value => <option key={value}>{value}</option>)}</select></label>
        </div> : null}
        <div className="actions">
          <button className="button primary" disabled={busy || stopping || !configured || (req?.hasStart === false && id !== baiduId)} onClick={() => open(item, 'embedded')}>打开</button>
          <button className="button" disabled={busy || stopping || !web || !configured} onClick={() => open(item, 'browser')}>浏览器打开</button>
        </div>
        <div className="actions">
          <div className="plugin-switch" role="group" aria-label="服务开关">
            <button className="button" aria-pressed={running && !stopping} disabled={busy || running || !configured} onClick={() => open(item, 'service')}>运行</button>
            <button className="button" aria-pressed={!running} disabled={busy || stopping || !running || !canStop} onClick={() => stop()}>关闭</button>
          </div>
          <button className="button" disabled={busy || stopping || !online || !canStop || !!startSession} onClick={restart}>重启</button>
          {(id === baiduId ? baidu?.forceAvailable : current?.canForce) ? <button className="button danger" disabled={busy} onClick={() => stop(true)}>强制结束</button> : null}
        </div>
        {!canStop && running ? <p>此实例由外部入口启动，请从原入口关闭。</p> : null}
        <div className="actions plugin-inspector-footer">
          {req?.actions.includes('menu') ? <button className="button" disabled={busy} onClick={() => void perform(id, '正在打开综合脚本', openMenu)}>综合脚本</button> : null}
          {logId ? <button className="button" onClick={() => showPanel('logs')}>运行日志</button> : null}
          {(scanResults[id] || !configured || !web) && item.path ? <button className="button" disabled={busy}
            onClick={() => void perform(id, '正在读取脚本配置', async () => setProject(await act<Project>({ action: 'read_plugin_config', path: item.path })))}>脚本配置</button> : null}
        </div>
        {project?.path === item.path ? <PluginConfig key={item.path} project={project} busy={busy} save={manifest => perform(id, '正在保存配置', async () => {
          const saved = await act<{ id: string }>({ action: 'save_plugin_config', path: project.path, expected: project.source, manifest });
          await load(); setSelected(saved.id); setProject(null);
        })} /> : null}
        {panels[id] === 'terminal' && terminalSession ? <>
          <button className="button" onClick={() => void perform(id, '正在结束会话', async () => { await terminal({ action: 'close', id: terminalSession.id }); })}>结束会话</button>
          <Suspense fallback={<p>正在加载终端…</p>}><PluginTerminal key={terminalSession.id} call={terminal} id={terminalSession.id} /></Suspense>
        </> : panels[id] === 'logs' && logId ? <PluginOutput key={logId} invoke={invoke} act={runtime.act} id={logId} /> : null}
      </section> : null}
    </div>
  </section>;
}
