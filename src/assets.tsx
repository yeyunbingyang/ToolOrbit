import { useCallback, useEffect, useState } from 'react';
import type { Catalog, Invoke } from './catalog';

function useAssets(invoke: Invoke) {
  const act = useCallback(<T,>(action: Record<string, unknown>) => invoke<T>('assets', { action }), [invoke]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const perform = useCallback(async (task: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('');
    try { await task(); } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)); }
    finally { setBusy(false); }
  }, []);
  return { act, perform, busy, error, notice, setNotice };
}

export { SkillsPage } from './skills';

type RestorePreview = { catalog: { status: string }[]; skills: string[]; plugins: string[]; credentialRefs: string[]; profiles: number; bookmarks?: { folders: number; bookmarks: number; status: string } | null };

export function BackupSettings({ invoke, catalog }: { invoke: Invoke; catalog: Catalog }) {
  const { act, perform, busy, error, notice, setNotice } = useAssets(invoke);
  const [path, setPath] = useState('');
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [credentials, setCredentials] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('');
  const load = useCallback(async () => setCredentials(await act<string[]>({ action: 'credentials' })), [act]);
  useEffect(() => { void perform(load); }, [perform, load]);
  return <section className="glass catalog-panel catalog-form">
    <h2>备份与恢复</h2>
    <label>备份目录<input value={path} onChange={event => { setPath(event.target.value); setPreview(null); }} placeholder="新目录用于备份，已有备份目录用于恢复" /></label>
    <div className="actions">
      <button className="button" disabled={busy || !path.trim()} onClick={() => void perform(async () => {
        await act({ action: 'backup', path }); setNotice('备份已保存。');
      })}>创建备份</button>
      <button className="button" disabled={busy || !path.trim()} onClick={() => void perform(async () =>
        setPreview(await act<RestorePreview>({ action: 'restore', path, commit: false })))}>预览恢复</button>
    </div>
    {preview ? <div><h3>恢复预览</h3>
      <p>资源可新增 {preview.catalog.filter(entry => ['new', 'missing'].includes(entry.status)).length} 项，启动配置 {preview.profiles} 项，技能 {preview.skills.length} 项，插件引用 {preview.plugins.length} 项，凭据引用 {preview.credentialRefs.length} 项。</p>
      {preview.bookmarks ? <p>书签文件夹 {preview.bookmarks.folders} 个，网址 {preview.bookmarks.bookmarks} 条。{preview.bookmarks.status === 'restore' ? '当前书签为空，将恢复。' : '当前已有书签，将跳过。'}</p> : null}
      <div className="actions"><button className="button primary" disabled={busy} onClick={() => void perform(async () => {
        const result = await act<{ skippedPlugins: string[] }>({ action: 'restore', path, commit: true });
        setPreview(null); await catalog.refresh(); await load();
        setNotice(result.skippedPlugins.length ? `恢复完成，跳过 ${result.skippedPlugins.length} 项不可用或冲突的插件。` : '恢复完成。');
      })}>确认恢复</button><button className="button" onClick={() => setPreview(null)}>取消</button></div>
    </div> : null}
    <form className="catalog-form" onSubmit={event => {
      event.preventDefault();
      void perform(async () => {
        await act({ action: 'save_credential', name, secret }); setName(''); setSecret(''); await load();
      });
    }}><h2>Windows 凭据</h2>
      <div className="catalog-fields"><label>凭据名称<input value={name} required onChange={event => setName(event.target.value)} /></label>
        <label>凭据值<input type="password" autoComplete="new-password" value={secret} required onChange={event => setSecret(event.target.value)} /></label></div>
      <div className="actions"><button className="button" disabled={busy}>保存凭据</button></div>
    </form>
    {credentials.map(reference => <div className="actions" key={reference}><span>{reference}</span>
      <button className="button" disabled={busy} onClick={() => {
        if (window.confirm(`移除凭据「${reference}」？`)) void perform(async () => {
          await act({ action: 'remove_credential', name: reference }); await load();
        });
      }}>移除</button></div>)}
    {error ? <p role="alert" className="feedback">{error}</p> : null}{notice ? <p role="status">{notice}</p> : null}
  </section>;
}
