import { useState } from 'react';

export const roles = { start: '启动', prepare: '准备环境', check: '环境检查', menu: '交互菜单' };
export type Role = keyof typeof roles;
type Entry = { kind: string; path: string; workingDirectory: string; runtime: string; args: string[]; execution: string };
export type Manifest = {
  schemaVersion: number; id: string; name: string; version: string; description: string; icon: string;
  actions?: Partial<Record<Role, Entry>>; requirements?: string[];
  web: { port: number; openPath: string; healthPath: string } | null;
  permissions: string[];
};
export type Project = { path: string; manifest: Manifest; source: string | null; fixedId: boolean; builtinStart: boolean; entries: Pick<Entry, 'kind' | 'path'>[] };
const kinds = [['exe', 'EXE'], ['batch', 'BAT / CMD'], ['powershell', 'PowerShell'], ['python', 'Python'], ['node', 'Node.js'], ['dotnet', '.NET']];
const fresh = (role: Role): Entry => ({ path: '', kind: 'powershell', workingDirectory: '.', runtime: '', args: [], execution: role === 'menu' ? 'terminal' : 'managed' });

export function PluginConfig({ project, busy, save }: { project: Project; busy: boolean; save: (manifest: Manifest) => Promise<void> }) {
  const [manifest, setManifest] = useState(project.manifest);
  const [req, setReq] = useState((manifest.requirements || []).join('\n'));
  const [permissions, setPermissions] = useState(manifest.permissions.join('\n'));
  const [role, setRole] = useState<Role>(project.builtinStart ? 'prepare' : 'start');
  const [argumentsByRole, setArguments] = useState<Partial<Record<Role, string>>>({});
  const [preview, setPreview] = useState<Manifest | null>(null);
  const [error, setError] = useState('');
  const entry = manifest.actions?.[role] ?? fresh(role);
  function change(fields: Partial<Entry>) {
    setManifest(current => ({ ...current, actions: { ...current.actions, [role]: { ...entry, ...fields } } }));
    setPreview(null);
  }
  function download() {
    if (!preview) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(preview, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'manifest.json'; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <form className="catalog-form plugin-config" onSubmit={event => {
    event.preventDefault();
    setError('');
    try {
      const actions: Manifest['actions'] = {};
      for (const key of Object.keys(roles) as Role[]) {
        const current = manifest.actions?.[key];
        if (!current?.path.trim()) continue;
        const raw = argumentsByRole[key];
        const args: unknown = raw === undefined ? current.args : JSON.parse(raw);
        if (!Array.isArray(args) || !args.every(arg => typeof arg === 'string')) throw new Error(`${roles[key]}的参数须为 JSON 字符串数组。`);
        actions[key] = { ...current, args };
      }
      setPreview({ ...manifest, actions, requirements: req.split('\n').map(line => line.trim()).filter(Boolean),
        permissions: permissions.split('\n').map(line => line.trim()).filter(Boolean) });
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
  }}>
    <p className="path" title={project.path}>{project.path}</p>
    <div className="catalog-fields">
      <label>名称<input required value={manifest.name} onChange={event => { setManifest({ ...manifest, name: event.target.value }); setPreview(null); }} /></label>
      <label>插件 ID<input required readOnly={project.fixedId} value={manifest.id} onChange={event => { setManifest({ ...manifest, id: event.target.value }); setPreview(null); }} /></label>
      <label>图标<select value={manifest.icon || 'app'} onChange={event => { setManifest({ ...manifest, icon: event.target.value }); setPreview(null); }}>
        <option value="app">应用</option><option value="web">网页</option><option value="drive">网盘</option><option value="audio">音频</option></select></label>
    </div>
    {project.builtinStart ? <p>启动由百工台的百度网盘适配器管理。</p> : null}
    <div className="actions" role="group" aria-label="脚本用途">
      {(Object.keys(roles) as Role[]).filter(value => !project.builtinStart || value !== 'start').map(value => <button type="button" key={value} className="button plugin-view-button" aria-pressed={role === value} onClick={() => setRole(value)}>{roles[value]}</button>)}
    </div>
    <div className="catalog-fields">
      <label className="full-field">候选脚本<select value={project.entries.some(file => file.path === entry.path) ? entry.path : ''} onChange={event => {
        const candidate = project.entries.find(file => file.path === event.target.value);
        if (candidate) change(candidate);
      }}><option value="">选择或手动填写</option>{project.entries.map(item => <option key={item.path}>{item.path}</option>)}</select></label>
      <label>入口相对路径<input value={entry.path} onChange={event => change({ path: event.target.value })} /></label>
      <label>执行器<select value={entry.kind} onChange={event => change({ kind: event.target.value })}>
        {kinds.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label>工作目录<input value={entry.workingDirectory || '.'} onChange={event => change({ workingDirectory: event.target.value })} /></label>
      <label>运行方式<select value={entry.execution || 'managed'} disabled={role === 'menu' || role === 'check'} onChange={event => change({ execution: event.target.value })}><option value="managed">后台托管</option><option value="terminal">内嵌终端</option></select></label>
      {['python', 'node', 'dotnet'].includes(entry.kind) ? <label className="full-field">运行时相对路径<input placeholder="留空使用 PATH" value={entry.runtime} onChange={event => change({ runtime: event.target.value })} /></label> : null}
      <label className="full-field">参数数组<input value={argumentsByRole[role] ?? JSON.stringify(entry.args)} onChange={event => { setArguments(current => ({ ...current, [role]: event.target.value })); setPreview(null); }} /></label>
    </div>
    <label>环境所需文件或目录（每行一项）<textarea value={req} onChange={event => { setReq(event.target.value); setPreview(null); }} /></label>
    <label>权限声明（每行一项）<textarea value={permissions} onChange={event => { setPermissions(event.target.value); setPreview(null); }} /></label>
    {!project.builtinStart ? <label className="check-label"><input type="checkbox" checked={!!manifest.web} onChange={event => {
      setManifest({ ...manifest, web: event.target.checked ? { port: 8000, healthPath: '/', openPath: '/' } : null }); setPreview(null);
    }} /> 托管 WebUI</label> : null}
    {manifest.web ? <div className="catalog-fields">
      <label>建议端口<input type="number" min={1024} max={65535} required value={manifest.web.port} onChange={event => { if (manifest.web) setManifest({ ...manifest, web: { ...manifest.web, port: Number(event.target.value) } }); setPreview(null); }} /></label>
      <label>打开路径<input required value={manifest.web.openPath} onChange={event => { if (manifest.web) setManifest({ ...manifest, web: { ...manifest.web, openPath: event.target.value } }); setPreview(null); }} /></label>
      <label>探测路径<input required value={manifest.web.healthPath} onChange={event => { if (manifest.web) setManifest({ ...manifest, web: { ...manifest.web, healthPath: event.target.value } }); setPreview(null); }} /></label>
      <p>启动参数使用 <code>{'{port}'}</code> 和 <code>{'{host}'}</code>。</p>
    </div> : null}
    {error ? <p role="alert">{error}</p> : null}
    <div className="actions"><button className="button" disabled={busy}>预览 Manifest</button></div>
    {preview ? <section className="plugin-manifest-preview">
      <p>{project.source ? '更新 manifest.json，并保留上一份备份。' : '在项目根目录生成 manifest.json。'}</p>
      <pre>{JSON.stringify(preview, null, 2)}</pre>
      <div className="actions">
        <button type="button" className="button primary" disabled={busy} onClick={() => void save(preview)}>保存配置</button>
        <button type="button" className="button" onClick={download}>下载 JSON</button>
      </div>
    </section> : null}
  </form>;
}
