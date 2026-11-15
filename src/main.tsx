import { invoke, isTauri } from '@tauri-apps/api/core';
import { ArrowLeft, ArrowRight, Check, ChevronRight, ExternalLink, FolderOpen, GitBranch, Layers3, LayoutDashboard, Palette, Play, Plug, RotateCw, Square, Terminal, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Background, defaultTheme, EffectBoundary, themes, themeStyle, useQuiet } from './backgrounds';
import './style.css';

const ReflectiveCard = lazy(() => import('./effects/ReflectiveCard.jsx'));

type Page = 'overview' | 'plugins' | 'appearance';
type PluginView = 'manage' | 'logs' | 'interface';
type WebTarget = 'embedded' | 'browser';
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
type GitInfo = { root: string; branch: string; commit: string; changes: number };
type Preflight = { trusted: boolean; needsSetup: boolean; existing: boolean; command: string; project: string };
type Confirmation = { type: 'start'; preflight: Preflight; target: WebTarget } | { type: 'force' };

const labels: Record<PluginState, string> = {
  offline: '未运行', missing: '源码缺失', blocked: '其他目录运行中', online: '运行中',
  external: '外部运行', stopping: '等待退出', unreachable: '暂不可访问',
};
const pages = [
  { id: 'overview', label: '概览', icon: LayoutDashboard },
  { id: 'plugins', label: '插件', icon: Plug },
  { id: 'appearance', label: '设置', icon: Palette },
] as const;

const displayError = (error: unknown) => error instanceof Error ? error.message : String(error);
const pluginName = '百度网盘工作台';

function PluginMark() {
  return <span className="plugin-mark" aria-hidden="true"><Layers3 size={21} strokeWidth={1.7} /></span>;
}

function StateLabel({ status }: { status: Status | null }) {
  const state = status?.state;
  const starting = status?.operation === 'starting' && !status.port;
  return <span className={`state ${starting ? 'stopping' : state ?? 'offline'}`}><i />{starting ? '启动中' : state ? labels[state] : '等待连接'}</span>;
}

function Panel({ children, quiet }: { children: ReactNode; quiet: boolean }) {
  const fallback = <div className="plugin-panel fallback-panel">{children}</div>;
  return quiet ? fallback : <EffectBoundary fallback={fallback}><Suspense fallback={fallback}>
    <ReflectiveCard className="plugin-panel" style={{ width: "100%", height: "auto" }} radius={22}
      theme="dark" webcam={false} intro={false} enableTilt={false}
      glare={0} shine={0.35} metalness={0.64} roughness={0.6}
      tint="#a9bee1" videoSrc={undefined} onWebcamError={undefined}
    >{children}</ReflectiveCard>
  </Suspense></EffectBoundary>;
}

function InlineConfirmation({ confirmation, busy, onClose, onConfirm }: {
  confirmation: Confirmation; busy: boolean; onClose: () => void; onConfirm: () => void;
}) {
  const setup = confirmation.type === 'start' ? confirmation.preflight : null;
  return <section className="confirm" aria-labelledby="confirm-title">
    <div className="dialog-title">
      <h2 id="confirm-title">{setup ? (setup.needsSetup ? '确认插件启动与依赖安装' : '确认插件启动') : '强制结束服务'}</h2>
      <button className="icon-button" onClick={onClose} aria-label="关闭"><X size={18} /></button>
    </div>
    {setup ? <>
      <p>百工台会以当前 Windows 用户身份运行此目录中的 Python 程序。</p>
      <dl><dt>工作目录</dt><dd>{setup.project}</dd><dt>启动命令</dt><dd>{setup.command}</dd></dl>
      {setup.needsSetup ? <p>将通过 pip 把项目依赖安装到专属环境 <code>venv-workbench</code>。</p> : null}
      {confirmation.type === 'start' && confirmation.target === 'browser' ? <p>服务就绪后，会在 Windows 默认浏览器中打开 WebUI。</p> : null}
    </> : <p>服务未能正常退出。强制结束可能丢失尚未写入的进度。</p>}
    <div className="actions">
      <button className="button" onClick={onClose} autoFocus>取消</button>
      <button className={`button ${setup ? 'primary' : 'danger'}`} disabled={busy} onClick={onConfirm}>
        {setup ? (setup.needsSetup ? '同意安装并启动' : '信任并启动') : '确定强制结束'}
      </button>
    </div>
  </section>;
}

type Bounds = { x: number; y: number; width: number; height: number };
let viewQueue: Promise<void> = Promise.resolve();

function updatePluginView(instanceId: string | null, bounds: Bounds | null) {
  const next = viewQueue.then(() => invoke<void>('set_plugin_view', { instanceId, bounds }));
  // 等上一次布局操作完成，再隐藏或重新挂载 WebView。
  viewQueue = next.catch(() => {});
  return next;
}

function InlinePlugin({ instanceId, onError }: { instanceId: string; onError: (error: string) => void }) {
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
        const x = Math.max(0, Math.round(rect.left * scale));
        const y = Math.max(0, Math.round(rect.top * scale));
        const width = Math.max(0, Math.round(Math.min(rect.right, window.innerWidth) * scale) - x);
        const height = Math.max(0, Math.round(Math.min(rect.bottom, window.innerHeight) * scale) - y);
        const bounds = { x, y, width, height };
        const next = JSON.stringify(bounds);
        if (next === latest) return;
        latest = next;
        void updatePluginView(width && height ? instanceId : null, width && height ? bounds : null)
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
  }, [instanceId, onError]);
  return <div className="plugin-webview" ref={host} aria-label="内嵌插件界面" />;
}

function LogOutput({ title, value }: { title: string; value: string }) {
  const output = useRef<HTMLPreElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const node = output.current;
    if (node && following.current) node.scrollTop = node.scrollHeight;
  }, [value]);
  return <section className="log-output">
    <h3>{title}</h3>
    <pre ref={output} tabIndex={0} aria-label={title} onScroll={event => {
      const node = event.currentTarget;
      following.current = node.scrollHeight - node.scrollTop - node.clientHeight < 20;
    }}>{value || '暂无日志'}</pre>
  </section>;
}

function PluginLogs({ desktop }: { desktop: boolean }) {
  const [logs, setLogs] = useState({ install: '', service: '' });
  const [error, setError] = useState('');
  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    let timer = 0;
    async function read() {
      try {
        const next = await invoke<typeof logs>('plugin_logs');
        if (alive) {
          setLogs(current => current.install === next.install && current.service === next.service ? current : next);
          setError('');
        }
      } catch (failure) {
        if (alive) setError(displayError(failure));
      } finally {
        if (alive) timer = window.setTimeout(read, 900);
      }
    }
    void read();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [desktop]);
  return <div className="logs-panel glass">
    {error ? <p role="alert">{error}</p> : null}
    <LogOutput title="依赖安装" value={logs.install} />
    <LogOutput title="服务运行" value={logs.service} />
  </div>;
}

function App() {
  const [page, setPage] = useState<Page>('overview');
  const [pluginView, setPluginView] = useState<PluginView>('manage');
  const [theme, setTheme] = useState(defaultTheme.id);
  const [status, setStatus] = useState<Status | null>(null);
  const [git, setGit] = useState<GitInfo | null>(null);
  const [gitError, setGitError] = useState('');
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const quiet = useQuiet();
  const desktop = isTauri();

  const refresh = useCallback(async () => {
    if (!desktop) return;
    try {
      const result = await invoke<Status>('plugin_status');
      setStatus(result);
      setStatusError('');
    } catch (failure) { setStatusError(displayError(failure)); }
  }, [desktop]);

  const refreshGit = useCallback(async () => {
    if (!desktop) return;
    try {
      setGit(await invoke<GitInfo>('git_status'));
      setGitError('');
    } catch (failure) {
      setGit(null);
      setGitError(displayError(failure));
    }
  }, [desktop]);

  useEffect(() => {
    if (!desktop) return;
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
  }, [desktop, refresh]);

  useEffect(() => {
    if (page !== 'plugins') return;
    void refreshGit();
    window.addEventListener('focus', refreshGit);
    return () => { window.removeEventListener('focus', refreshGit); };
  }, [page, refreshGit, status?.project]);

  async function perform(label: string, callback: () => Promise<void>) {
    if (!desktop || busy) return;
    setError('');
    setBusy(label);
    try { await callback(); } catch (failure) { setError(displayError(failure)); }
    finally { setBusy(null); void refresh(); }
  }

  async function openWebUI(target: WebTarget) {
    if (target === 'embedded') {
      setPluginView('interface');
      return;
    }
    await invoke('open_plugin_browser');
    setPluginView(current => current === 'logs' ? 'manage' : current);
  }

  function launchWebUI(target: WebTarget) {
    if (online) {
      if (target === 'embedded') setPluginView('interface');
      else void perform('在浏览器打开 WebUI', () => openWebUI(target));
      return;
    }
    void perform('检查启动环境', async () => {
      const preflight = await invoke<Preflight>('inspect_start');
      if (preflight.existing) {
        await refresh();
        await openWebUI(target);
        return;
      }
      if (!preflight.trusted || preflight.needsSetup) {
        setConfirmation({ type: 'start', preflight, target });
        return;
      }
      await startFromPreflight(preflight, false, target);
    });
  }

  function confirm() {
    const pending = confirmation;
    setConfirmation(null);
    if (pending?.type === 'start') {
      void perform(pending.preflight.needsSetup ? '安装依赖并启动' : '启动插件', () =>
        startFromPreflight(pending.preflight, true, pending.target));
    } else if (pending?.type === 'force') {
      void perform('强制结束', () => invoke('force_stop'));
    }
  }

  async function startFromPreflight(preflight: Preflight, approved: boolean, target: WebTarget) {
    setPluginView('logs');
    await invoke('start_plugin', { approved, install: approved && preflight.needsSetup, project: preflight.project });
    await refresh();
    if (target === 'browser') await openWebUI(target);
    else setPluginView(current => current === 'logs' ? 'interface' : current);
  }

  function restart() {
    void perform('重启插件', async () => {
      setPluginView('logs');
      await invoke('restart_plugin');
      await refresh();
      setPluginView(current => current === 'logs' ? 'interface' : current);
    });
  }

  async function chooseTheme(id: string) {
    if (savingTheme || theme === id) return;
    setError('');
    if (!desktop) { setTheme(id); return; }
    setSavingTheme(true);
    try { await invoke('set_background', { theme: id }); setTheme(id); }
    catch (failure) { setError(displayError(failure)); }
    finally { setSavingTheme(false); }
  }

  function location(target: string) {
    if (desktop) void invoke('open_plugin_location', { target }).catch(failure => setError(displayError(failure)));
  }

  const online = Boolean(status?.port);
  const locked = Boolean(busy || status?.operation);
  const canStart = desktop && !locked && !confirmation && status?.state === 'offline';
  const taskActive = status?.task === 'running' || status?.task === 'paused';
  const waiting = status?.state === 'stopping';
  const waitingMessage = waiting && taskActive ? (status?.task === 'paused'
    ? '任务已暂停。请打开插件恢复任务，完成后服务才会退出。' : '当前批次完成后，服务会自动退出。') : '';
  const pluginDetail = page === 'plugins' && pluginView !== 'manage';

  return <div className="app">
    <Background id={theme} animated={!quiet && page !== 'plugins'} />
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark"><Terminal size={20} strokeWidth={2} /></span>
        <strong>百工台</strong><span className="brand-en">Baigong</span>
      </div>
      <nav aria-label="主导航">
        {pages.map(item => <button key={item.id} className={page === item.id ? 'nav-link current' : 'nav-link'}
          aria-current={page === item.id ? 'page' : undefined} onClick={() => { setPage(item.id); setError(''); }}>
          <item.icon size={17} strokeWidth={1.7} />{item.label}
        </button>)}
      </nav>
      <div className="sidebar-footer"><span />本机工作区</div>
    </aside>

    <div className="workspace">
      <header className="topbar">
        <span>工作区</span><ChevronRight size={14} /><strong>{pages.find(item => item.id === page)?.label}</strong>
      </header>
      <main className={`content ${page}${pluginDetail ? ' plugin-detail' : ''}`} id="main-content">
        {error || statusError ? <div className="feedback" role="alert">{error || statusError}<button className="icon-button"
          onClick={() => { setError(''); setStatusError(''); }} aria-label="关闭提示"><X size={16} /></button></div> : null}
        {page === 'overview' ? <>
          <section className="overview-title">
            <h1>工作区概览</h1>
            <p>打开本机插件，查看服务运行状态。</p>
          </section>
          <section className="glass overview-card">
            <div className="section-header"><h2>百工台插件</h2><button className="text-button" onClick={() => setPage('plugins')}>管理插件 <ArrowRight size={15} /></button></div>
            <button className="plugin-row" onClick={() => setPage('plugins')}>
              <PluginMark /><span><strong>{pluginName}</strong><small>批量转存与分享</small></span><StateLabel status={status} /><ChevronRight size={16} />
            </button>
          </section>
        </> : null}

        {pluginDetail ? <>
          <div className="plugin-toolbar">
            <button className="button" onClick={() => setPluginView('manage')}><ArrowLeft size={16} /> 返回插件</button>
            <h1>{pluginView === 'interface' ? pluginName : '运行日志'}</h1>
            <div className="actions">
              <StateLabel status={status} />
              {pluginView === 'interface'
                ? <button className="button" onClick={() => setPluginView('logs')}>运行日志</button>
                : <button className="button" disabled={!online} onClick={() => setPluginView('interface')}>百工台内打开 WebUI</button>}
            </div>
          </div>
          {busy || waitingMessage ? <p className="plugin-progress" role="status">{waitingMessage || `${busy}…`}</p> : null}
          {pluginView === 'logs' ? <PluginLogs desktop={desktop} />
            : status?.instanceId && desktop ? <InlinePlugin instanceId={status.instanceId} onError={setError} />
            : <p className="glass plugin-unavailable">插件未运行。请返回插件页启动服务。</p>}
        </> : null}

        {page === 'plugins' && !pluginDetail ? <>
          <h1>插件</h1>
          <div className="plugin-browser">
            <Panel quiet={quiet}>
              <article className="panel-content" aria-labelledby="baidu-plugin-name">
                <div className="panel-heading"><PluginMark /><StateLabel status={status} /></div>
                <h2 id="baidu-plugin-name">{pluginName}</h2>
                <p>批量转存、链接检测与分享。</p>
                <div className="actions" role="group" aria-label="WebUI 打开方式">
                  <button className="button primary" disabled={!online && !canStart} onClick={() => launchWebUI('embedded')}>
                    {online ? <ArrowRight size={16} /> : <Play size={16} />}
                    {online ? '百工台内打开 WebUI' : '百工台内启动 WebUI'}
                  </button>
                  <button className="button" disabled={online ? Boolean(busy) : !canStart} onClick={() => launchWebUI('browser')}>
                    <ExternalLink size={15} /> 在浏览器打开
                  </button>
                </div>
                <div className="actions plugin-actions" role="group" aria-label="日志与服务操作">
                  <button className="button" onClick={() => setPluginView('logs')} disabled={!desktop}><Terminal size={16} /> 运行日志</button>
                  {online && status?.managed ? <>
                    <button className="button" disabled={locked || (waiting && taskActive)} onClick={() => void perform('停止插件', () => invoke('stop_plugin'))}><Square size={14} /> 停止</button>
                    <button className="button" disabled={locked || waiting} onClick={restart}><RotateCw size={15} /> 重启</button>
                  </> : null}
                  {status?.forceAvailable ? <button className="button danger" disabled={locked} onClick={() => setConfirmation({ type: 'force' })}>强制结束</button> : null}
                </div>
                <div aria-live="polite" className="activity">
                  {waitingMessage || (busy ? `${busy}…` : status?.port ? `本机端口 ${status.port}`
                    : status?.state === 'missing' ? '请检查百工台 plugins 目录中的插件源码。'
                    : status?.state === 'blocked' ? '请完成其他目录版本的任务并从原入口退出，再启动百工台内的版本。' : '')}
                </div>
                {confirmation ? <InlineConfirmation confirmation={confirmation} busy={Boolean(busy)} onClose={() => setConfirmation(null)} onConfirm={confirm} /> : null}
                <section className="repo" aria-label="Git 仓库">
                  <div className="section-header">
                    <h3><GitBranch size={16} /> Git 仓库</h3>
                    <button className="icon-button" onClick={() => void refreshGit()} disabled={!desktop} aria-label="刷新 Git 状态"><RotateCw size={15} /></button>
                  </div>
                  <div className="git-summary">{git ? <><strong>{git.branch}</strong><code>{git.commit}</code><span>{git.changes ? `${git.changes} 项改动` : '工作区干净'}</span></> : <span>{gitError || '等待读取仓库状态'}</span>}</div>
                  <p className="path" title={status?.project}>{status?.project || '尚未读取项目目录'}</p>
                  <div className="actions location-actions">
                    <button className="button" disabled={!desktop || status?.state === 'missing'} onClick={() => location('project')}><FolderOpen size={16} /> 源码目录</button>
                    <button className="button" disabled={!desktop || status?.state === 'missing'} onClick={() => location('terminal')}><Terminal size={16} /> 在终端打开</button>
                  </div>
                </section>
              </article>
            </Panel>
          </div>
        </> : null}

        {page === 'appearance' ? <>
          <h1>设置</h1>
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
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);


