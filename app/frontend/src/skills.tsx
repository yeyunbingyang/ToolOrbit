import { useCallback, useEffect, useRef, useState } from 'react';
import type { Invoke } from './catalog';
import { WorkspaceHeading } from './workspace-heading';

type Skill = {
  key: string; id: string | null; name: string; path: string; active: string; description: string;
  category: string; source: string; recovered: boolean; client: 'codex' | 'claude' | null; status: string; revision: string;
};
type Inventory = { rows: Skill[]; codex: string | null; claude: string | null };
type Detail = { content: string; versions: { version: string; date: number }[] };
type Preview = { revision: string; items: { name: string; status: 'ready' | 'existing' | 'invalid' }[] };
const categories: Record<string, string> = { project: '项目技能', personal: '个人自写', external: '外部导入', '': '未分类' };
const clients = { codex: 'Codex', claude: 'Claude Code' } as const;
const statuses: Record<string, string> = { on: '启用', off: '停用', 'name-only': '仅名称', 'user-invocable-only': '仅手动调用',
  unsupported: '客户端开关暂不可用', unavailable: '配置不可读取' };
const restoreStatus = { ready: '待恢复', existing: '已存在', invalid: '无效' };

export function SkillsPage({ invoke }: { invoke: Invoke }) {
  const [inventory, setInventory] = useState<Inventory>({ rows: [], codex: null, claude: null });
  const [view, setView] = useState<'library' | 'agents'>('library');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [currentKey, setCurrentKey] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const shouldFocusDetail = useRef(false);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [source, setSource] = useState('');
  const [importCategory, setImportCategory] = useState('personal');
  const [panel, setPanel] = useState<'import' | 'backup' | 'restore' | null>(null);
  const [target, setTarget] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ error: false, text: '' });
  const current = inventory.rows.find(row => row.key === currentKey);
  const act = useCallback(<T,>(request: Record<string, unknown>) =>
    invoke<T>('assets', { action: { action: 'skill_library', request } }), [invoke]);
  const load = useCallback(async () => setInventory(await act<Inventory>({ action: 'list' })), [act]);
  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true); setFeedback({ error: false, text: '' });
    try { await work(); } catch (failure) {
      setFeedback({ error: true, text: failure instanceof Error ? failure.message : String(failure) });
    } finally { setBusy(false); }
  }, []);
  useEffect(() => { void run(load); }, [run, load]);
  useEffect(() => {
    if (detail && shouldFocusDetail.current) {
      shouldFocusDetail.current = false;
      detailHeading.current?.focus();
    }
  }, [detail]);
  const available = inventory.rows.filter(row => (view === 'agents') === !!row.client);
  const visible = available.filter(row => (view === 'agents' || filter === 'all' || row.category === filter) &&
    [row.name, row.key, row.path, row.description].some(value => value.toLowerCase().includes(query.trim().toLowerCase())));
  const picked = inventory.rows.filter(row => selected.has(row.key));
  const backupRows = all ? inventory.rows : picked;
  const agents = new Map<string, Skill[]>();
  for (const row of visible) {
    const key = row.name.toLowerCase();
    agents.set(key, [...(agents.get(key) ?? []), row]);
  }
  function notice(text: string) { setFeedback({ error: false, text }); }
  function select(keys: string[], checked: boolean) {
    setSelected(previous => {
      const next = new Set(previous);
      keys.forEach(key => { if (checked) next.add(key); else next.delete(key); });
      return next;
    });
  }
  function showPanel(value: typeof panel) {
    setPanel(value); setPreview(null); setTarget(''); setAll(false);
  }
  function choose(path: string) {
    return invoke<string | null>('catalog', { action: { action: 'pick_path', directory: true, location: path } });
  }
  async function showDetail(row: Skill, trigger?: HTMLButtonElement) {
    const next = await act<Detail>({ action: 'detail', key: row.key });
    if (trigger) {
      detailTrigger.current = trigger;
      shouldFocusDetail.current = true;
    }
    setDetail(next);
    setCurrentKey(row.key); setDescription(row.description); setCategory(row.category);
  }
  function openDetail(row: Skill, trigger: HTMLButtonElement) {
    void run(() => showDetail(row, trigger));
  }
  function toggle(row: Skill, enabled: boolean) {
    void run(async () => {
      try { await act({ action: 'toggle', key: row.key, enabled, revision: row.revision }); }
      finally { await load(); }
      notice(row.client === 'codex' ? '已保存用户级配置，请重启 Codex 后核对。' : '已保存用户级配置，请在 Claude Code 新会话中核对。');
    });
  }
  function cell(rows: Skill[], client: 'codex' | 'claude') {
    const copies = rows.filter(row => row.client === client);
    return copies.length ? copies.map(row => {
      const toggleable = ['on', 'off', 'name-only', 'user-invocable-only'].includes(row.status);
      return <div key={row.key} className="skill-client-state">
        <label className="check-label" title={row.path}>
          <input type="checkbox" checked={toggleable && row.status !== 'off'} disabled={busy || !toggleable}
            aria-label={clients[client] + ' · ' + row.name + ' · ' + row.path}
            onChange={event => toggle(row, event.target.checked)} />{statuses[row.status] ?? '配置状态未知'}
        </label>
        {rows.length > 1 ? <button className="text-button skill-path" disabled={busy} onClick={event => openDetail(row, event.currentTarget)}>{row.path}</button> : null}
      </div>;
    }).concat(client === 'claude' && copies.length > 1
      ? [<p className="skill-muted" key="shared">同名技能共用用户级设置</p>] : []) : <span className="skill-muted">未安装</span>;
  }
  return <>
    <WorkspaceHeading title="技能" description="管理技能库及 Agent 已安装的技能。">
      {view === 'library' ? <button className="button primary" disabled={busy} onClick={() => showPanel('import')}>导入技能</button> : null}
      <button className="button" disabled={busy} onClick={() => showPanel('backup')}>备份技能{picked.length ? `（${picked.length}）` : ''}</button>
      <button className="button" disabled={busy} onClick={() => showPanel('restore')}>恢复技能</button>
    </WorkspaceHeading>
    <div className="actions catalog-tools catalog-filters">
      <button className="button plugin-view-button" aria-pressed={view === 'library'} onClick={() => { setView('library'); setCurrentKey(''); }}>ToolOrbit 技能库</button>
      <button className="button plugin-view-button" aria-pressed={view === 'agents'} onClick={() => { setView('agents'); setCurrentKey(''); }}>Agent 已安装技能</button>
      <input aria-label="搜索技能" placeholder="搜索技能名称、标识或简介" value={query} onChange={event => setQuery(event.target.value)} />
      {view === 'library' ? <select aria-label="技能来源" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">全部来源</option>{Object.entries(categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select> : null}
      <button className="button" disabled={busy} onClick={() => void run(load)}>刷新</button>
    </div>
    {feedback.text ? <p className={feedback.error ? 'feedback' : undefined} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p> : null}
    {view === 'agents' ? <details className="glass catalog-panel catalog-tools"><summary>客户端配置目录</summary>
      {(Object.keys(clients) as (keyof typeof clients)[]).map(client => <div className="actions" key={client}>
        <strong>{clients[client]}</strong><span className="path">{inventory[client] ?? '未发现目录'}</span>
        <button className="button" disabled={busy} onClick={() => void run(async () => {
          const path = await choose(inventory[client] ?? '');
          if (path) { await act({ action: 'profile', client, path }); await load(); }
        })}>选择配置目录</button>
      </div>)}
    </details> : null}
    {panel === 'import' ? <form className="glass catalog-panel catalog-form" onSubmit={event => {
      event.preventDefault(); void run(async () => {
        await act({ action: 'import', path: source, category: importCategory, id: null });
        setSource(''); showPanel(null); await load(); notice('技能已导入。');
      });
    }}><h2>导入技能</h2>
      <label>包含 SKILL.md 的目录<input required value={source} onChange={event => setSource(event.target.value)} /></label>
      <label>来源<select value={importCategory} onChange={event => setImportCategory(event.target.value)}>
        <option value="personal">个人自写</option><option value="external">外部导入</option>
      </select></label>
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={() => void run(async () => { const path = await choose(source); if (path) setSource(path); })}>选择目录</button>
        <button className="button primary" disabled={busy}>导入</button>
        {current?.id ? <button type="button" className="button" disabled={busy || !source.trim()} onClick={() => void run(async () => {
          await act({ action: 'import', path: source, category: importCategory, id: current.id });
          await load(); await showDetail(current); showPanel(null); setSource(''); notice('已保存新版本。');
        })}>导入为当前技能的新版本</button> : null}
        <button type="button" className="button" disabled={busy} onClick={() => showPanel(null)}>取消</button>
      </div></form> : null}
    {panel === 'backup' || panel === 'restore' ? <section className="glass catalog-panel catalog-form">
      <h2>{panel === 'backup' ? '备份技能' : '恢复技能'}</h2>
      {panel === 'backup' ? <label className="check-label"><input type="checkbox" checked={all} onChange={event => setAll(event.target.checked)} />
        备份全部技能（{inventory.rows.length} 项，含两个入口）</label> : null}
      <label>{panel === 'backup' ? '备份目标（填写全新目录）' : '已有技能备份目录'}
        <input value={target} onChange={event => { setTarget(event.target.value); setPreview(null); }} />
      </label>
      <div className="actions">
        {panel === 'restore' ? <button className="button" disabled={busy} onClick={() => void run(async () => {
          const path = await choose(target); if (path) { setTarget(path); setPreview(null); }
        })}>选择目录</button> : null}
        {panel === 'backup' ? <button className="button primary" disabled={busy || !target.trim() || !backupRows.length} onClick={() => void run(async () => {
          const result = await act<{ count: number }>({ action: 'backup', path: target, keys: backupRows.map(row => row.key) });
          showPanel(null); notice(`已备份 ${result.count} 项技能。`);
        })}>备份 {backupRows.length} 项</button> : <button className="button" disabled={busy || !target.trim()} onClick={() => void run(async () => {
          setPreview(null); setPreview(await act<Preview>({ action: 'restore', path: target, commit: false }));
        })}>预览恢复</button>}
        <button className="button" disabled={busy} onClick={() => showPanel(null)}>取消</button>
      </div>
      {preview ? <><ul>{preview.items.map((item, index) => <li key={index}>{item.name} · {restoreStatus[item.status]}</li>)}</ul>
        <div className="actions"><button className="button primary" disabled={busy || !preview.items.some(item => item.status === 'ready')}
          onClick={() => void run(async () => {
            const result = await act<{ count: number }>({ action: 'restore', path: target, commit: true, revision: preview.revision });
            showPanel(null); setView('library'); setFilter('all'); await load(); notice(`已恢复 ${result.count} 项技能到 ToolOrbit 技能库。`);
          })}>确认恢复到技能库</button></div></> : null}
    </section> : null}
    <div className="glass skill-table-wrap"><table className="skill-table">
      <thead><tr>
        <th><input type="checkbox" aria-label="选中当前列表全部技能" checked={!!visible.length && visible.every(row => selected.has(row.key))}
          onChange={event => select(visible.map(row => row.key), event.target.checked)} /></th>
        <th scope="col">技能与中文描述</th>
        {view === 'agents' ? <><th scope="col">Codex</th><th scope="col">Claude Code</th></> : <th scope="col">来源</th>}
      </tr></thead>
      <tbody>{view === 'library' ? visible.map(row => <tr key={row.key}>
        <td><input type="checkbox" aria-label={'选择 ' + row.name} checked={selected.has(row.key)} onChange={event => select([row.key], event.target.checked)} /></td>
        <td><button className="text-button skill-name" disabled={busy} onClick={event => openDetail(row, event.currentTarget)}>{row.name}</button><p>{row.description || '待补充中文描述'}</p></td>
        <td>{categories[row.category]}{row.recovered ? <div className="skill-muted">恢复副本</div> : null}</td>
      </tr>) : [...agents.values()].map(rows => {
        const row = rows[0];
        return <tr key={row.name.toLowerCase()}>
          <td><input type="checkbox" aria-label={'选择 ' + row.name} checked={rows.every(item => selected.has(item.key))}
            onChange={event => select(rows.map(item => item.key), event.target.checked)} /></td>
          <td><button className="text-button skill-name" disabled={busy} onClick={event => openDetail(row, event.currentTarget)}>{row.name}</button>
            <p>{rows.find(item => item.description)?.description || '待补充中文描述'}</p></td>
          <td>{cell(rows, 'codex')}</td><td>{cell(rows, 'claude')}</td>
        </tr>;
      })}</tbody>
    </table>{!visible.length ? <p className="skill-empty">当前没有匹配的技能。</p> : null}</div>
    {current && detail ? <section className="glass catalog-panel catalog-form skill-detail" aria-labelledby="skill-detail-heading">
      <div className="section-header"><h2 id="skill-detail-heading" ref={detailHeading} tabIndex={-1}>{current.name}</h2><button className="button" disabled={busy} onClick={() => {
        setCurrentKey('');
        detailTrigger.current?.focus();
      }}>关闭详情</button></div>
      <p className="path">{current.path}</p>
      {current.source ? <p className="path">原始来源 {current.source.replace(/^codex:/, 'Codex · ').replace(/^claude:/, 'Claude Code · ').replace(/^project:/, '项目技能 · ').replace(/^import:/, '本地目录 · ')}</p> : null}
      <label>中文简介<textarea rows={2} maxLength={500} value={description} onChange={event => setDescription(event.target.value)} /></label>
      {current.id && current.category !== 'project' ? <label>来源<select value={category} onChange={event => setCategory(event.target.value)}>
        {['', 'personal', 'external'].map(key => <option key={key} value={key}>{categories[key]}</option>)}</select></label> : null}
      <div className="actions"><button className="button" disabled={busy} onClick={() => void run(async () => {
        await act({ action: 'metadata', key: current.key, description, category: current.id && current.category !== 'project' ? category : null });
        await load(); notice('已保存技能简介。');
      })}>保存简介</button></div>
      <details><summary>原始 SKILL.md</summary><pre tabIndex={0}>{detail.content}</pre></details>
      {detail.versions.length ? <><h3>版本快照</h3>{detail.versions.map(version => <div className="actions" key={version.version}>
        <span>{new Date(version.date * 1000).toLocaleString()}</span>
        <button className="button" disabled={busy || current.active === version.version} onClick={() => {
          if (window.confirm('切换到这个技能版本？')) void run(async () => {
            await invoke('assets', { action: { action: 'restore_skill', id: current.id, version: version.version } });
            await load(); setCurrentKey('');
          });
        }}>{current.active === version.version ? '当前版本' : '恢复此版本'}</button>
      </div>)}</> : null}
      {current.id ? <div className="actions"><label>导出到新目录<input value={source} onChange={event => setSource(event.target.value)} /></label>
        <button className="button" disabled={busy || !source.trim()} onClick={() => void run(async () => {
          await invoke('assets', { action: { action: 'export_skill', id: current.id, path: source } });
          setSource(''); notice('已导出当前版本。');
        })}>导出当前版本</button></div> : null}
    </section> : null}
  </>;
}
