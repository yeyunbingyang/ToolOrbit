import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

export type TerminalCall = <T>(request: Record<string, unknown>) => Promise<T>;
export type Session = { id: string; target: string; label: string; exitCode: number | null };

export default function PluginTerminal({ call, id }: { call: TerminalCall; id: string }) {
  const element = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    const host = element.current;
    if (!host) return;
    let active = true;
    let timer = 0;
    let offset = 0;
    let input = Promise.resolve<unknown>(null);
    let lastSize = '';
    setStatus('');
    const term = new Terminal({
      cursorBlink: true, convertEol: false, scrollback: 1500, allowProposedApi: false,
      fontFamily: 'Cascadia Mono, Consolas, monospace', theme: { background: '#0b1220', foreground: '#e2edf8' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    term.focus();
    const errorText = (error: unknown) => { if (active) setStatus(String(error)); };
    const observer = new ResizeObserver(() => {
      fit.fit();
      const size = `${term.rows}:${term.cols}`;
      if (size === lastSize) return;
      lastSize = size;
      void call({ action: 'resize', id, rows: term.rows, cols: term.cols }).catch(errorText);
    });
    observer.observe(host);
    const keyboard = term.onData(text => {
      for (const match of text.matchAll(/[\s\S]{1,800}/gu)) {
        input = input.then(() => active ? call({ action: 'input', id, text: match[0] }) : null).catch(errorText);
      }
    });
    async function poll() {
      try {
        const result = await call<{ data: string; offset: number; reset: boolean; exitCode: number | null }>({ action: 'read', id, offset });
        if (!active) return;
        if (result.reset) term.reset();
        if (result.data) term.write(Uint8Array.from(atob(result.data), byte => byte.charCodeAt(0)));
        offset = result.offset;
        if (result.exitCode !== null) {
          setStatus(`会话已退出 · 退出码 ${result.exitCode}`);
          return;
        }
        timer = window.setTimeout(poll, result.data ? 35 : 160);
      } catch (error) { errorText(error); }
    }
    void poll();
    return () => { active = false; window.clearTimeout(timer); observer.disconnect(); keyboard.dispose(); term.dispose(); };
  }, [call, id]);
  return <><div ref={element} className="plugin-terminal" aria-label="插件交互终端" />{status ? <p role="status">{status}</p> : null}</>;
}
