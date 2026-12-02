/** 页面模块共享的数据访问与格式化工具。 */

import { collection, newRecordId, type WorkspaceCore, type WorkspaceRecord } from "../workspace/types";

export interface PageProps {
  page: string;
  setPage: (page: string) => void;
  notify: (message: string) => void;
  quickAction: string | null;
  clearQuickAction: () => void;
}

export const TASK_STATUS_LABELS: Record<string, string> = {
  not_started: "未开始", in_progress: "进行中", blocked: "已阻塞", completed: "已完成",
  cancelled: "已取消", abandoned: "已废弃", archived: "已归档",
};

export const CANDIDATE_STATUS_LABELS: Record<string, string> = {
  pending: "待整理", kept: "已保留", converted: "已转化", archived: "已归档",
};

export const GOAL_STATUS_LABELS: Record<string, string> = {
  active: "进行中", on_hold: "已暂停", completed: "已完成", draft: "草稿", archived: "已归档", cancelled: "已取消",
};

export const CANDIDATE_TYPES: Record<string, string> = {
  memo: "备忘", resource: "资料", idea: "想法", wish: "愿望", lead: "线索", question: "问题",
  decision: "决策", commitment: "承诺", event: "事件", waiting: "等待",
};

export function rows(core: WorkspaceCore | null, key: string): WorkspaceRecord[] {
  return core ? collection(core, key) : [];
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function bool(value: unknown): boolean {
  return value === true;
}

export function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function formatCN(value: unknown): string {
  if (typeof value !== "string" || !value) return "无期限";
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return value;
  return `${Number(match[2])}月${Number(match[3])}日`;
}

export function formatMinutes(value: unknown): string {
  const minutes = num(value);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分钟` : `${hours} 小时`;
}

export function clock( minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

export function makeId(prefix: string): string {
  return newRecordId(prefix);
}

export function updateRecord(
  data: Record<string, unknown>,
  key: string,
  id: string,
  patch: Partial<WorkspaceRecord>,
): void {
  const core = data["rings-data-v171"];
  if (!core || typeof core !== "object") return;
  const list = (core as Record<string, unknown>)[key];
  if (!Array.isArray(list)) return;
  const index = list.findIndex((row) => row && typeof row === "object" && (row as WorkspaceRecord).id === id);
  if (index >= 0) list[index] = { ...(list[index] as WorkspaceRecord), ...patch };
}

export function removeRecord(data: Record<string, unknown>, key: string, id: string): void {
  const core = data["rings-data-v171"];
  if (!core || typeof core !== "object") return;
  const container = core as Record<string, unknown>;
  const list = container[key];
  if (Array.isArray(list)) container[key] = list.filter((row) => !(row && typeof row === "object" && (row as WorkspaceRecord).id === id));
}

export function appendRecord(data: Record<string, unknown>, key: string, record: WorkspaceRecord): void {
  const core = data["rings-data-v171"];
  if (!core || typeof core !== "object") return;
  const container = core as Record<string, unknown>;
  if (!Array.isArray(container[key])) container[key] = [];
  (container[key] as WorkspaceRecord[]).push(record);
}

export function setStoreKey(data: Record<string, unknown>, key: string, value: unknown): void {
  data[key] = value;
}
