import { ArrowUpRight, Play, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Catalog, Entry, Invoke } from './catalog';

export const baiduPluginName = 'drive-BaiduPanFilesTransfers';

type Profile = {
  resourceId: string;
  name: string;
  adapter: string;
  entry: string;
  runtime: string;
  directory: string;
  args: string[];
  readyUrl: string;
  interactive: boolean;
};
type StoredProfile = { id: string; profile: Profile };
type Run = {
  id: string; target: string; label: string; started: number; state: string;
  pid: number | null; exitCode: number | null; canForce: boolean; detail: string | null; webReady?: boolean;
};
type RunList = { profiles: StoredProfile[]; runs: Run[] };
type Spec = {
  label: string; program: string; args: string[]; directory: string; readyUrl: string; interactive: boolean;
  url: string | null; batchLine?: string; permissions?: string[];
};
type LaunchRequest = { spec: Spec; resolve: (approved: boolean) => void };
const stateLabels: Record<string, string> = { starting: '启动中', running: '运行中', stopping: '正在停止', failed: '启动失败', exited: '已退出', lost: '身份不可核验' };
const adapters = [['exe', 'Windows EXE'], ['batch', 'BAT / CMD'], ['powershell', 'PowerShell'], ['python', 'Python'], ['node', 'Node.js'], ['dotnet', '.NET']];
const templates = [
  { label: 'Python 单脚本', adapter: 'python', args: [] },
  { label: 'Node.js 前端服务', adapter: 'node', args: ['--host', '127.0.0.1'] },
  { label: 'PowerShell 批处理', adapter: 'powershell', args: [] },
  { label: '.NET 应用入口', adapter: 'dotnet', args: [] },
];
export const isRunning = (run: Run) => ['starting', 'running', 'stopping'].includes(run.state);
const display = (error: unknown) => error instanceof Error ? error.message : String(error);

export function useRuntime(invoke: Invoke, enabled: boolean, page: string) {
  const [data, setData] = useState<RunList>({ profiles: [], runs: [] });
  const [error, setError] = useState('');
  const [launchRequest, setLaunchRequest] = useState<LaunchRequest | null>(null);
  const launching = useRef(false);
  const act = useCallback(<T,>(action: Record<string, unknown>) => invoke<T>('runtime', { action }), [invoke]);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    try { setData(await act<RunList>({ action: 'list' })); setError(''); }
    catch (failure) { setError(display(failure)); }
  }, [act, enabled]);
  useEffect(() => {
    if (!enabled || !['overview', 'software', 'projects', 'developer', 'processes', 'logs', 'plugins'].includes(page)) return;
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 2500);
    return () => window.clearInterval(timer);
  }, [enabled, page, refresh]);
  const launch = useCallback(async (id: string) => {
    if (launching.current) return;
    launching.current = true;
    try {
      const spec = await act<Spec>({ action: 'inspect', id });
      const approved = await new Promise<boolean>(resolve => setLaunchRequest({ spec, resolve }));
      setLaunchRequest(null);
      if (!approved) return;
      await act({ action: 'start', id, confirmed: spec });
      await refresh();
    } finally {
      launching.current = false;
    }
  }, [act, refresh]);
  return { ...data, act, error, refresh, launch, launchRequest };
}
export type Runtime = ReturnType<typeof useRuntime>;

export function LaunchDialog({ request }: { request: LaunchRequest }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    cancel.current?.focus();
  }, []);
  const { spec, resolve } = request;
  const website = /^https?:\/\//i.test(spec.url ?? '');
  const title = website ? '打开网址' : '启动软件';
  const Icon = website ? ArrowUpRight : Play;
  const args = spec.batchLine || spec.args.map(arg => JSON.stringify(arg)).join(' ');
  return <dialog ref={dialog} className="launch-dialog" aria-labelledby="launch-dialog-title"
    aria-describedby="launch-dialog-description" onClose={event => resolve(event.currentTarget.returnValue === 'launch')}>
    <header className="launch-dialog-header">
      <span className="launch-dialog-icon" aria-hidden="true"><Icon size={22} /></span>
      <div><h2 id="launch-dialog-title">{title}</h2><p id="launch-dialog-description">{spec.label}</p></div>
      <button type="button" className="icon-button" aria-label="关闭启动确认" onClick={() => dialog.current?.close()}><X size={18} /></button>
    </header>
    <dl className="launch-dialog-details">
      <div><dt>{website ? '网址' : '启动入口'}</dt><dd><code>{spec.url || spec.program}</code></dd></div>
      {args ? <div><dt>启动参数</dt><dd><code>{args}</code></dd></div> : null}
      {!website ? <div><dt>工作目录</dt><dd><code>{spec.directory || '系统默认目录'}</code></dd></div> : null}
      {spec.interactive ? <div><dt>运行方式</dt><dd>外部终端</dd></div> : null}
      {spec.permissions?.length ? <div><dt>声明的权限</dt><dd>{spec.permissions.join('、')}</dd></div> : null}
    </dl>
    <form method="dialog" className="launch-dialog-actions">
      <button ref={cancel} className="button" value="cancel">取消</button>
      <button className="button primary" value="launch"><Icon size={16} />{website ? '打开网址' : '启动'}</button>
    </form>
  </dialog>;
}

function freshProfile(resourceId: string): Profile {
  return { resourceId, name: '', adapter: 'exe', entry: '', runtime: '', directory: '', args: [], readyUrl: '', interactive: false };
}

export function ProfilePage({ catalog, runtime, projects }: { catalog: Catalog; runtime: Runtime; projects: boolean }) {
  const resources = catalog.entries.filter(entry => entry.kind === (projects ? 'project' : 'file'));
  const [editing, setEditing] = useState<{ id: string | null; profile: Profile } | null>(null);
  const [args, setArgs] = useState('');
  const [tool, setTool] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function perform(operation: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await operation(); } catch (failure) { setError(display(failure)); } finally { setBusy(false); }
  }
  function edit(id: string | null, profile: Profile) {
    setEditing({ id, profile });
    setArgs(JSON.stringify(profile.args));
  }
  function setField<K extends keyof Profile>(key: K, value: Profile[K]) {
    setEditing(current => current && ({ ...current, profile: { ...current.profile, [key]: value } }));
  }
  const profile = editing?.profile;
  return <>
    <h1>{projects ? '项目' : '开发者'}</h1>
    {projects ? null : <form className="glass catalog-panel catalog-form" onSubmit={event => {
      event.preventDefault();
      void perform(async () => {
        const found = await runtime.act<{ path: string; bytes: number; version?: string }>({ action: 'probe', path: tool });
        setNotice(`${found.path} · ${found.version || `${found.bytes} 字节`}`);
      });
    }}><h2>运行时检查</h2><label>运行时 EXE 绝对路径<input required value={tool} onChange={event => setTool(event.target.value)} /></label>
      <div className="actions"><button className="button" disabled={busy}>检查文件</button></div></form>}
    {error || runtime.error ? <p role="alert" className="feedback">{error || runtime.error}</p> : null}
    {notice ? <p role="status">{notice}</p> : null}
    {editing && profile ? <form className="glass catalog-panel catalog-form" onSubmit={event => {
      event.preventDefault();
      void perform(async () => {
        const values: unknown = JSON.parse(args);
        if (!Array.isArray(values) || !values.every(value => typeof value === 'string')) throw new Error('参数需为 JSON 字符串数组。');
        await runtime.act({ action: 'save', id: editing.id, profile: { ...profile, args: values } });
        setEditing(null);
        await runtime.refresh();
      });
    }}><h2>{editing.id ? '编辑启动配置' : '添加启动配置'}</h2>
      <div className="catalog-fields">
        <label>套用命令模板<select value="" onChange={event => {
          const template = templates.find(item => item.label === event.target.value);
          if (!template) return;
          setEditing(current => current && ({ ...current, profile: { ...current.profile, adapter: template.adapter, name: current.profile.name || template.label } }));
          setArgs(JSON.stringify(template.args));
        }}><option value="">选择模板</option>{templates.map(item => <option key={item.label}>{item.label}</option>)}</select></label>
        <label>名称<input autoFocus required value={profile.name} onChange={event => setField('name', event.target.value)} /></label>
        <label>启动适配器<select value={profile.adapter} onChange={event => setField('adapter', event.target.value)}>
          {adapters.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        <label className="full-field">入口文件<input required={projects} value={profile.entry} onChange={event => setField('entry', event.target.value)} placeholder={projects ? '入口文件的绝对路径' : '留空使用登记文件'} /></label>
        {['python', 'node', 'dotnet'].includes(profile.adapter) ? <label className="full-field">运行时 EXE<input required value={profile.runtime} onChange={event => setField('runtime', event.target.value)} /></label> : null}
        <label className="full-field">工作目录<input value={profile.directory} onChange={event => setField('directory', event.target.value)} placeholder="留空使用资源所在目录" /></label>
        <label className="full-field">参数数组<input value={args} onChange={event => setArgs(event.target.value)} placeholder='["--port", "8080"]' /></label>
        <label className="full-field">本机 Web 就绪地址<input value={profile.readyUrl} onChange={event => setField('readyUrl', event.target.value)} /></label>
      </div>
      <label className="check-label"><input type="checkbox" checked={profile.interactive} onChange={event => setField('interactive', event.target.checked)} />在外部终端交互运行</label>
      <div className="actions"><button className="button primary" disabled={busy}>保存</button><button type="button" className="button" onClick={() => setEditing(null)}>取消</button></div>
    </form> : null}
    <div className="catalog-list">{resources.length ? resources.map(entry => <article className="glass catalog-panel" key={entry.id}>
      <div className="section-header"><h2>{entry.name}</h2><button className="button" onClick={() => edit(null, freshProfile(entry.id))}>添加配置</button></div>
      <p>{entry.location}</p>
      {runtime.profiles.filter(item => item.profile.resourceId === entry.id).map(item => {
        const run = runtime.runs.find(run => run.target === item.id && isRunning(run));
        return <div className="actions" key={item.id}><strong>{item.profile.name}</strong>
          <button className="button" disabled={busy || !entry.available || Boolean(run)} onClick={() => void perform(() => runtime.launch(item.id))}>启动</button>
          {run ? <button className="button" disabled={busy || run.state === 'stopping'} onClick={() => void perform(async () => {
            await runtime.act({ action: 'stop', id: run.id, force: false }); await runtime.refresh();
          })}>停止</button> : null}
          <button className="button" onClick={() => edit(item.id, item.profile)}>编辑</button>
          <button className="button" disabled={Boolean(run)} onClick={() => {
            if (window.confirm(`移除启动配置「${item.profile.name}」？`)) void perform(async () => {
              await runtime.act({ action: 'remove', id: item.id }); await runtime.refresh();
            });
          }}>移除配置</button>
        </div>;
      })}
    </article>) : <p className="glass catalog-panel">先在软件页登记{projects ? '项目目录' : '脚本或程序'}。</p>}</div>
  </>;
}

export function ProcessPage({ runtime, showLogs }: { runtime: Runtime; showLogs: (id: string) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  async function operation(run: Run, action: 'stop' | 'force' | 'restart') {
    if (action === 'force' && !window.confirm(`强制结束「${run.label}」及其子进程？`)) return;
    setBusy(run.id); setError('');
    try {
      if (action === 'restart') {
        if (isRunning(run)) {
          await runtime.act({ action: 'stop', id: run.id, force: false });
          for (let attempt = 0; attempt < 24; attempt++) {
            await new Promise(resolve => window.setTimeout(resolve, 300));
            const result = await runtime.act<RunList>({ action: 'list' });
            const current = result.runs.find(item => item.id === run.id);
            if (!current || !isRunning(current)) break;
            if (current.canForce || attempt === 23) throw new Error('旧实例仍未退出，请在进程列表确认处理。');
          }
        }
        await runtime.launch(run.target);
      } else {
        await runtime.act({ action: 'stop', id: run.id, force: action === 'force' });
      }
      await runtime.refresh();
    } catch (failure) { setError(display(failure)); } finally { setBusy(''); }
  }
  return <><h1>进程管理</h1>{error || runtime.error ? <p role="alert" className="feedback">{error || runtime.error}</p> : null}
    <div className="catalog-list">{runtime.runs.length ? runtime.runs.map(run => <article key={run.id} className="glass catalog-panel">
      <div className="section-header"><h2>{run.label}</h2><span className="state"><i />{stateLabels[run.state] || run.state}</span></div>
      <p>{new Date(run.started * 1000).toLocaleString()}{run.pid ? ` · PID ${run.pid}` : ''}{run.exitCode !== null ? ` · 退出码 ${run.exitCode}` : ''}</p>
      {run.detail ? <p>{run.detail}</p> : null}
      <div className="actions"><button className="button" onClick={() => showLogs(run.id)}>运行日志</button>
        {isRunning(run) ? <button className="button" disabled={run.state === 'stopping' || busy === run.id} onClick={() => void operation(run, 'stop')}>停止</button> : null}
        {run.canForce ? <button className="button danger" disabled={busy === run.id} onClick={() => void operation(run, 'force')}>强制结束</button> : null}
        <button className="button" disabled={Boolean(busy) || run.state === 'stopping'} onClick={() => void operation(run, 'restart')}>重启</button>
      </div>
    </article>) : <p className="glass catalog-panel">暂无运行记录。</p>}</div>
  </>;
}

export function LogsPage({ runtime, invoke, id, select }: { runtime: Runtime; invoke: Invoke; id: string; select: (id: string) => void }) {
  const [logs, setLogs] = useState<{ stdout: string; stderr: string }>({ stdout: '', stderr: '' });
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [follow, setFollow] = useState(true);
  const [source, setSource] = useState('all');
  const [since, setSince] = useState('');
  const visibleRuns = runtime.runs.filter(run => source !== 'plugin' &&
    (!since || run.started * 1000 >= new Date(`${since}T00:00:00`).getTime()));
  const act = runtime.act;
  useEffect(() => {
    if (!id) return;
    let active = true;
    let timer = 0;
    async function update() {
      try {
        const result = id === 'baidu'
          ? await invoke<{ install: string; service: string }>('plugin_logs').then(value => ({ stdout: value.service, stderr: value.install }))
          : await act<typeof logs>({ action: 'logs', id });
        if (active) { setLogs(result); setError(''); }
      } catch (failure) { if (active) setError(display(failure)); }
      finally { if (active && follow) timer = window.setTimeout(update, 1000); }
    }
    setLogs({ stdout: '', stderr: '' });
    void update();
    return () => { active = false; window.clearTimeout(timer); };
  }, [act, follow, id, invoke]);
  function text(value: string) {
    return (query ? value.split('\n').filter(line => line.toLowerCase().includes(query.toLowerCase())).join('\n') : value) || '暂无匹配日志';
  }
  return <><h1>日志</h1><div className="actions catalog-tools">
    <select aria-label="日志来源" value={source} onChange={event => {
      setSource(event.target.value); select(event.target.value === 'plugin' ? 'baidu' : '');
    }}><option value="all">所有来源</option><option value="managed">托管进程</option><option value="plugin">百度网盘</option></select>
    <label>实例开始日期<input type="date" value={since} onChange={event => { setSince(event.target.value); if (id !== 'baidu') select(''); }} /></label>
    <select value={id} aria-label="日志实例" onChange={event => select(event.target.value)}>
      <option value="">选择运行实例</option>{source !== 'managed' ? <option value="baidu">{baiduPluginName}</option> : null}
      {visibleRuns.map(run => <option key={run.id} value={run.id}>{run.label} · {new Date(run.started * 1000).toLocaleString()}</option>)}
    </select><input aria-label="日志关键字" value={query} onChange={event => setQuery(event.target.value)} placeholder="筛选关键字" />
    <label className="check-label"><input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} />实时读取</label>
  </div>{error ? <p role="alert">{error}</p> : null}
    {id ? <div className="glass catalog-panel runtime-logs"><h2>{id === 'baidu' ? '插件服务' : '标准输出'}</h2><pre tabIndex={0}>{text(logs.stdout)}</pre>
      <h2>{id === 'baidu' ? '依赖安装' : '标准错误'}</h2><pre tabIndex={0}>{text(logs.stderr)}</pre></div> : null}
  </>;
}

export function activeForEntry(runtime: Runtime, entry: Entry) {
  const ids = [entry.id, ...runtime.profiles.filter(item => item.profile.resourceId === entry.id).map(item => item.id)];
  return runtime.runs.find(run => ids.includes(run.target) && isRunning(run));
}
