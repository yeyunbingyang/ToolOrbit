import { useEffect, useState, type FormEvent } from 'react';
import type { Invoke } from './catalog';
import { privacyToken, setPrivacyToken } from './privacy-session';

type Status = { configured: boolean; minutes: number };

export function PrivacySettings({ invoke }: { invoke: Invoke }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [oldPassword, setOldPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlocked, setUnlocked] = useState(Boolean(privacyToken()));
  useEffect(() => {
    const changed = () => setUnlocked(Boolean(privacyToken()));
    window.addEventListener('privacy-session-change', changed);
    return () => window.removeEventListener('privacy-session-change', changed);
  }, []);
  useEffect(() => {
    let active = true;
    void invoke<Status>('privacy', { action: { action: 'status', token: null } }).then(value => {
      if (active) { setStatus(value); setMinutes(value.minutes); }
    }).catch(error => { if (active) setMessage(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; };
  }, [invoke]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (password !== confirmation) { setMessage('两次输入的密码不一致。'); return; }
    setBusy(true); setMessage('');
    try {
      await invoke('privacy', { action: { action: 'configure', old_password: status?.configured ? oldPassword : null, password, minutes } });
      setPrivacyToken(null);
      setStatus({ configured: true, minutes });
      setOldPassword(''); setPassword(''); setConfirmation('');
      setMessage('密码设置已保存。');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  async function unlock(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const result = await invoke<{ token: string }>('privacy', { action: { action: 'unlock', password: unlockPassword } });
      setPrivacyToken(result.token); setUnlockPassword(''); setMessage('当前会话已解锁。');
    } catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  async function lock() {
    setBusy(true); setMessage('');
    try { await invoke('privacy', { action: { action: 'lock' } }); setPrivacyToken(null); setMessage('隐私空间已锁定。'); }
    catch (error) { setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  return <section className="glass catalog-panel catalog-form">
    <h2>隐私空间</h2>
    <p>管理隐私空间密码和当前会话。</p>
    {status?.configured ? unlocked ? <div className="actions"><span>当前会话已解锁</span><button type="button" className="button" disabled={busy} onClick={() => void lock()}>快速锁定</button></div> : <form className="catalog-form" onSubmit={event => void unlock(event)}><label>解锁密码<input type="password" autoComplete="current-password" required value={unlockPassword} onChange={event => setUnlockPassword(event.target.value)} /></label><div className="actions"><button className="button" disabled={busy}>解锁</button></div></form> : null}
    <form className="catalog-form privacy-form" onSubmit={event => void save(event)}>
    {status?.configured ? <label>当前密码<input type="password" autoComplete="current-password" required value={oldPassword} onChange={event => setOldPassword(event.target.value)} /></label> : null}
    <label>{status?.configured ? '新密码' : '设置密码'}<input type="password" autoComplete="new-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
    <label>确认密码<input type="password" autoComplete="new-password" required value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>
    <label>解锁有效时间<select value={minutes} onChange={event => setMinutes(Number(event.target.value))}><option value={5}>5 分钟</option><option value={15}>15 分钟</option><option value={30}>30 分钟</option><option value={60}>1 小时</option></select></label>
    <div className="actions"><button className="button primary" disabled={!status || busy}>保存设置</button></div>
    </form>
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
