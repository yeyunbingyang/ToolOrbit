/** 原型通用 UI 组件：弹窗、提示、图标、空状态。 */

import { useEffect, useState, type ReactNode } from "react";

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    home: "M3 11.5 12 4l9 7.5M5 10v10h14V10M9 20v-6h6v6",
    candidate: "M5 4h11l3 3v13H5zM8 9h8M8 13h8M8 17h5",
    planning: "M4 20V8m5 12V4m5 16v-9m5 9V7",
    execution: "M9 11l2 2 4-4M4 12a8 8 0 1 0 16 0 8 8 0 0 0-16 0",
    review: "M4 19V9m5 10V5m5 14v-7m5 7V8",
    settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 13.5a7.6 7.6 0 0 0 0-3l2-1.5-2-3.4-2.4 1a7.5 7.5 0 0 0-2.6-1.5L13.6 2h-3.2L10 5.1A7.5 7.5 0 0 0 7.4 6.6l-2.4-1-2 3.4 2 1.5a7.6 7.6 0 0 0 0 3l-2 1.5 2 3.4 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 3.1h3.2l.4-3.1a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.4z",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6m4-6v6",
    search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4",
    plus: "M12 5v14M5 12h14",
    close: "M6 6l12 12M18 6 6 18",
    check: "M5 13l4 4L19 7",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2",
    calendar: "M5 5h14v15H5zM8 3v4m8-4v4M5 10h14",
    flag: "M5 21V4m0 0h11l-2 4 2 4H5",
    chevronLeft: "M15 5l-7 7 7 7",
    chevronRight: "M9 5l7 7-7 7",
    edit: "M4 20h4L20 8l-4-4L4 16zM14 6l4 4",
    download: "M12 3v12m-4-4 4 4 4-4M4 19h16",
    upload: "M12 16V4m-4 4 4-4 4 4M4 19h16",
    target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8m0-3a1 1 0 1 0 0-2 1 1 0 0 0 0 2",
    habit: "M4 12h4l2-6 4 12 2-6h4",
    event: "M12 3v18M3 12h18",
    focus: "M8 3H5v5m11-5h3v5M8 21H5v-5m11 5h3v-5M9 12h6",
    help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M9.5 9a2.5 2.5 0 1 1 4 2c-1 .8-1.5 1.2-1.5 2.5M12 17h.01",
    chart: "M4 20V4m0 16h16M8 16v-5m4 5V8m4 8v-3",
  };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"
      style={{ stroke: "currentColor", fill: "none", strokeWidth: 1.7, flex: "none" }}>
      <path d={paths[name] ?? paths.candidate} />
    </svg>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty-state">{children}</div>;
}

export interface ModalProps {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  wide?: boolean;
}

export function Modal({ title, children, footer, onClose, wide }: ModalProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭"><Icon name="close" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => { setVisible(false); onDone(); }, 3200);
    return () => window.clearTimeout(timer);
  }, [message, onDone]);
  if (!visible) return null;
  return <div className="toast" role="status">{message}</div>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

export function StatusChip({ label, tone }: { label: string; tone?: string }) {
  return <span className={`status-chip ${tone ?? ""}`}>{label}</span>;
}
