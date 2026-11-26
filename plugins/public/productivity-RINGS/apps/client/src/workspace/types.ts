/**
 * RINGS 工作台数据契约。
 *
 * 这里刻意采用「宽松记录 + 已知字段」的结构：原型的 JSON 数据会随版本演进增加字段，
 * React 端必须原样保留未知字段，否则同源 SQLite 工作台在往返读写时会丢失数据。
 */

/** 与 script/workspace-store.mjs 的 keys 保持一致。 */
export const STORAGE_KEYS = [
  "rings-data-v171",
  "rings-review-v17",
  "rings-event-log-v171",
  "rings-nav-config-v08",
  "rings-app-preferences-v10",
  "rings-planning-v08",
] as const;

export type StorageKey = (typeof STORAGE_KEYS)[number];

/** 原型中所有集合记录都带一个字符串 id。 */
export interface WorkspaceRecord {
  id: string;
  [key: string]: unknown;
}

/** rings-data-v171 的核心结构。未知集合与字段通过索引签名保留。 */
export interface WorkspaceCore {
  tasks: WorkspaceRecord[];
  habits: WorkspaceRecord[];
  candidates: WorkspaceRecord[];
  goals: WorkspaceRecord[];
  plans: WorkspaceRecord[];
  trash?: WorkspaceRecord[];
  directions?: WorkspaceRecord[];
  navConfig?: { sidebar?: NavItem[]; top?: NavItem[] };
  [key: string]: unknown;
}

export interface NavItem extends WorkspaceRecord {
  label: string;
}

/** 完整工作台快照，按存储键分区。 */
export type WorkspaceData = Record<string, unknown>;

export interface WorkspaceSnapshot {
  revision: number;
  data: WorkspaceData;
}

export interface WorkspaceResponse {
  revision: number;
}

export interface AttachmentInfo {
  id: string;
  size?: number;
  deleted?: boolean;
}

/** 备份文件格式，与 workspace-data.js 的 format 字段一致。 */
export interface WorkspaceBackup {
  format: "rings-workspace-backup-v1";
  exportedAt: string;
  data: WorkspaceData;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 从快照中安全取得核心数据区；缺失时返回 null，调用方负责初始化。 */
export function readCore(snapshot: WorkspaceSnapshot | null): WorkspaceCore | null {
  if (!snapshot) return null;
  const core = snapshot.data["rings-data-v171"];
  return isRecord(core) ? (core as unknown as WorkspaceCore) : null;
}

/** 取得核心数据区中的数组集合，缺失时返回空数组（不写入原对象）。 */
export function collection(core: WorkspaceCore, key: string): WorkspaceRecord[] {
  const value = core[key];
  return Array.isArray(value) ? (value as WorkspaceRecord[]) : [];
}

export function recordById(rows: WorkspaceRecord[], id: string): WorkspaceRecord | undefined {
  return rows.find((row) => row.id === id);
}

/** 生成与原型 validId 规则兼容的记录 id。 */
export function newRecordId(prefix = "r"): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}
