/**
 * Link Batch Plugin Board — Plugin Package Manager V1.7
 *
 * Import format: data-only declarative ZIP packages.
 * Executable JS, HTML, remote URLs and arbitrary code are deliberately rejected.
 * Package files are stored as validated metadata in chrome.storage.local.
 */

export const PACKAGE_STORAGE_KEY = "lb.plugin-packages.v1";
export const APP_VERSION = "1.7.0";

const MAX_ARCHIVE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED = 2 * 1024 * 1024;
const MAX_ENTRY_BYTES = 1024 * 1024;
const MAX_FILES = 24;
const MAX_MANIFEST_BYTES = 48 * 1024;
const MAX_README_BYTES = 32 * 1024;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const ALLOWED_CAPABILITIES = new Set([
  "tabs",
  "navigation",
  "browser-automation-api",
  "optional-host-permissions"
]);
const ALLOWED_ACTIONS = new Set([
  "show-message",
  "list-tabs",
  "page-info",
  "find-elements",
  "read-text",
  "fill-element",
  "open-url"
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function utf8(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (_) {
    throw new Error("ZIP 文件名或文本不是有效 UTF-8。");
  }
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function decompressEntry(method, compressed) {
  if (method === 0) return compressed;
  if (method !== 8) throw new Error(`不支持 ZIP 压缩方式：${method}。仅支持 Store / Deflate。`);
  if (typeof DecompressionStream !== "function") {
    throw new Error("当前 Chrome 不支持 ZIP Deflate 解压，请使用 Store（不压缩）格式重新打包。");
  }
  try {
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (error) {
    throw new Error(`ZIP Deflate 解压失败：${error.message || error}`);
  }
}

function normalizeZipPath(name) {
  const normalized = String(name).replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[a-z]:/i.test(normalized)) {
    throw new Error(`ZIP 中包含不安全路径：${name}`);
  }
  const segments = normalized.split("/");
  if (segments.some((segment) => segment === ".." || segment === ".")) {
    throw new Error(`ZIP 中包含路径穿越条目：${name}`);
  }
  return normalized;
}

async function sha256(bytes) {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  // Non-cryptographic fallback is only a display fingerprint, not a signature.
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function compareVersions(left, right) {
  const a = String(left || "").split(".").map(Number);
  const b = String(right || "").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function satisfiesVersion(version, range) {
  const constraint = String(range || "");
  if (constraint.startsWith(">=")) return compareVersions(version, constraint.slice(2)) >= 0;
  return compareVersions(version, constraint) === 0;
}

function requiredCapabilities(action) {
  switch (action.type) {
    case "list-tabs": return ["tabs"];
    case "open-url": return ["tabs"];
    case "page-info":
    case "find-elements":
    case "read-text":
    case "fill-element": return ["browser-automation-api", "optional-host-permissions"];
    default: return [];
  }
}

export function validatePluginManifest(manifest, options = {}) {
  const errors = [];
  const warnings = [];
  const reservedIds = new Set(options.reservedIds || []);
  const allowedTopLevel = new Set([
    "schemaVersion", "id", "name", "version", "description", "author",
    "type", "minAppVersion", "capabilities", "dependencies", "icon",
    "category", "ui", "settings"
  ]);

  if (!isPlainObject(manifest)) return { valid: false, errors: ["plugin.json 必须是 JSON 对象。"], warnings };
  for (const key of Object.keys(manifest)) {
    if (!allowedTopLevel.has(key)) errors.push(`不支持的清单字段：${key}`);
  }

  if (manifest.schemaVersion !== 1) errors.push("schemaVersion 必须为 1。");
  if (!ID_PATTERN.test(String(manifest.id || ""))) errors.push("id 必须为 2–64 位小写字母、数字或连字符。");
  if (reservedIds.has(manifest.id)) errors.push(`插件 ID「${manifest.id}」与系统插件冲突。`);
  if (typeof manifest.name !== "string" || !manifest.name.trim() || manifest.name.length > 80) {
    errors.push("name 必须为 1–80 个字符。");
  }
  if (!VERSION_PATTERN.test(String(manifest.version || ""))) errors.push("version 必须使用 x.y.z 格式，例如 1.0.0。");
  if (typeof manifest.description !== "string" || manifest.description.length > 400) {
    errors.push("description 必须为字符串且不超过 400 个字符。");
  }
  if (manifest.type !== "declarative") errors.push("V1.7 仅支持 type: declarative 的数据型插件包。");
  if (manifest.minAppVersion && !VERSION_PATTERN.test(manifest.minAppVersion)) {
    errors.push("minAppVersion 必须使用 x.y.z 格式。");
  } else if (manifest.minAppVersion && compareVersions(manifest.minAppVersion, APP_VERSION) > 0) {
    errors.push(`该插件要求应用版本 ${manifest.minAppVersion}，当前版本为 ${APP_VERSION}。`);
  }

  const capabilities = Array.isArray(manifest.capabilities) ? manifest.capabilities : [];
  if (!Array.isArray(manifest.capabilities)) errors.push("capabilities 必须为数组。");
  for (const capability of capabilities) {
    if (!ALLOWED_CAPABILITIES.has(capability)) errors.push(`不支持的能力声明：${capability}`);
  }

  if (manifest.dependencies !== undefined) {
    if (!isPlainObject(manifest.dependencies) || Object.keys(manifest.dependencies).length > 10) {
      errors.push("dependencies 必须是最多 10 项的对象。");
    } else {
      for (const [id, range] of Object.entries(manifest.dependencies)) {
        if (!ID_PATTERN.test(id) || id === manifest.id) errors.push(`依赖 ID 无效：${id}`);
        if (typeof range !== "string" || !(VERSION_PATTERN.test(range) || /^>=\d+\.\d+\.\d+$/.test(range))) {
          errors.push(`依赖 ${id} 的版本范围仅支持精确版本或 >=x.y.z。`);
        }
      }
    }
  }

  if (!isPlainObject(manifest.ui)) {
    errors.push("ui 必须是对象。");
  } else {
    if (typeof manifest.ui.title !== "string" || !manifest.ui.title.trim() || manifest.ui.title.length > 80) {
      errors.push("ui.title 必须为 1–80 个字符。");
    }
    if (manifest.ui.description !== undefined &&
        (typeof manifest.ui.description !== "string" || manifest.ui.description.length > 300)) {
      errors.push("ui.description 必须是不超过 300 个字符的字符串。");
    }
    if (!Array.isArray(manifest.ui.sections) || manifest.ui.sections.length > 30) {
      errors.push("ui.sections 必须为最多 30 项的数组。");
    } else {
      const fieldIds = new Set();
      for (let index = 0; index < manifest.ui.sections.length; index++) {
        const section = manifest.ui.sections[index];
        if (!isPlainObject(section)) {
          errors.push(`ui.sections[${index}] 必须是对象。`);
          continue;
        }
        if (!["text", "input", "output", "button"].includes(section.type)) {
          errors.push(`ui.sections[${index}] 的 type 不受支持。`);
          continue;
        }
        if (section.type === "text") {
          if (typeof section.text !== "string" || section.text.length > 2000) {
            errors.push(`文本区块 ${index + 1} 的 text 必须是不超过 2000 字符的字符串。`);
          }
        } else if (section.type === "input" || section.type === "output") {
          if (!/^[a-z][a-z0-9_-]{0,39}$/.test(String(section.id || ""))) {
            errors.push(`区块 ${index + 1} 的 id 无效。`);
          } else if (fieldIds.has(section.id)) {
            errors.push(`重复的 UI 字段 ID：${section.id}`);
          } else {
            fieldIds.add(section.id);
          }
          if (section.label !== undefined &&
              (typeof section.label !== "string" || section.label.length > 80)) {
            errors.push(`区块 ${index + 1} 的 label 无效。`);
          }
          if (section.type === "input" && section.placeholder !== undefined &&
              (typeof section.placeholder !== "string" || section.placeholder.length > 160)) {
            errors.push(`输入区块 ${section.id} 的 placeholder 无效。`);
          }
          if (section.type === "input" && section.defaultValue !== undefined &&
              (typeof section.defaultValue !== "string" || section.defaultValue.length > 2000)) {
            errors.push(`输入区块 ${section.id} 的 defaultValue 无效。`);
          }
        } else if (section.type === "button") {
          if (typeof section.label !== "string" || !section.label.trim() || section.label.length > 80) {
            errors.push(`按钮区块 ${index + 1} 的 label 无效。`);
          }
          if (!isPlainObject(section.action) || !ALLOWED_ACTIONS.has(section.action.type)) {
            errors.push(`按钮「${section.label || index + 1}」的 action 不受支持。`);
            continue;
          }
          for (const capability of requiredCapabilities(section.action)) {
            if (!capabilities.includes(capability)) {
              errors.push(`动作 ${section.action.type} 需要声明能力：${capability}`);
            }
          }
          if (["find-elements", "read-text", "fill-element"].includes(section.action.type)) {
            if (section.action.selector !== undefined &&
                (typeof section.action.selector !== "string" || section.action.selector.length > 300)) {
              errors.push(`动作 ${section.action.type} 的 selector 最多 300 个字符。`);
            }
            const hasSelector = typeof section.action.selector === "string" && section.action.selector.trim();
            const hasSelectorField = typeof section.action.selectorFrom === "string" && fieldIds.has(section.action.selectorFrom);
            if (!hasSelector && !hasSelectorField) {
              errors.push(`动作 ${section.action.type} 必须提供 selector 或先定义 selectorFrom 输入字段。`);
            }
          }
          if (section.action.type === "fill-element") {
            if (section.action.value !== undefined &&
                (typeof section.action.value !== "string" || section.action.value.length > 2000)) {
              errors.push("fill-element 的 value 最多 2000 个字符。");
            }
            const hasValue = typeof section.action.value === "string";
            const hasValueField = typeof section.action.valueFrom === "string" && fieldIds.has(section.action.valueFrom);
            if (!hasValue && !hasValueField) {
              errors.push("fill-element 必须提供 value 或先定义 valueFrom 输入字段。");
            }
          }
          if (section.action.type === "open-url" &&
              (typeof section.action.url !== "string" || section.action.url.length > 2048 ||
               !/^https?:\/\//i.test(section.action.url))) {
            errors.push("open-url 必须提供不超过 2048 字符的 HTTP / HTTPS URL。");
          }
          if (section.action.type === "show-message" &&
              (section.action.message !== undefined &&
               (typeof section.action.message !== "string" || section.action.message.length > 1000))) {
            errors.push("show-message 的 message 必须是不超过 1000 字符的字符串。");
          }
          const allowedActionKeys = new Set([
            "type", "selector", "selectorFrom", "value", "valueFrom",
            "outputId", "limit", "url", "message"
          ]);
          for (const key of Object.keys(section.action)) {
            if (!allowedActionKeys.has(key)) errors.push(`动作 ${section.action.type} 包含不支持字段：${key}`);
          }
          if (section.action.outputId && !fieldIds.has(section.action.outputId)) {
            warnings.push(`动作输出目标 ${section.action.outputId} 尚未在前面定义；将使用按钮下方的默认结果区。`);
          }
        }
      }
    }
  }

  if (manifest.settings !== undefined && !isPlainObject(manifest.settings)) {
    errors.push("settings 必须为 JSON 对象。");
  }
  if (manifest.settings && JSON.stringify(manifest.settings).length > 12000) {
    errors.push("settings 默认值过大。");
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateDependencyGraph(records, candidateManifest) {
  const graph = new Map();
  for (const record of records || []) {
    const manifest = record?.current?.manifest || record?.manifest;
    if (manifest?.id) graph.set(manifest.id, Object.keys(manifest.dependencies || {}));
  }
  graph.set(candidateManifest.id, Object.keys(candidateManifest.dependencies || {}));
  const visiting = new Set();
  const visited = new Set();
  const visit = (id) => {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const dependency of graph.get(id) || []) {
      if (graph.has(dependency) && !visit(dependency)) return false;
    }
    visiting.delete(id);
    visited.add(id);
    return true;
  };
  for (const id of graph.keys()) {
    if (!visit(id)) return { valid: false, error: `检测到插件依赖循环，涉及 ${id}。` };
  }
  return { valid: true, error: "" };
}

export async function parsePluginZip(file) {
  if (!file || typeof file.arrayBuffer !== "function") throw new Error("请选择 ZIP 插件包。");
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error("插件 ZIP 最大为 4 MB。");
  const archive = new Uint8Array(await file.arrayBuffer());
  if (archive.length > MAX_ARCHIVE_BYTES) throw new Error("插件 ZIP 最大为 4 MB。");
  if (archive.length < 22) throw new Error("文件不是有效的 ZIP 压缩包。");
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const eocdSignature = 0x06054b50;
  const minOffset = Math.max(0, archive.length - 65557);
  let eocd = -1;
  for (let offset = archive.length - 22; offset >= minOffset; offset--) {
    if (view.getUint32(offset, true) === eocdSignature) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === archive.length) { eocd = offset; break; }
    }
  }
  if (eocd < 0) throw new Error("找不到 ZIP 中央目录，文件可能损坏。");

  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const entriesOnDisk = view.getUint16(eocd + 8, true);
  const entryCount = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  if (disk !== 0 || centralDisk !== 0 || entriesOnDisk !== entryCount) {
    throw new Error("不支持分卷 ZIP。");
  }
  if (entryCount > MAX_FILES) throw new Error(`插件包最多允许 ${MAX_FILES} 个文件。`);
  if (centralOffset + centralSize > eocd) throw new Error("ZIP 中央目录偏移无效。");

  const entries = [];
  let cursor = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < entryCount; index++) {
    if (cursor + 46 > archive.length || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("ZIP 中央目录条目损坏。");
    }
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + 46;
    const next = nameStart + nameLength + extraLength + commentLength;
    if (next > archive.length) throw new Error("ZIP 文件名长度超出范围。");
    const name = normalizeZipPath(utf8(archive.slice(nameStart, nameStart + nameLength)));
    cursor = next;

    if (name.endsWith("/")) continue;
    if (flags & 0x0001) throw new Error(`ZIP 条目已加密：${name}`);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error("暂不支持 ZIP64 格式，请使用普通 ZIP。");
    }
    if (uncompressedSize > MAX_ENTRY_BYTES) throw new Error(`文件 ${name} 超过单文件 1 MB 限制。`);
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) throw new Error("插件包解压后总大小不能超过 2 MB。");
    entries.push({ name, method, crc, compressedSize, uncompressedSize, localOffset });
  }

  if (!entries.length) throw new Error("ZIP 中没有可读取的文件。");
  const names = entries.map((entry) => entry.name);
  if (new Set(names).size !== names.length) throw new Error("ZIP 中存在重名文件。");

  let prefix = "";
  if (!names.includes("plugin.json")) {
    const firstSegments = [...new Set(names.map((name) => name.split("/")[0]))];
    if (firstSegments.length === 1 && names.every((name) => name.includes("/"))) {
      prefix = `${firstSegments[0]}/`;
    }
  }

  const extracted = new Map();
  for (const entry of entries) {
    const name = prefix && entry.name.startsWith(prefix) ? entry.name.slice(prefix.length) : entry.name;
    if (!["plugin.json", "README.md"].includes(name)) {
      throw new Error(`插件包只允许 plugin.json 和 README.md，发现不支持的文件：${entry.name}`);
    }
    if (name.includes("/")) throw new Error(`不支持嵌套文件：${entry.name}`);

    const local = entry.localOffset;
    if (local + 30 > archive.length || view.getUint32(local, true) !== 0x04034b50) {
      throw new Error(`ZIP 本地文件头损坏：${entry.name}`);
    }
    const localNameLength = view.getUint16(local + 26, true);
    const localExtraLength = view.getUint16(local + 28, true);
    const localName = utf8(archive.slice(local + 30, local + 30 + localNameLength));
    if (normalizeZipPath(localName) !== entry.name) throw new Error(`ZIP 本地文件名与中央目录不一致：${entry.name}`);
    const dataStart = local + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > centralOffset || dataEnd > archive.length) throw new Error(`ZIP 数据越界：${entry.name}`);
    const compressed = archive.slice(dataStart, dataEnd);
    const uncompressed = await decompressEntry(entry.method, compressed);
    if (uncompressed.length !== entry.uncompressedSize) throw new Error(`文件大小校验失败：${entry.name}`);
    if (crc32(uncompressed) !== entry.crc) throw new Error(`CRC32 校验失败：${entry.name}`);
    if (name === "plugin.json" && uncompressed.length > MAX_MANIFEST_BYTES) throw new Error("plugin.json 不能超过 48 KB。");
    if (name === "README.md" && uncompressed.length > MAX_README_BYTES) throw new Error("README.md 不能超过 32 KB。");
    extracted.set(name, uncompressed);
  }

  if (!extracted.has("plugin.json")) throw new Error("插件包缺少根目录 plugin.json。");
  let manifest;
  try { manifest = JSON.parse(utf8(extracted.get("plugin.json"))); }
  catch (error) { throw new Error(`plugin.json 解析失败：${error.message}`); }
  const readme = extracted.has("README.md") ? utf8(extracted.get("README.md")) : "";
  return {
    manifest,
    readme,
    packageHash: await sha256(archive),
    archiveBytes: archive.length
  };
}

export class PluginPackageManager {
  constructor(storageArea) {
    if (!storageArea?.get || !storageArea?.set) throw new Error("PluginPackageManager 需要 Chrome storage.local。");
    this.storage = storageArea;
  }

  async readAll() {
    const result = await this.storage.get(PACKAGE_STORAGE_KEY);
    const value = result?.[PACKAGE_STORAGE_KEY];
    return isPlainObject(value) ? value : {};
  }

  async list() {
    const all = await this.readAll();
    return Object.values(all).filter((record) => record?.current?.manifest?.id)
      .sort((a, b) => a.current.manifest.name.localeCompare(b.current.manifest.name, "zh-CN"));
  }

  async get(id) {
    const all = await this.readAll();
    return all[id] || null;
  }

  async install(parsedPackage) {
    const manifest = parsedPackage?.manifest;
    const validation = validatePluginManifest(manifest);
    if (!validation.valid) throw new Error(validation.errors.join("\n"));
    const all = await this.readAll();
    const existing = all[manifest.id];
    if (existing && compareVersions(manifest.version, existing.current.manifest.version) <= 0) {
      throw new Error(`已安装版本为 ${existing.current.manifest.version}，新包必须使用更高版本。`);
    }
    const current = {
      manifest,
      readme: String(parsedPackage.readme || ""),
      packageHash: String(parsedPackage.packageHash || ""),
      archiveBytes: Number(parsedPackage.archiveBytes) || 0,
      installedAt: Date.now()
    };
    const history = existing
      ? [existing.current, ...(existing.history || [])].slice(0, 5)
      : [];
    all[manifest.id] = { current, history };
    await this.storage.set({ [PACKAGE_STORAGE_KEY]: all });
    return all[manifest.id];
  }

  async rollback(id) {
    const all = await this.readAll();
    const record = all[id];
    if (!record?.history?.length) throw new Error("没有可回滚的历史版本。");
    const [target, ...remaining] = record.history;
    const previous = record.current;
    record.current = { ...target, installedAt: Date.now() };
    record.history = [previous, ...remaining].slice(0, 5);
    all[id] = record;
    await this.storage.set({ [PACKAGE_STORAGE_KEY]: all });
    return record;
  }

  async remove(id) {
    const all = await this.readAll();
    if (!all[id]) return false;
    delete all[id];
    await this.storage.set({ [PACKAGE_STORAGE_KEY]: all });
    return true;
  }

  async restore(id, record) {
    const all = await this.readAll();
    if (record) all[id] = record;
    else delete all[id];
    await this.storage.set({ [PACKAGE_STORAGE_KEY]: all });
  }
}

async function ensurePageAccess(context) {
  if (typeof context.api.getActiveTab !== "function") {
    throw new Error("该插件未声明 browser-automation-api 能力。");
  }
  const tab = await context.api.getActiveTab();
  if (!/^https?:\/\//i.test(tab.url || "")) throw new Error("当前标签页不是可访问的 HTTP / HTTPS 网页。");
  const granted = await context.permissions.hasHost(tab.url);
  if (!granted) {
    const approved = await context.permissions.requestHost(tab.url);
    if (!approved) throw new Error("用户未授予当前网站访问权限。");
  }
  return tab;
}

export function createDeclarativePluginDefinition(manifest) {
  const definition = {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    icon: manifest.icon || "◇",
    category: manifest.category || "installed",
    capabilities: [...(manifest.capabilities || [])],
    dependencies: { ...(manifest.dependencies || {}) },
    declarative: true,

    async onActivate(context) {
      const settings = await context.storage.get("settings", { ...(manifest.settings || {}) });
      const values = { ...(isPlainObject(settings) ? settings : {}) };
      const outputs = new Map();
      const root = document.createElement("div");
      root.className = "dpm-plugin-view";

      const writeOutput = (id, value) => {
        const node = outputs.get(id);
        const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
        if (node) node.textContent = text;
        else context.logger.info("插件动作完成", { output: text.slice(0, 1000) });
      };

      const readField = (id) => String(values[id] ?? "");
      const readSelector = (action) => {
        const selector = String(action.selector || readField(action.selectorFrom) || "").trim();
        if (!selector) throw new Error("请填写 CSS 选择器。");
        if (selector.length > 300) throw new Error("CSS 选择器不能超过 300 个字符。");
        return selector;
      };

      const runAction = async (action) => {
        switch (action.type) {
          case "show-message":
            return { message: String(action.message || "操作完成。") };
          case "list-tabs":
            return await context.api.getTabs();
          case "open-url":
            return await context.api.openTab(action.url, true);
          case "page-info": {
            const tab = await ensurePageAccess(context);
            return await context.api.getPageInfo(tab.id);
          }
          case "find-elements": {
            const tab = await ensurePageAccess(context);
            const selector = readSelector(action);
            return await context.api.findElements(tab.id, selector, Math.max(1, Math.min(50, Number(action.limit) || 20)));
          }
          case "read-text": {
            const tab = await ensurePageAccess(context);
            const selector = readSelector(action);
            return await context.api.readText(tab.id, selector);
          }
          case "fill-element": {
            const tab = await ensurePageAccess(context);
            const selector = readSelector(action);
            const value = action.value !== undefined ? action.value : readField(action.valueFrom);
            if (String(value).length > 2000) throw new Error("填写内容不能超过 2000 个字符。");
            if (!window.confirm(`确认将内容填写到网页元素？\n\n${selector}\n\n请核对目标输入框。`)) {
              throw new Error("用户取消了填写操作。");
            }
            return await context.api.fillElement(tab.id, selector, value, "replace");
          }
          default:
            throw new Error(`不支持的声明式动作：${action.type}`);
        }
      };

      const makeField = (section) => {
        const wrap = document.createElement("label");
        wrap.className = "dpm-field";
        const label = document.createElement("span");
        label.textContent = section.label || section.id;
        const field = section.multiline
          ? document.createElement("textarea")
          : document.createElement("input");
        field.className = "dpm-input";
        field.value = String(values[section.id] ?? section.defaultValue ?? "");
        values[section.id] = field.value;
        field.placeholder = section.placeholder || "";
        field.maxLength = 2000;
        field.addEventListener("change", async () => {
          values[section.id] = field.value;
          await context.storage.set("settings", values);
        });
        wrap.append(label, field);
        return wrap;
      };

      for (const section of manifest.ui.sections) {
        if (section.type === "text") {
          const card = document.createElement("section");
          card.className = "dpm-text-card";
          if (section.title) {
            const heading = document.createElement("h3");
            heading.textContent = section.title;
            card.appendChild(heading);
          }
          const paragraph = document.createElement("p");
          paragraph.textContent = section.text;
          card.appendChild(paragraph);
          root.appendChild(card);
        } else if (section.type === "input") {
          root.appendChild(makeField(section));
        } else if (section.type === "output") {
          const wrap = document.createElement("section");
          wrap.className = "dpm-output-wrap";
          const label = document.createElement("h3");
          label.textContent = section.label || "执行结果";
          const output = document.createElement("pre");
          output.className = "dpm-output";
          output.textContent = "等待操作……";
          outputs.set(section.id, output);
          wrap.append(label, output);
          root.appendChild(wrap);
        } else if (section.type === "button") {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "primary-button dpm-action-button";
          button.textContent = section.label;
          const result = document.createElement("pre");
          result.className = "dpm-output dpm-action-result";
          result.textContent = "尚未执行。";
          const handler = async () => {
            button.disabled = true;
            result.textContent = "正在执行……";
            try {
              const value = await runAction(section.action);
              writeOutput(section.action.outputId, value);
              if (!section.action.outputId || !outputs.has(section.action.outputId)) {
                result.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
              }
              context.logger.info(`执行动作：${section.action.type}`);
            } catch (error) {
              result.textContent = `执行失败：${error.message || error}`;
              context.logger.error(`动作失败：${section.action.type}`, error.message || String(error));
            } finally {
              button.disabled = false;
            }
          };
          button.addEventListener("click", handler);
          context.lifecycle.onDispose(() => button.removeEventListener("click", handler));
          root.appendChild(button);
          if (!section.action.outputId || !outputs.has(section.action.outputId)) {
            root.appendChild(result);
          }
        }
      }

      context.ui.setTitle(manifest.ui.title, manifest.ui.description || manifest.description);
      context.ui.mount(root);
      context.logger.info("声明式插件已挂载", { version: manifest.version });
    },

    async onDeactivate(context, reason) {
      context.logger.info("声明式插件已停止", { reason });
    },

    async onMessage(message) {
      if (message.action === "ping") return { ok: true, plugin: manifest.id, pong: true };
      throw new Error(`不支持的消息操作：${message.action}`);
    }
  };
  return definition;
}
