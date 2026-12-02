/**
 * 工作台状态容器：负责载入、保存、冲突处理与备份导入导出。
 *
 * 所有业务组件都通过 useWorkspace() 读写同一份快照，保证与 HTML 原型一样，
 * 任意页面的修改立即落到同一份本机数据。
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  WorkspaceApiError,
  readWorkspace,
  writeWorkspace,
} from "./api";
import {
  STORAGE_KEYS,
  isRecord,
  type WorkspaceBackup,
  type WorkspaceCore,
  type WorkspaceData,
  type WorkspaceSnapshot,
} from "./types";

/** 与原型 ringsStorage 的默认空工作台保持一致。 */
export function emptyWorkspaceData(): WorkspaceData {
  const core: WorkspaceCore = {
    tasks: [],
    habits: [],
    candidates: [],
    goals: [],
    plans: [],
    trash: [],
    directions: [],
  };
  // 原型首启只写入核心键，其他分区由对应功能首次使用时创建。
  return { [STORAGE_KEYS[0]]: core };
}

function cloneData(data: WorkspaceData): WorkspaceData {
  return structuredClone(data);
}

function download(name: string, contents: string, type: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export interface WorkspaceContextValue {
  snapshot: WorkspaceSnapshot | null;
  loading: boolean;
  saving: boolean;
  error: string;
  revision: number;
  /** 服务端尚无工作台数据，需要用户选择空白初始化或导入旧记录。 */
  needsInit: boolean;
  /** 建立首个工作台快照（revision 固定为 0）。 */
  initialize: (data: WorkspaceData) => Promise<boolean>;
  /** 修改工作台数据并立即保存；失败时回滚并暴露错误。 */
  update: (mutator: (data: WorkspaceData) => void) => Promise<boolean>;
  /** 用完整备份覆盖当前工作台，并让服务端保留导入前副本。 */
  restore: (backup: WorkspaceBackup) => Promise<boolean>;
  /** 导出完整工作台备份文件。 */
  exportBackup: () => void;
  /** 重新从本机数据库读取，用于冲突后恢复。 */
  reload: () => Promise<void>;
  /** 清除当前提示。 */
  clearError: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [needsInit, setNeedsInit] = useState(false);
  const revisionRef = useRef(0);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const next = await readWorkspace();
      revisionRef.current = next.revision;
      setNeedsInit(!next.data);
      setSnapshot(next.data ? next : { revision: next.revision, data: emptyWorkspaceData() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "载入工作台失败。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const update = useCallback(async (mutator: (data: WorkspaceData) => void) => {
    const current = snapshot ?? { revision: revisionRef.current, data: emptyWorkspaceData() };
    const nextData = cloneData(current.data);
    mutator(nextData);
    setSaving(true);
    setError("");
    try {
      const revision = await writeWorkspace(current.revision, nextData);
      revisionRef.current = revision;
      setSnapshot({ revision, data: nextData });
      return true;
    } catch (cause) {
      if (cause instanceof WorkspaceApiError && cause.status === 409) {
        setError("另一窗口已更新工作台。请先导出当前副本，再重新载入。");
      } else {
        setError(cause instanceof Error ? cause.message : "保存失败，请重试。");
      }
      return false;
    } finally {
      setSaving(false);
    }
  }, [snapshot]);

  const initialize = useCallback(async (data: WorkspaceData) => {
    setSaving(true);
    setError("");
    try {
      const revision = await writeWorkspace(0, data);
      revisionRef.current = revision;
      setSnapshot({ revision, data });
      setNeedsInit(false);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "初始化失败，请重试。");
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const restore = useCallback(async (backup: WorkspaceBackup) => {
    setSaving(true);
    setError("");
    try {
      const revision = await writeWorkspace(revisionRef.current, backup.data, true);
      revisionRef.current = revision;
      setSnapshot({ revision, data: backup.data });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "导入失败，请重试。");
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const exportBackup = useCallback(() => {
    if (!snapshot) return;
    const complete = Object.fromEntries(STORAGE_KEYS.map((key) => [key, snapshot.data[key] ?? null]));
    const payload: WorkspaceBackup = {
      format: "rings-workspace-backup-v1",
      exportedAt: new Date().toISOString(),
      data: complete,
    };
    download("RINGS-工作台备份.json", JSON.stringify(payload), "application/json");
  }, [snapshot]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      snapshot,
      loading,
      saving,
      error,
      revision: revisionRef.current,
      needsInit,
      initialize,
      update,
      restore,
      exportBackup,
      reload,
      clearError: () => setError(""),
    }),
    [snapshot, loading, saving, error, needsInit, initialize, update, restore, exportBackup, reload],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace 必须在 WorkspaceProvider 内使用。");
  return value;
}

/** 备份文件校验，与 workspace-data.js 的 parseBackup 规则对齐。 */
export function parseWorkspaceBackup(text: string): WorkspaceBackup {
  const incoming: unknown = JSON.parse(text);
  if (!isRecord(incoming) || incoming.format !== "rings-workspace-backup-v1" || !isRecord(incoming.data)) {
    throw new Error("备份格式无效。");
  }
  const data = incoming.data;
  const core = data["rings-data-v171"];
  if (!isRecord(core) || !["tasks", "habits", "candidates", "goals", "plans"].every((key) => Array.isArray(core[key]))) {
    throw new Error("备份缺少必要的数据区块。");
  }
  return {
    format: "rings-workspace-backup-v1",
    exportedAt: typeof incoming.exportedAt === "string" ? incoming.exportedAt : new Date().toISOString(),
    data,
  };
}
