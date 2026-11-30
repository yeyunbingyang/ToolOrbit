import { invoke as invokeDesktop, isTauri } from '@tauri-apps/api/core';
import { Activity, ArrowRight, Bookmark, Check, ChevronRight, FileText, FolderOpen, Gauge, Layers3, LayoutDashboard, Palette, Play, Plug, Sparkles, Square, Terminal, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Background, defaultTheme, themes, themeStyle, useQuiet } from './backgrounds';
import './style.css';
import { CatalogOverview, CatalogPage, CatalogSettings, useCatalog, type Entry } from './catalog';
import { activeForEntry, baiduPluginName, isRunning, LaunchDialog, LogsPage, ProcessPage, ProfilePage, useRuntime } from './running';
import { BackupSettings, SkillsPage } from './assets';
import { PluginDesktop, type PluginTab } from './plugin-desktop';
import { BookmarksPage } from './bookmarks';
import { EnvironmentPage } from './environment';
import { PrivacySettings } from './privacy-settings';
import { privacyToken, setPrivacyToken } from './privacy-session';
import { WorkspaceHeading } from './workspace-heading';

const desktop = isTauri();
const webDev = import.meta.env.DEV && import.meta.env.MODE === 'webui' &&
  window.location.protocol === 'http:' && window.location.hostname === '127.0.0.1';
const web = !desktop && (webDev || window.location.origin === 'http://127.0.0.1:1421');
const connected = desktop || web;

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const baiduActions: Record<string, string> = {
    plugin_status: 'status', git_status: 'git', inspect_start: 'inspect', start_plugin: 'start',
    open_plugin_browser: 'open_browser', plugin_logs: 'logs', stop_plugin: 'stop',
    restart_plugin: 'restart', force_stop: 'force_stop', open_plugin_location: 'open_location',
  };
  if (baiduActions[command]) {
    args = { action: { action: baiduActions[command], ...args } };
    command = 'baidu';
  }
  if (['runtime', 'assets', 'baidu', 'set_plugin_view', 'system_metrics'].includes(command)) {
    args = { ...args, privacyToken: privacyToken() };
  }
  if (desktop) return invokeDesktop<T>(command, args);
  const action = args?.action as { action?: string } | undefined;
  const route = command === 'bookmarks' ? '/api/bookmarks'
    : command === 'catalog' && action?.action === 'import' ? '/api/catalog/import'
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

type Page = 'overview' | 'software' | 'folders' | 'bookmarks' | 'projects' | 'processes' | 'environment' | 'developer' | 'logs' | 'skills' | 'plugins' | 'appearance';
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
  { id: 'folders', label: '文件夹', icon: FolderOpen },
  { id: 'bookmarks', label: '浏览器书签', icon: Bookmark },
  { id: 'plugins', label: '插件', icon: Plug },
  { id: 'skills', label: '技能', icon: Sparkles },
  { id: 'processes', label: '进程管理', icon: Activity },
  { id: 'environment', label: '环境监测', icon: Gauge },
  { id: 'logs', label: '日志', icon: FileText },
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
  useEffect(() => {
    let active = true;
    let revision: number | null = null;
    const check = async () => {
      const token = privacyToken();
      if (!connected || document.hidden) return;
      try {
        const status = await invoke<{ unlocked: boolean; revision: number }>('privacy', { action: { action: 'status', token } });
        if (!active) return;
        if (revision !== null && revision !== status.revision) {
          window.dispatchEvent(new Event('privacy-protection-change'));
          setPrivacyToken(privacyToken());
        }
        revision = status.revision;
        if (token && !status.unlocked && privacyToken() === token) setPrivacyToken(null);
      } catch {
        if (active && token && privacyToken() === token) setPrivacyToken(null);
      }
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    void check();
    const timer = window.setInterval(() => void check(), 1000);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, []);
  const [pluginTabs, setPluginTabs] = useState<PluginTab[]>([]);
  const [activePlugin, setActivePlugin] = useState('');
  const [showPluginControls, setShowPluginControls] = useState(false);
  const [privacyRevision, setPrivacyRevision] = useState(0);
  const [pluginSpace, setPluginSpace] = useState<'public' | 'private'>('public');
  useEffect(() => {
    let hadToken = Boolean(privacyToken());
    const changed = () => {
      const hasToken = Boolean(privacyToken());
      setPrivacyRevision(value => value + 1);
      if (hadToken && !hasToken) {
        setPluginTabs([]);
        setActivePlugin('');
        setShowPluginControls(false);
        if (desktop) void updatePluginView(null, null).catch(() => {});
      }
      hadToken = hasToken;
    };
    window.addEventListener('privacy-session-change', changed);
    const protectionChanged = () => {
      setPluginTabs([]);
      setActivePlugin('');
      setShowPluginControls(false);
      if (desktop) void updatePluginView(null, null).catch(() => {});
    };
    window.addEventListener('privacy-protection-change', protectionChanged);
    return () => { window.removeEventListener('privacy-session-change', changed); window.removeEventListener('privacy-protection-change', protectionChanged); };
  }, []);
  const currentTab = pluginTabs.find(tab => tab.id === activePlugin);
  const pluginVisible = Boolean(currentTab) || page === 'plugins';
  const viewPage = currentTab ? 'plugin-tab' : page;
  function navigate(next: Page) {
    setActivePlugin('');
    setPage(next);
  }
  const [theme, setTheme] = useState(defaultTheme.id);
  const [status, setStatus] = useState<Status | null>(null);
  const [showBaiduOverview, setShowBaiduOverview] = useState(false);
  useEffect(() => {
    let active = true;
    void invoke<{ order: string[] }>('assets', { action: { action: 'plugin_layout' } }).then(value => {
      if (active) setShowBaiduOverview(value.order.includes('baidu-pan-transfers') && !privacyToken());
    }).catch(() => { if (active) setShowBaiduOverview(false); });
    return () => { active = false; };
  }, [privacyRevision]);
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const [webStopped, setWebStopped] = useState(false);
  const [coreReady, setCoreReady] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [skillCount, setSkillCount] = useState<number | null>(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [profileResource, setProfileResource] = useState('');
  const catalogSearch = useRef<HTMLInputElement>(null);
  const catalog = useCatalog(invoke, connected && !webStopped, page);
  const runtime = useRuntime(invoke, connected && !webStopped, pluginVisible ? 'plugins' : page);
  useEffect(() => {
    if (!connected || webStopped || page !== 'overview') return;
    let active = true;
    void invoke<{ rows: { client: string | null }[] }>('assets', { action: { action: 'skill_library', request: { action: 'list' } } })
      .then(value => { if (active) setSkillCount(value.rows.filter(row => !row.client).length); })
      .catch(() => { if (active) setSkillCount(null); });
    return () => { active = false; };
  }, [page, webStopped]);
  function openEntry(entry: Entry) {
    if (!entry.available) { setCatalogQuery(entry.name); navigate(entry.kind === 'folder' ? 'folders' : 'software'); return; }
    if (entry.kind === 'folder') {
      void perform('打开目录', async () => { await catalog.act({ action: 'open_folder', id: entry.id }); });
      return;
    }
    const profiles = runtime.profiles.filter(item => item.profile.resourceId === entry.id);
    if (entry.kind === 'project' || profiles.length > 1) {
      setProfileResource(entry.id); navigate(entry.kind === 'project' ? 'projects' : 'developer'); return;
    }
    void perform('启动软件', async () => { await runtime.launch(profiles[0]?.id ?? entry.id); await catalog.refresh(); });
  }
  function stopRun(id: string) {
    void perform('停止软件', async () => {
      await runtime.act({ action: 'stop', id, force: false });
      await runtime.refresh();
    });
  }
  function stopEntry(entry: Entry) {
    if (runtime.profiles.filter(item => item.profile.resourceId === entry.id).length > 1) {
      setProfileResource(entry.id); navigate('developer'); return;
    }
    const running = activeForEntry(runtime, entry);
    if (running) stopRun(running.id);
  }
  const [logId, setLogId] = useState('');
  const quiet = useQuiet();
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (currentTab && window.innerWidth <= 900) navigate('overview');
        window.requestAnimationFrame(() => catalogSearch.current?.focus());
      }
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, [currentTab]);

  const refresh = useCallback(async () => {
    if (!connected) return;
    try {
      const result = await invoke<Status>('plugin_status');
      setStatus(result);
      setCoreReady(true);
      setStatusError('');
    } catch (failure) {
      const message = displayError(failure);
      if (message.includes('隐私空间已锁定')) { setStatus(null); setStatusError(''); }
      else { setCoreReady(false); setStatusError(message); }
    }
  }, []);

  useEffect(() => {
    if (!connected || webStopped) return;
    let alive = true;
    invoke<string>('background').then(value => { if (alive) { setTheme(value); setCoreReady(true); } }).catch(failure => {
      if (alive) { setCoreReady(false); setError(displayError(failure)); }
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

  if (webStopped) return <main className="content"><h1>ToolOrbit 网页服务已关闭</h1><p>再次使用时，请打开 ToolOrbit.bat 并选择对应的 WebUI 启动项。</p></main>;

  return <div className={`app${currentTab ? ' plugin-tab-active' : ''}${pluginTabs.length ? ' has-plugin-tabs' : ''}`}>
    <a className="skip-to-content" href="#main-content" onClick={event => {
      event.preventDefault();
      document.getElementById('main-content')?.focus();
    }}>跳到主要内容</a>
    <Background id={theme} animated={!quiet && !pluginVisible} />
    <nav className="plugin-tabs" aria-label="插件标签" hidden={!pluginTabs.length}>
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
      <div className="brand"><img className="brand-mark" src="/assets/toolorbit-logo.png" alt="ToolOrbit" /></div>
      <nav aria-label="主导航">
        {pages.map(item => <div key={item.id}>
          {item.id === 'overview' || item.id === 'skills' || item.id === 'processes' ? <div className="nav-group-label">{item.id === 'overview' ? '工作区' : item.id === 'skills' ? '智能工具' : '系统'}</div> : null}
          <button className={viewPage === item.id ? 'nav-link current' : 'nav-link'} title={item.label} aria-label={item.label}
            aria-current={viewPage === item.id ? 'page' : undefined} onClick={() => { navigate(item.id); setError(''); setCatalogQuery(''); }}>
            <item.icon size={17} strokeWidth={1.7} /><span>{item.label}</span>
          </button>
        </div>)}
      </nav>
      {web ? <button className="nav-link" aria-label="退出服务" title="退出服务" disabled={Boolean(busy) || savingTheme} onClick={() => void stopWeb()}>
        <Square size={17} /><span>{busy === '正在关闭网页服务' ? '正在退出服务…' : '退出服务'}</span>
      </button> : null}
      <div className="sidebar-footer"><span />本机工作区</div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <span>{['skills'].includes(page) ? '智能工具' : ['processes', 'environment', 'developer', 'logs', 'appearance'].includes(page) ? '系统' : '工作区'}</span><ChevronRight size={14} /><strong>{currentTab?.name || pages.find(item => item.id === page)?.label || (profileResource ? '启动配置' : '命令检查')}</strong>
        {currentTab ? <button type="button" className="button plugin-controls-toggle" aria-pressed={showPluginControls}
          onClick={() => setShowPluginControls(current => !current)}>插件控制</button> : null}
        {activePluginRun ? <button type="button" className="button" disabled={Boolean(busy) || activePluginRun.state === 'stopping'}
          onClick={() => void stopActivePlugin()}>{busy === '正在退出插件服务' || activePluginRun.state === 'stopping' ? '正在退出服务…' : '退出服务'}</button> : null}
        <form className="topbar-search" onSubmit={event => { event.preventDefault(); setCatalogQuery(globalSearch); navigate('software'); }}>
          <input ref={catalogSearch} aria-label="搜索软件" placeholder="搜索已登记软件" value={globalSearch} onChange={event => setGlobalSearch(event.target.value)} /><kbd>Ctrl K</kbd>
        </form>
        <div className="topbar-profile"><span>TO</span><div><strong>本地工作区</strong><small>个人环境</small></div></div>
      </header>
      <main className={`content ${pluginVisible ? 'plugins' : viewPage}`} id="main-content" tabIndex={-1}>
        {error || statusError ? <div className="feedback" role="alert">{error || statusError}<button className="icon-button"
          onClick={() => { setError(''); setStatusError(''); }} aria-label="关闭提示"><X size={16} /></button></div> : null}
        {viewPage === 'overview' ? <>
          <section className="overview-summary" aria-labelledby="overview-heading">
            <header className="overview-title">
              <div><h1 id="overview-heading">欢迎使用 ToolOrbit</h1>
                <p>把你的软件和 AI 资源集中在一个工作空间。</p></div>
              <div className="overview-connection"><span className={coreReady ? 'overview-core online' : 'overview-core'} role="status">
                {coreReady ? '本地核心就绪' : '本地核心未连接'}
              </span><span>数据 · 本地</span></div>
            </header>
            <dl className="overview-stats">
              <div className="overview-stat"><dt><Layers3 size={16} aria-hidden="true" />已登记软件</dt><dd>{catalog.entries.filter(entry => entry.kind !== 'folder').length}</dd></div>
              <div className="overview-stat"><dt><Play size={16} aria-hidden="true" />运行中进程</dt><dd>{runtime.runs.filter(isRunning).length}</dd></div>
              <div className="overview-stat"><dt><Sparkles size={16} aria-hidden="true" />技能库</dt><dd>{skillCount ?? '—'}</dd></div>
              <div className="overview-stat"><dt><Bookmark size={16} aria-hidden="true" />收藏资源</dt><dd>{catalog.entries.filter(entry => entry.favorite).length}</dd></div>
            </dl>
          </section>
          <CatalogOverview catalog={catalog} openPage={navigate} setQuery={setCatalogQuery} search={globalSearch} openEntry={openEntry}
            multipleProfiles={entry => runtime.profiles.filter(item => item.profile.resourceId === entry.id).length > 1}
            running={entry => Boolean(activeForEntry(runtime, entry))} stop={stopEntry}
            runningItems={runtime.runs.filter(isRunning).map(run => ({ id: run.id, label: run.label, stopping: run.state === 'stopping' }))}
            stopRun={stopRun} busy={Boolean(busy)} openProcesses={() => navigate('processes')} />
          {showBaiduOverview ? <section className="glass overview-card">
            <div className="section-header"><h2>插件</h2><button className="text-button" onClick={() => navigate('plugins')}>管理插件 <ArrowRight size={15} /></button></div>
            <button className="plugin-row" onClick={() => navigate('plugins')}>
              <PluginMark /><span><strong>{baiduPluginName}</strong><small>批量转存与分享</small></span><StateLabel status={status} /><ChevronRight size={16} />
            </button>
          </section> : null}
        </> : null}

        {viewPage === 'software' || viewPage === 'folders' ? <>
          <CatalogPage key={viewPage} catalog={catalog} folder={viewPage === 'folders'} query={catalogQuery} setQuery={setCatalogQuery}
            multipleProfiles={entry => runtime.profiles.filter(item => item.profile.resourceId === entry.id).length > 1}
            configure={entry => { setProfileResource(entry.id); navigate(entry.kind === 'project' ? 'projects' : 'developer'); }}
            scanExecutables={path => runtime.act({ action: 'scan', path, exe_only: true })}
            launch={openEntry}
            running={entry => Boolean(activeForEntry(runtime, entry))}
            stop={stopEntry} />
        </> : null}
        {viewPage === 'projects' || viewPage === 'developer' ? <button className="button" onClick={() => { navigate(profileResource ? 'software' : 'environment'); setProfileResource(''); }}>{profileResource ? '返回软件' : '返回环境监测'}</button> : null}
        {viewPage === 'projects' || viewPage === 'developer' ? <ProfilePage key={`${viewPage}-${profileResource}`} catalog={catalog} runtime={runtime} projects={viewPage === 'projects'} resourceId={profileResource || undefined} /> : null}
        {viewPage === 'processes' ? <ProcessPage runtime={runtime} invoke={invoke} showLogs={id => { setLogId(id); navigate('logs'); }} /> : null}
        {viewPage === 'bookmarks' ? <BookmarksPage invoke={invoke} /> : null}
        {viewPage === 'environment' ? <EnvironmentPage invoke={invoke} openDeveloper={() => { setProfileResource(''); navigate('developer'); }} /> : null}
        {viewPage === 'logs' ? <LogsPage runtime={runtime} invoke={invoke} id={logId} select={setLogId} /> : null}
        {viewPage === 'skills' ? <SkillsPage invoke={invoke} /> : null}

        <div className={currentTab ? 'plugin-tab-content' : undefined} hidden={!pluginVisible}>
          {(pluginVisible || pluginTabs.length > 0) ? <PluginDesktop key={privacyRevision} invoke={invoke} runtime={runtime}
            space={pluginSpace} setSpace={setPluginSpace}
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
          <WorkspaceHeading title="设置" description="管理工作区目录、隐私、备份和外观。">
            {desktop ? <a className="button" href="http://127.0.0.1:1421/" target="_blank" rel="noreferrer">打开 WebUI</a> : null}
          </WorkspaceHeading>
          <CatalogSettings catalog={catalog} />
          <PrivacySettings invoke={invoke} />
          <BackupSettings invoke={invoke} catalog={catalog} />
          <div className="glass appearance-panel">
            <div className="section-header"><div><h2>外观</h2><p>选择 ToolOrbit 背景。</p></div></div>
            <div className="theme-grid" aria-label="ToolOrbit 背景">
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
