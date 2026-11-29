import { useCallback, useEffect, useState } from 'react';
import type { Invoke } from './catalog';
import { WorkspaceHeading } from './workspace-heading';

type Environment = { id: string; name: string; status: 'ready' | 'missing' | 'error' | 'timeout'; path: string | null; version: string | null; message: string | null };
const environments = [
  { id: 'java', name: 'Java' }, { id: 'python', name: 'Python' }, { id: 'node', name: 'Node.js' },
  { id: 'git', name: 'Git' }, { id: 'dotnet', name: '.NET' }, { id: 'rust', name: 'Rust' },
];
const statusLabel = { ready: '已检测', missing: '未检测到', error: '检测失败', timeout: '检测超时' };

export function EnvironmentPage({ invoke, openDeveloper }: { invoke: Invoke; openDeveloper: () => void }) {
  const [results, setResults] = useState<Record<string, Environment>>({});
  const [loading, setLoading] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const detect = useCallback(async (id: string) => {
    setLoading(current => [...current.filter(value => value !== id), id]);
    try {
      const result = await invoke<Environment>('detect_environment', { id });
      setResults(current => ({ ...current, [id]: result }));
    } catch (error) {
      setResults(current => ({ ...current, [id]: { id, name: environments.find(item => item.id === id)?.name ?? id, status: 'error', path: null, version: null, message: error instanceof Error ? error.message : String(error) } }));
    } finally { setLoading(current => current.filter(value => value !== id)); }
  }, [invoke]);
  useEffect(() => { environments.forEach(item => { void detect(item.id); }); }, [detect]);
  const visible = environments.filter(item => {
    const result = results[item.id];
    return `${item.name} ${result?.version ?? ''} ${result?.path ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === 'all' || (filter === 'ready' ? result?.status === 'ready' : result && result.status !== 'ready'));
  });
  return <>
    <WorkspaceHeading title="环境监测" description="查看本机运行环境的安装状态、版本和路径。">
      <button className="button" onClick={openDeveloper}>命令检查</button>
      <button className="button primary" disabled={loading.length > 0} onClick={() => environments.forEach(item => void detect(item.id))}>重新检测</button>
    </WorkspaceHeading>
    <div className="actions catalog-tools catalog-filters"><input aria-label="搜索运行环境" placeholder="搜索运行环境" value={query} onChange={event => setQuery(event.target.value)} /><select aria-label="环境状态筛选" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">全部状态</option><option value="ready">已检测</option><option value="missing">未就绪</option></select><span className="skill-muted" role="status">{loading.length ? `正在检测 ${loading.length} 项` : `显示 ${visible.length} 项`}</span></div>
    <div className="catalog-card-view">{visible.map(item => { const result = results[item.id]; const checking = loading.includes(item.id) || !result; return <article className="glass catalog-panel environment-card" key={item.id}>
      <div className="section-header"><h2>{item.name}</h2><span className={`state ${checking ? 'stopping' : result?.status === 'ready' ? 'online' : result?.status === 'error' ? 'failed' : 'missing'}`} role="status"><i />{checking ? '正在检测' : statusLabel[result.status]}</span></div>
      {checking ? <p>正在读取版本和路径…</p> : <>
        {result.version || result.status === 'ready' ? <p>{result.version ?? '版本不可用'}</p> : null}
        {result.path ? <p className="path">{result.path}</p> : null}
        {result.message ? <p>{result.message}</p> : null}
      </>}
      <button className="button" disabled={checking} onClick={() => void detect(item.id)}>重新检测</button>
    </article>; })}</div>{!visible.length ? <p>没有匹配的运行环境。</p> : null}
  </>;
}
