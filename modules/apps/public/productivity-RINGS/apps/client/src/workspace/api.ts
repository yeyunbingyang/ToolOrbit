/**
 * 与 script/serve.mjs 提供的本机 API 通信。
 *
 * 服务端要求同源 + x-rings-workspace 头，因此 React 应用必须与 API 由同一个
 * 127.0.0.1 端口提供；请求头在每次调用中显式补齐。
 */

import type {
  AttachmentInfo,
  WorkspaceData,
  WorkspaceResponse,
  WorkspaceSnapshot,
} from "./types";

const WORKSPACE_ROUTE = "/api/workspace";
const IMPORT_BACKUP_ROUTE = "/api/workspace/import-backup";
const ATTACHMENT_ROUTE = "/api/attachments/";
const WORKSPACE_HEADERS = { "x-rings-workspace": "1" };

export class WorkspaceApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "WorkspaceApiError";
    this.status = status;
  }
}

async function parseError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body.error === "string" ? body.error : fallback;
  } catch {
    return fallback;
  }
}

/** 读取当前工作台快照。首次启动时 data 为 null，由界面负责初始化。 */
export async function readWorkspace(): Promise<WorkspaceSnapshot> {
  const response = await fetch(WORKSPACE_ROUTE, { headers: WORKSPACE_HEADERS });
  if (!response.ok) {
    throw new WorkspaceApiError(await parseError(response, "读取本机工作台失败。"), response.status);
  }
  return (await response.json()) as WorkspaceSnapshot;
}

/** 读取最近一次导入前的自动备份。 */
export async function readImportBackup(): Promise<WorkspaceSnapshot> {
  const response = await fetch(IMPORT_BACKUP_ROUTE, { headers: WORKSPACE_HEADERS });
  if (!response.ok) {
    throw new WorkspaceApiError(await parseError(response, "读取导入备份失败。"), response.status);
  }
  return (await response.json()) as WorkspaceSnapshot;
}

/**
 * 写入工作台。revision 必须等于服务端当前版本，否则返回 409；
 * replace=true 时服务端会在覆盖前保存导入前副本。
 */
export async function writeWorkspace(
  revision: number,
  data: WorkspaceData,
  replace = false,
): Promise<number> {
  const response = await fetch(WORKSPACE_ROUTE, {
    method: "PUT",
    headers: {
      ...WORKSPACE_HEADERS,
      "content-type": "application/json",
    },
    body: JSON.stringify({ revision, data, replace }),
  });
  if (!response.ok) {
    throw new WorkspaceApiError(await parseError(response, "保存本机工作台失败。"), response.status);
  }
  const result = (await response.json()) as WorkspaceResponse;
  return result.revision;
}

export function attachmentUrl(id: string): string {
  return `${ATTACHMENT_ROUTE}${encodeURIComponent(id)}`;
}

/** 上传附件。原型使用随机 UUID 作为附件 id。 */
export async function uploadAttachment(id: string, file: Blob): Promise<AttachmentInfo> {
  const response = await fetch(attachmentUrl(id), {
    method: "PUT",
    headers: {
      ...WORKSPACE_HEADERS,
      "content-type": file.type || "application/octet-stream",
    },
    body: file,
  });
  if (!response.ok) {
    throw new WorkspaceApiError(await parseError(response, "附件保存失败。"), response.status);
  }
  return (await response.json()) as AttachmentInfo;
}

export async function deleteAttachment(id: string): Promise<void> {
  const response = await fetch(attachmentUrl(id), {
    method: "DELETE",
    headers: WORKSPACE_HEADERS,
  });
  if (!response.ok) {
    throw new WorkspaceApiError(await parseError(response, "附件删除失败。"), response.status);
  }
}

/** 探测本机服务是否可用，决定使用服务模式还是浏览器演示模式。 */
export async function detectService(): Promise<boolean> {
  try {
    const response = await fetch("/health", { headers: WORKSPACE_HEADERS });
    return response.ok;
  } catch {
    return false;
  }
}
