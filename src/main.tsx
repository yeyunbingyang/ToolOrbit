import { invoke as invokeDesktop, isTauri } from '@tauri-apps/api/core';
import { ArrowRight, Check, ChevronRight, FolderOpen, Layers3, LayoutDashboard, Palette, Play, Plug, Square, Terminal, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Background, defaultTheme, themes, themeStyle, useQuiet } from './backgrounds';
import './style.css';
import { CatalogOverview, CatalogPage, CatalogSettings, useCatalog } from './catalog';
import { activeForEntry, baiduPluginName, isRunning, LaunchDialog, LogsPage, ProcessPage, ProfilePage, useRuntime } from './running';
import { BackupSettings, SkillsPage } from './assets';
import { PluginDesktop, type PluginTab } from './plugin-desktop';

const desktop = isTauri();
const web = !desktop && window.location.origin === 'http://127.0.0.1:1421';
const connected = desktop || web;

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (desktop) return invokeDesktop<T>(command, args);
  const action = args?.action as { action?: string } | undefined;
  const route = command === 'catalog' && action?.action === 'import' ? '/api/catalog/import'
    : command === 'assets' && action?.action === 'save_plugin_config' ? '/api/plugin/config' : '/api/command';
  const response = await fetch(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, args }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

type Page = 'overview' | 'software' | 'folders' | 'projects' | 'processes' | 'developer' | 'logs' | 'skills' | 'plugins' | 'appearance';
type PluginState = 'offline' | 'missing' | 'blocked' | 'online' | 'external' | 'stopping' | 'unreachable';
type Status = {
  project: string;
  state: PluginState;
  port: number | null;
  instanceId: string | null;
  task: string | null;
  managed: boolean;
  operation: string | null;
  forceAvailable: boolean;
};
const labels: Record<PluginState, string> = {
  offline: '未运行', missing: '源码缺失', blocked: '其他目录运行中', online: '运行中',
  external: '外部运行', stopping: '等待退出', unreachable: '暂不可访问',
};
const pages = [
  { id: 'overview', label: '概览', icon: LayoutDashboard },
  { id: 'software', label: '软件', icon: Layers3 },
  { id: 'projects', label: '项目', icon: FolderOpen },
  { id: 'folders', label: '文件夹', icon: FolderOpen },
  { id: 'processes', label: '进程管理', icon: Play },
  { id: 'skills', label: '技能', icon: Layers3 },
  { id: 'plugins', label: '插件', icon: Plug },
  { id: 'developer', label: '开发者', icon: Terminal },
  { id: 'logs', label: '日志', icon: Terminal },
  { id: 'appearance', label: '设置', icon: Palette },
] as const;

const displayError = (error: unknown) => error instanceof Error ? error.message : String(error);

function PluginMark() {
  return <span className="plugin-mark" aria-hidden="true"><Layers3 size={21} strokeWidth={1.7} /></span>;
}

function StateLabel({ status }: { status: Status | null }) {
  const state = status?.state;
  const starting = status?.operation === 'starting' && !status.port;
  return <span className={`state ${starting ? 'stopping' : state ?? 'offline'}`}><i />{starting ? '启动中' : state ? labels[state] : '等待连接'}</span>;
}

type Bounds = { x: number; y: number; width: number; height: number };
let viewQueue: Promise<void> = Promise.resolve();

function updatePluginView(instanceId: string | null, bounds: Bounds | null, managed?: boolean, close?: boolean) {
  const next = viewQueue.then(() => invoke<void>('set_plugin_view', { instanceId, bounds, managed, close }));
  // 等上一次布局操作完成，再隐藏或重新挂载 WebView。
  viewQueue = next.catch(() => {});
  return next;
}

function InlinePlugin({ instanceId, managed, onError }: { instanceId: string; managed: boolean; onError: (error: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = host.current!;
    let alive = true;
    let frame = 0;
    let latest = '';
    function sync() {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!alive) return;
        const rect = node.getBoundingClientRect();
        const scale = window.devicePixelRatio;
        const contentTop = node.closest('.content')?.getBoundingClientRect().top ?? 0;
        const x = Math.max(0, Math.round(rect.left * scale));
        const y = Math.max(0, Math.round(Math.max(rect.top, contentTop) * scale));
        const width = Math.max(0, Math.round(Math.min(rect.right, window.innerWidth) * scale) - x);
        const height = Math.max(0, Math.round(Math.min(rect.bottom, window.innerHeight) * scale) - y);
        const bounds = { x, y, width, height };
        const next = JSON.stringify(bounds);
        if (next === latest) return;
        latest = next;
        void updatePluginView(width && height ? instanceId : null, width && height ? bounds : null, managed)
          .catch(failure => { if (alive) onError(displayError(failure)); });
      });
    }
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, true);
    sync();
    return () => {
      alive = false;
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
      void updatePluginView(null, null).catch(() => {});
    };
  }, [instanceId, managed, onError]);
  return <div className="plugin-webview" ref={host} aria-label="内嵌插件界面" />;
}

const releaseNative = (id: string) => { void updatePluginView(id, null, undefined, true).catch(console.error); };

function App() {
  const [page, setPage] = useState<Page>('overview');
  const [pluginTabs, setPluginTabs] = useState<PluginTab[]>([]);
  const [activePlugin, setActivePlugin] = useState('');
  const [showPluginControls, setShowPluginControls] = useState(false);
  const currentTab = pluginTabs.find(tab => tab.id === activePlugin);
  const pluginVisible = Boolean(currentTab) || page === 'plugins';
  const viewPage = currentTab ? 'plugin-tab' : page;
  function navigate(next: Page) {
    setActivePlugin('');
    setPage(next);
  }
  const [theme, setTheme] = useState(defaultTheme.id);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const [webStopped, setWebStopped] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const catalogSearch = useRef<HTMLInputElement>(null);
  const catalog = useCatalog(invoke, connected && !webStopped, page);
  const runtime = useRuntime(invoke, connected && !webStopped, pluginVisible ? 'plugins' : page);
  const [logId, setLogId] = useState('');
  const quiet = useQuiet();
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        navigate('overview');
        window.requestAnimationFrame(() => catalogSearch.current?.focus());
      }
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const refresh = useCallback(async () => {
    if (!connected) return;
    try {
      const result = await invoke<Status>('plugin_status');
      setStatus(result);
      setStatusError('');
    } catch (failure) { setStatusError(displayError(failure)); }
  }, []);

  useEffect(() => {
    if (!connected || webStopped) return;
    let alive = true;
    invoke<string>('background').then(value => { if (alive) setTheme(value); }).catch(failure => {
      if (alive) setError(displayError(failure));
    });
    let timer = 0;
    const poll = async () => {
      if (!document.hidden) await refresh();
      if (alive) timer = window.setTimeout(poll, 1800);
    };
    void poll();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [refresh, webStopped]);

  async function perform(label: string, callback: () => Promise<void>) {
    if (!connected || busy) return;
    setError('');
    setBusy(label);
    try { await callback(); } catch (failure) { setError(displayError(failure)); }
    finally { setBusy(null); }
  }

  async function chooseTheme(id: string) {
    if (savingTheme || theme === id) return;
    setError('');
    if (!connected) { setTheme(id); return; }
    setSavingTheme(true);
    try { await invoke('set_background', { theme: id }); setTheme(id); }
    catch (failure) { setError(displayError(failure)); }
    finally { setSavingTheme(false); }
  }

  async function stopWeb() {
    setError('');
    setBusy('正在关闭网页服务');
    try {
      await invoke('stop_web');
      setWebStopped(true);
    } catch (failure) { setError(displayError(failure)); }
    finally { setBusy(null); }
  }

  const activePluginRun = currentTab && runtime.runs.find(run => run.target === `plugin:${currentTab.id}` && isRunning(run));

  async function stopActivePlugin() {
    if (!activePluginRun) return;
    setError('');
    setBusy('正在退出插件服务');
    try { await runtime.act({ action: 'stop', id: activePluginRun.id, force: false }); }
    catch (failure) { setError(displayError(failure)); }
    finally { setBusy(null); }
  }

  if (webStopped) return <main className="content"><h1>百工台网页服务已关闭</h1><p>再次使用时，请运行 start-web.bat。</p></main>;

  return <div className={currentTab ? 'app plugin-tab-active' : 'app'}>
    <Background id={theme} animated={!quiet && !pluginVisible} />
    <nav className="plugin-tabs" aria-label="插件标签">
      <button type="button" className="button" aria-pressed={page === 'plugins' && !activePlugin}
        onClick={() => { setPage('plugins'); setActivePlugin(''); }}>插件桌面</button>
      {pluginTabs.map(tab => <div key={tab.id} className="plugin-tab">
        <button type="button" className="button" aria-pressed={activePlugin === tab.id}
          onClick={() => { setShowPluginControls(false); setActivePlugin(tab.id); setError(''); }}>{tab.name}</button>
        <button type="button" className="icon-button" aria-label={`关闭 ${tab.name} 标签`} onClick={() => {
          setPluginTabs(current => current.filter(item => item.id !== tab.id));
          if (activePlugin === tab.id) setActivePlugin('');
        }}><X size={14} /></button>
      </div>)}
    </nav>
    <aside className="sidebar">
      <div className="brand">
        <img className="brand-mark" src="/assets/baigong-logo.png" width={36} height={36} alt="" />
        <strong>百工台</strong><span className="brand-en">Baigong</span>
      </div>
      <nav aria-label="主导航">
        {pages.map(item => <button key={item.id} className={viewPage === item.id ? 'nav-link current' : 'nav-link'}
          aria-current={viewPage === item.id ? 'page' : undefined} onClick={() => { navigate(item.id); setError(''); setCatalogQuery(''); }}>
          <item.icon size={17} strokeWidth={1.7} />{item.label}
        </button>)}
      </nav>
      {web ? <button className="nav-link" disabled={Boolean(busy) || savingTheme} onClick={() => void stopWeb()}>
        <Square size={17} />{busy === '正在关闭网页服务' ? '正在退出服务…' : '退出服务'}
      </button> : null}
      <div className="sidebar-footer"><span />本机工作区</div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <span>工作区</span><ChevronRight size={14} /><strong>{currentTab?.name || pages.find(item => item.id === page)?.label}</strong>
        {currentTab ? <button type="button" className="button plugin-controls-toggle" aria-pressed={showPluginControls}
          onClick={() => setShowPluginControls(current => !current)}>插件控制</button> : null}
        {activePluginRun ? <button type="button" className="button" disabled={Boolean(busy) || activePluginRun.state === 'stopping'}
          onClick={() => void stopActivePlugin()}>{busy === '正在退出插件服务' || activePluginRun.state === 'stopping' ? '正在退出服务…' : '退出服务'}</button> : null}
      </header>
      <main className={`content ${pluginVisible ? 'plugins' : viewPage}`} id="main-content">
        {error || statusError ? <div className="feedback" role="alert">{error || statusError}<button className="icon-button"
          onClick={() => { setError(''); setStatusError(''); }} aria-label="关闭提示"><X size={16} /></button></div> : null}
        {viewPage === 'overview' ? <>
          <section className="overview-title">
            <h1>工作区概览</h1>
            <p>查找收藏的软件、文件夹和本机插件。</p>
          </section>
          <CatalogOverview catalog={catalog} openPage={navigate} setQuery={setCatalogQuery} focusRef={catalogSearch} />
          {runtime.runs.some(isRunning) ? <section className="glass catalog-panel catalog-tools">
            <div className="section-header"><h2>正在运行</h2><button className="button" onClick={() => navigate('processes')}>运行管理</button></div>
            <p>{runtime.runs.filter(isRunning).map(run => run.label).join('、')}</p>
          </section> : null}
          <section className="glass overview-card">
            <div className="section-header"><h2>百工台插件</h2><button className="text-button" onClick={() => navigate('plugins')}>管理插件 <ArrowRight size={15} /></button></div>
            <button className="plugin-row" onClick={() => navigate('plugins')}>
              <PluginMark /><span><strong>{baiduPluginName}</strong><small>批量转存与分享</small></span><StateLabel status={status} /><ChevronRight size={16} />
            </button>
          </section>
        </> : null}

        {viewPage === 'software' || viewPage === 'folders' ? <>
          <CatalogPage key={viewPage} catalog={catalog} folder={viewPage === 'folders'} query={catalogQuery} setQuery={setCatalogQuery}
            scanExecutables={path => runtime.act({ action: 'scan', path, exe_only: true })}
            launch={entry => {
              const profiles = runtime.profiles.filter(item => item.profile.resourceId === entry.id);
              if (profiles.length > 1) navigate('developer');
              else void perform('启动软件', () => runtime.launch(profiles[0]?.id ?? entry.id));
            }}
            running={entry => Boolean(activeForEntry(runtime, entry))}
            stop={entry => {
              const running = activeForEntry(runtime, entry);
              if (running) void perform('停止软件', async () => {
                await runtime.act({ action: 'stop', id: running.id, force: false });
                await runtime.refresh();
              });
            }} />
        </> : null}
        {viewPage === 'projects' || viewPage === 'developer' ? <ProfilePage key={viewPage} catalog={catalog} runtime={runtime} projects={viewPage === 'projects'} /> : null}
        {viewPage === 'processes' ? <ProcessPage runtime={runtime} showLogs={id => { setLogId(id); navigate('logs'); }} /> : null}
        {viewPage === 'logs' ? <LogsPage runtime={runtime} invoke={invoke} id={logId} select={setLogId} /> : null}
        {viewPage === 'skills' ? <SkillsPage invoke={invoke} /> : null}

        <div className={currentTab ? 'plugin-tab-content' : undefined} hidden={!pluginVisible}>
          {(pluginVisible || pluginTabs.length > 0) ? <PluginDesktop invoke={invoke} runtime={runtime}
            baidu={status} refreshBaidu={refresh} tabs={pluginTabs} activeTab={activePlugin}
            visible={pluginVisible} desktop={desktop} showControls={showPluginControls}
            onOpen={tab => {
              setPluginTabs(current => current.some(item => item.id === tab.id) ? current : [...current, tab]);
              if (activePlugin !== tab.id) setShowPluginControls(false);
              setActivePlugin(tab.id); setError('');
            }}
            renderNative={(id, managed) => <InlinePlugin instanceId={id} managed={managed} onError={setError} />}
            releaseNative={releaseNative} /> : null}
        </div>

        {viewPage === 'appearance' ? <>
          <h1>设置</h1>
          <CatalogSettings catalog={catalog} />
          <BackupSettings invoke={invoke} catalog={catalog} />
          <div className="glass appearance-panel">
            <div className="section-header"><div><h2>外观</h2><p>选择百工台背景。</p></div></div>
            <div className="theme-grid" aria-label="百工台背景">
              {themes.map(item => <button key={item.id} className="theme-card" aria-pressed={theme === item.id}
                title={item.original} disabled={savingTheme} onClick={() => void chooseTheme(item.id)}>
                <span className="theme-thumb" style={themeStyle(item)} aria-hidden="true"><Check size={16} /></span>
                <span>{item.name}</span>
              </button>)}
            </div>
          </div>
        </> : null}
      </main>
    </div>
    {runtime.launchRequest ? <LaunchDialog request={runtime.launchRequest} /> : null}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);


