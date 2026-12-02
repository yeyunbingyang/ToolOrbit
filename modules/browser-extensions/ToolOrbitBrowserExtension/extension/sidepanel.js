import { pluginRegistry, getPlugin } from "./plugins/registry.js";
import { BrowserAutomationAPI } from "./core/browser-automation-api.js";
import { PluginRuntime } from "./core/plugin-runtime.js";
import { PluginPackageManager, parsePluginZip, validatePluginManifest, validateDependencyGraph, createDeclarativePluginDefinition, compareVersions, satisfiesVersion } from "./core/plugin-package-manager.js";
import { builtinPlugins } from "./plugins/builtin/index.js";
import { parseAndGroup, paginate } from "./plugins/ed2k-batch.js";

const $ = (id) => document.getElementById(id);

 
// Impeccable animate: shared primary-button feedback for mouse, touch and keyboard.
// The pressed fill is released immediately; the two ripple rings finish independently.
const PRIMARY_BUTTON_SELECTOR = "button.primary-button";
let activePrimaryButton = null;
let activePointerId = null;

function resolvePrimaryButton(target) {
  const element = target instanceof Element ? target : target?.parentElement;
  return element?.closest(PRIMARY_BUTTON_SELECTOR) || null;
}

function startPrimaryButtonFeedback(button) {
  if (!button || button.disabled) return;
  if (activePrimaryButton && activePrimaryButton !== button) {
    activePrimaryButton.classList.remove("is-pressed");
  }
  activePrimaryButton = button;
  button.classList.add("is-pressed");
  if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    button.classList.remove("is-rippling");
    void button.offsetWidth;
    button.classList.add("is-rippling");
  }
}

function releasePrimaryButtonFeedback(button = activePrimaryButton) {
  if (!button) return;
  button.classList.remove("is-pressed");
  if (activePrimaryButton === button) activePrimaryButton = null;
}

document.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
  const button = resolvePrimaryButton(event.target);
  if (!button) return;
  activePointerId = event.pointerId;
  startPrimaryButtonFeedback(button);
}, true);

document.addEventListener("pointerup", (event) => {
  if (activePointerId !== event.pointerId) return;
  releasePrimaryButtonFeedback();
  activePointerId = null;
}, true);

document.addEventListener("pointercancel", (event) => {
  if (activePointerId !== event.pointerId) return;
  releasePrimaryButtonFeedback();
  activePointerId = null;
}, true);

document.addEventListener("pointerleave", (event) => {
  if (event.target === activePrimaryButton) releasePrimaryButtonFeedback();
}, true);

document.addEventListener("lostpointercapture", (event) => {
  if (event.target === activePrimaryButton) {
    releasePrimaryButtonFeedback();
    activePointerId = null;
  }
}, true);

document.addEventListener("keydown", (event) => {
  if (event.repeat || (event.key !== " " && event.key !== "Enter")) return;
  const button = resolvePrimaryButton(event.target);
  if (button) startPrimaryButtonFeedback(button);
}, true);

document.addEventListener("keyup", (event) => {
  if (event.key !== " " && event.key !== "Enter") return;
  if (event.target === activePrimaryButton) releasePrimaryButtonFeedback();
}, true);

document.addEventListener("blur", (event) => {
  if (event.target === activePrimaryButton) releasePrimaryButtonFeedback();
}, true);

window.addEventListener("blur", () => {
  releasePrimaryButtonFeedback();
  activePointerId = null;
});

document.addEventListener("animationend", (event) => {
  if (event.target instanceof HTMLButtonElement
    && event.target.matches(PRIMARY_BUTTON_SELECTOR)
    && event.pseudoElement === "::after"
    && event.animationName === "toolorbit-button-ripple-press") {
    event.target.classList.remove("is-rippling");
  }
}, true);

const browserAutomation = new BrowserAutomationAPI(chrome);
const packageManager = new PluginPackageManager(chrome.storage.local);
const packageState = { installed: [], pending: null };
// Shared entry point for all current and future plugin modules.
window.LinkBatchAutomation = browserAutomation;
const state = {
  activePlugin: null,
  items: [],
  categories: [],
  selectedCategory: "__all__",
  filteredItems: [],
  pageIndex: 0,
  batchSize: 100,
  targetTabId: null,
  targetDescription: ""
};
const baState = {
  tabs: [],
  selectedTabId: null,
  log: []
};

const pluginRuntime = new PluginRuntime({
  chromeApi: chrome,
  browserApi: browserAutomation,
  services: {
    showView: (viewId, pluginId) => showPluginView(pluginId),
    loadBrowserAutomationData,
    loadVisualEngineData,
    loadWorkflowData,
    showPluginHost,
    mountPluginView,
    setPluginViewTitle,
    clearPluginView,
    notify: (message, kind = "info") => setPmRuntimeStatus(message, kind === "error")
  }
});
for (const definition of builtinPlugins) pluginRuntime.register(definition);

const PM_PLUGIN_DISPLAY_NAMES = Object.freeze({
  "plugin-manager": "插件管理器", "browser-automation": "浏览器自动化控制台",
  "workflow-builder": "可视化工作流设计器", "visual-engine": "网页元素交互引擎",
  "ed2k-batch": "链接批量处理器", "website-capture": "网页采集",
  "reading-connect": "论坛原帖连看", "supjav-filter": "SupJav 标签过滤"
});
const PM_CATEGORY_LABELS = Object.freeze({
  browser: "浏览器工具", automation: "自动化工具", content: "内容工具",
  tools: "通用工具", system: "系统工具"
});
const PM_CAPABILITY_LABELS = Object.freeze({
  tabs: "标签页管理", scripting: "网页脚本操作",
  "optional-host-permissions": "按需网站授权", storage: "本地数据存储",
  "browser-automation-api": "浏览器自动化接口",
  "workflow-runtime": "工作流运行能力", clipboard: "剪贴板操作",
  "active-tab": "当前标签页访问"
});
function getPluginDisplayName(plugin) {
  return PM_PLUGIN_DISPLAY_NAMES[plugin.id] || plugin.name || "未命名插件";
}
function getPluginCategoryLabel(category) {
  return PM_CATEGORY_LABELS[category] || "其他工具";
}
function getPluginCapabilityLabels(capabilities) {
  return (capabilities || []).map((capability) => PM_CAPABILITY_LABELS[capability] || capability);
}

const BOARD_CATEGORY_LABELS = Object.freeze({
  system: "系统工具",
  browser: "浏览器工具",
  automation: "自动化工具",
  content: "内容工具",
  tools: "通用工具"
});
const BOARD_PLUGIN_CATEGORIES = Object.freeze({
  "browser-automation": "browser",
  "workflow-builder": "automation",
  "visual-engine": "browser",
  "ed2k-batch": "tools",
  "website-capture": "content",
  "reading-connect": "content",
  "supjav-filter": "content"
});
const pluginBoardSearchState = { category: "__all__" };

function normalizeBoardSearch(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase("zh-CN").trim();
}

function getBoardCategory(plugin) {
  if (plugin.system) return "system";
  const declared = String(plugin.category || "").toLowerCase();
  if (["browser", "automation", "content", "tools"].includes(declared)) return declared;
  return BOARD_PLUGIN_CATEGORIES[plugin.id] || "tools";
}

function applyPluginBoardFilters() {
  const host = $("pluginCards");
  if (!host) return;

  const query = normalizeBoardSearch($("pluginSearch")?.value || "");
  const terms = query.split(/\s+/).filter(Boolean);
  const cards = [...host.querySelectorAll(".plugin-card")];
  let visible = 0;

  for (const card of cards) {
    const categoryMatches = pluginBoardSearchState.category === "__all__"
      || card.dataset.category === pluginBoardSearchState.category;
    const queryMatches = terms.every((term) => (card.dataset.search || "").includes(term));
    const matches = categoryMatches && queryMatches;
    card.hidden = !matches;
    if (matches) visible += 1;
  }

  const total = cards.length;
  const hasFilter = !!query || pluginBoardSearchState.category !== "__all__";
  $("boardView").classList.toggle("is-searching", hasFilter);
  host.classList.toggle("has-single-result", hasFilter && visible === 1);
  $("moduleCount").textContent = hasFilter
    ? `显示 ${visible} / ${total} 个模块`
    : `${String(total).padStart(2, "0")} 个模块 · 本地运行`;

  $("pluginSearchClear").hidden = !query;
  const empty = $("pluginSearchEmpty");
  empty.hidden = visible > 0;
  $("pluginSearchEmptyTitle").textContent = query ? "没有找到匹配模块" : "当前分类暂无模块";
  $("pluginSearchEmptyDescription").textContent = query
    ? `没有找到“${query}”相关模块。试试名称、功能关键词或分类。`
    : "当前分类还没有可显示的模块。";

  $("pluginCategoryFilters").querySelectorAll("[data-plugin-filter]").forEach((button) => {
    const active = button.dataset.pluginFilter === pluginBoardSearchState.category;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function renderPluginBoard() {
  const host = $("pluginCards");
  if (!host) return;
  host.replaceChildren();

  const importedCards = packageState.installed.map((record) => ({
    ...record.current.manifest,
    package: true,
    status: "本地插件包"
  }));
  let moduleIndex = 0;
  for (const plugin of [...pluginRegistry, ...importedCards]) {
    moduleIndex += 1;
    const runtimeInfo = plugin.system ? null : pluginRuntime.getPlugin(plugin.id);
    const card = document.createElement("button");
    const category = getBoardCategory(plugin);
    const categoryLabel = BOARD_CATEGORY_LABELS[category];
    const displayName = getPluginDisplayName(plugin);
    const versionText = plugin.version || runtimeInfo?.version || "";
    const statusText = plugin.system
      ? plugin.status
      : runtimeInfo?.status === "active" ? "运行中" : runtimeInfo?.enabled ? "已启用" : "已停用";
    card.className = `plugin-card${plugin.system ? " system-card" : ""}${runtimeInfo && !runtimeInfo.enabled ? " plugin-disabled" : ""}`;
    card.dataset.module = `${categoryLabel} / ${String(moduleIndex).padStart(3, "0")}`;
    card.dataset.category = category;
    card.dataset.search = normalizeBoardSearch([
      displayName, plugin.name, plugin.id, plugin.description, categoryLabel,
      versionText, statusText, plugin.status,
      ...(Array.isArray(plugin.capabilities) ? plugin.capabilities : []),
      ...(Array.isArray(plugin.tags) ? plugin.tags : [])
    ].filter(Boolean).join(" "));
    card.type = "button";

    const icon = document.createElement("span");
    icon.className = "plugin-icon";
    icon.textContent = plugin.icon;

    const content = document.createElement("span");
    content.className = "plugin-card-content";

    const title = document.createElement("div");
    title.className = "plugin-card-title";
    title.textContent = getPluginDisplayName(plugin);

    const desc = document.createElement("div");
    desc.className = "plugin-card-desc";
    desc.textContent = plugin.description;

    const tag = document.createElement("span");
    tag.className = "plugin-tag";
    tag.textContent = plugin.system ? plugin.status : `${versionText} · ${statusText}`;

    content.append(title, desc, tag);
    const arrow = document.createElement("span");
    arrow.className = "plugin-card-arrow";
    arrow.textContent = "↗";
    card.append(icon, content, arrow);
    card.addEventListener("click", () => {
      if (plugin.system) openPluginManager();
      else if (runtimeInfo?.enabled) openPlugin(plugin.id);
      else openPluginManager();
    });
    host.appendChild(card);
  }
  applyPluginBoardFilters();
}

function showPluginView(pluginId) {
  state.activePlugin = pluginId;
  $("boardView").classList.add("hidden");
  $("pluginManagerView").classList.add("hidden");
  $("pluginHostView").classList.add("hidden");
  $("pluginView").classList.toggle("hidden", pluginId !== "ed2k-batch");
  $("engineView").classList.toggle("hidden", pluginId !== "visual-engine");
  $("workflowView").classList.toggle("hidden", pluginId !== "workflow-builder");
  $("browserView").classList.toggle("hidden", pluginId !== "browser-automation");
}

async function openPlugin(id) {
  if (id === "plugin-manager") return openPluginManager();
  const plugin = pluginRuntime.getPlugin(id) || getPlugin(id);
  if (!plugin) return;
  try {
    const dependencies = plugin.dependencies || {};
    for (const [dependencyId, range] of Object.entries(dependencies)) {
      const dependency = pluginRuntime.getPlugin(dependencyId);
      if (!dependency || !dependency.enabled) {
        throw new Error(`缺少已启用依赖：${dependencyId}（${range}）。请先安装并启用依赖插件。`);
      }
      if (!satisfiesVersion(dependency.version, range)) {
        throw new Error(`依赖 ${dependencyId} 版本不匹配：需要 ${range}，当前 ${dependency.version}。`);
      }
    }
    await pluginRuntime.activate(id);
  } catch (error) {
    await openPluginManager();
    setPmRuntimeStatus(`插件启动失败：${error.message}`, true);
  }
}

async function showBoard() {
  try { await pluginRuntime.deactivate(undefined, "back-to-board"); } catch (error) {
    console.warn("Plugin deactivation reported an error:", error);
  }
  state.activePlugin = null;
  $("pluginManagerView").classList.add("hidden");
  $("pluginHostView").classList.add("hidden");
  $("pluginHostContent").replaceChildren();
  $("pluginView").classList.add("hidden");
  $("engineView").classList.add("hidden");
  $("workflowView").classList.add("hidden");
  $("browserView").classList.add("hidden");
  $("boardView").classList.remove("hidden");
}

async function openPluginManager() {
  try { await pluginRuntime.deactivate(undefined, "open-plugin-manager"); } catch (error) {
    console.warn("Plugin deactivation reported an error:", error);
  }
  state.activePlugin = null;
  $("boardView").classList.add("hidden");
  $("pluginView").classList.add("hidden");
  $("engineView").classList.add("hidden");
  $("workflowView").classList.add("hidden");
  $("browserView").classList.add("hidden");
  $("pluginHostView").classList.add("hidden");
  $("pluginHostContent").replaceChildren();
  $("pluginManagerView").classList.remove("hidden");
  renderPluginManager();
}

function showPluginHost(pluginId) {
  state.activePlugin = pluginId;
  $("boardView").classList.add("hidden");
  $("pluginManagerView").classList.add("hidden");
  $("pluginView").classList.add("hidden");
  $("engineView").classList.add("hidden");
  $("workflowView").classList.add("hidden");
  $("browserView").classList.add("hidden");
  $("pluginHostView").classList.remove("hidden");
}

function mountPluginView(pluginId, element) {
  if (!(element instanceof Node)) throw new Error("插件视图必须是 DOM Node。");
  showPluginHost(pluginId);
  $("pluginHostContent").replaceChildren(element);
  return true;
}

function setPluginViewTitle(pluginId, title, description = "") {
  if (state.activePlugin !== pluginId) showPluginHost(pluginId);
  $("pluginHostTitle").textContent = String(title || "插件视图").slice(0, 100);
  $("pluginHostDescription").textContent = String(description || "").slice(0, 240);
}

function clearPluginView(pluginId) {
  if (state.activePlugin !== pluginId) return;
  $("pluginHostContent").replaceChildren();
}

function setStatus(message, isError = false) {
  const node = $("statusMessage");
  node.textContent = message;
  node.style.color = isError ? "#b34b4b" : "#16835d";
}

function currentBatch() {
  return paginate(state.filteredItems, state.batchSize, state.pageIndex);
}

function rebuildFilteredItems(resetPage = true) {
  const category = state.selectedCategory;
  const query = $("searchInput").value.trim().toLocaleLowerCase();
  let items = state.items;

  if (category !== "__all__") items = items.filter((item) => item.category === category);
  if (query) {
    items = items.filter((item) =>
      item.filename.toLocaleLowerCase().includes(query) ||
      item.category.toLocaleLowerCase().includes(query)
    );
  }

  state.filteredItems = items;
  if (resetPage) state.pageIndex = 0;
  renderBatch();
}

function renderCategories() {
  const select = $("categorySelect");
  const previous = state.selectedCategory;
  select.replaceChildren();

  const all = document.createElement("option");
  all.value = "__all__";
  all.textContent = `全部分类 (${state.items.length})`;
  select.appendChild(all);

  for (const category of state.categories) {
    const option = document.createElement("option");
    option.value = category.name;
    option.textContent = `${category.name} (${category.count})`;
    select.appendChild(option);
  }

  const exists = [...select.options].some((option) => option.value === previous);
  state.selectedCategory = exists ? previous : "__all__";
  select.value = state.selectedCategory;
}

function renderBatch() {
  const batch = currentBatch();
  const text = batch.items.map((item) => item.filename).join("\\n");

  $("batchPreview").value = text;
  $("batchMeta").textContent = `第 ${batch.pageIndex + 1} / ${batch.totalPages} 批`;
  $("batchRange").textContent = batch.items.length
    ? `第 ${batch.start + 1}–${batch.end} 条 · ${batch.items.length} 条`
    : "当前筛选没有条目";
  $("pageLabel").textContent = `${batch.pageIndex + 1} / ${batch.totalPages}`;
  $("prevBatch").disabled = batch.pageIndex <= 0;
  $("nextBatch").disabled = batch.pageIndex >= batch.totalPages - 1;
  $("copyBatch").disabled = batch.items.length === 0;
  $("pasteBatch").disabled = batch.items.length === 0;
  $("resultCount").textContent = `${state.filteredItems.length} 条`;
}

function parseInput() {
  const input = $("sourceInput").value;
  if (!input.trim()) {
    $("parseHint").textContent = "请先粘贴内容";
    return;
  }

  const result = parseAndGroup(input);
  state.items = result.items;
  state.categories = result.categories;
  state.selectedCategory = "__all__";
  state.pageIndex = 0;

  $("validCount").textContent = result.items.length.toLocaleString();
  $("categoryCount").textContent = result.categories.length.toLocaleString();
  $("blockedCount").textContent = result.blocked.toLocaleString();
  $("parseHint").textContent =
    `解析完成：${result.items.length} 条 · 重复 ${result.duplicates} 条 · 无效 ${result.ignored} 条 · 拦截 ${result.blocked} 条`;

  $("resultsSection").classList.remove("hidden");
  renderCategories();
  rebuildFilteredItems(true);

  chrome.storage.local.set({
    linkBatchItems: state.items,
    linkBatchCategories: state.categories.map(({ name, count }) => ({ name, count }))
  }).catch(() => {});

  const warning = result.blocked
    ? `已拦截 ${result.blocked} 条标题含有未成年人或非自愿性行为风险标记的记录。`
    : "";
  setStatus(
    `解析完成，共 ${result.items.length} 条，归并为 ${result.categories.length} 个分类。${warning}`,
    false
  );
}

function setTarget(tabId, description) {
  state.targetTabId = tabId;
  state.targetDescription = description || "网页输入框";
  $("targetState").textContent = "已选择";
  $("targetState").classList.add("ready");
  $("targetDescription").textContent = `已绑定：${state.targetDescription}`;
}

async function getActiveTab() {
  return await browserAutomation.getActiveTab();
}

async function injectContent(tabId) {
  return await browserAutomation.injectScript(tabId, "content.js");
}

async function chooseTarget() {
  try {
    const tab = await getActiveTab();
    await injectContent(tab.id);
    const response = await browserAutomation.sendMessage(tab.id, { type: "LINK_BATCH_START_PICKER" });
    if (!response?.ok) throw new Error("无法启动网页元素选择器。");
    state.targetTabId = tab.id;
    setStatus("请切换到网页，在目标输入框上点击一次。");
  } catch (error) {
    setStatus(`无法选择输入框：${error.message}。请确认当前页面允许扩展注入。`, true);
  }
}

async function pasteCurrentBatch(advanceAfter = false) {
  const batch = currentBatch();
  if (!batch.items.length) {
    setStatus("当前批次没有可粘贴的内容。", true);
    return;
  }
  if (!Number.isInteger(state.targetTabId)) {
    setStatus("请先选择网页输入框。", true);
    return;
  }

  try {
    const text = batch.items.map((item) => item.filename).join("\\n");
    const response = await browserAutomation.sendMessage(state.targetTabId, {
      type: "LINK_BATCH_PASTE",
      text,
      mode: $("pasteMode").value
    });
    if (!response?.ok) throw new Error(response?.error || "网页输入框不可用。");

    setStatus(`已粘贴第 ${batch.pageIndex + 1} 批，共 ${batch.items.length} 条。`);
    if (advanceAfter && batch.pageIndex < batch.totalPages - 1) {
      state.pageIndex++;
      renderBatch();
    }
  } catch (error) {
    setStatus(`粘贴失败：${error.message}。请重新选择输入框。`, true);
  }
}

async function copyCurrentBatch() {
  const text = currentBatch().items.map((item) => item.filename).join("\\n");
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    setStatus(`已复制当前批次 ${currentBatch().items.length} 条。`);
  } catch {
    $("batchPreview").focus();
    $("batchPreview").select();
    setStatus("浏览器未授权自动复制，当前批次文本已全选，请按 Ctrl+C。", true);
  }
}

function changeBatchSize() {
  const value = Math.max(1, Math.min(2000, Number($("batchSize").value) || 100));
  state.batchSize = value;
  $("batchSize").value = String(value);
  state.pageIndex = 0;
  renderBatch();
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "LINK_BATCH_TARGET_SELECTED") {
    const tabId = sender?.tab?.id ?? state.targetTabId;
    if (Number.isInteger(tabId)) {
      setTarget(tabId, message.description);
      setStatus("网页输入框已绑定，可以开始分批粘贴。");
    }
  }
  if (message?.type === "VE_ELEMENT_SELECTED") {
    veState.tabId = sender?.tab?.id ?? veState.tabId;
    veState.selectedInfo = message.info;
    renderSelectedElement();
    addVeLog("已选择元素", `${message.info.tagName} · ${message.info.selector}`);
    setVeStatus("元素已锁定。可以检查属性、保存定位或执行操作。");
  }
  if (message?.type === "VE_TARGET_STATUS" && message.connected === false) {
    setVeStatus(message.message || "目标元素已失效，请重新选择。", true);
    $("veElementType").textContent = "已失效";
  }
  if (message?.type === "VE_PICKER_CANCELLED") {
    $("vePickerState").textContent = "已取消";
    setVeStatus("已退出元素选择模式。");
  }
});

// Plugin Package Manager V1.7 — data-only ZIP packages and declarative plugin runtime.
const PM_RESERVED_PLUGIN_IDS = [...pluginRegistry.map((item) => item.id), ...builtinPlugins.map((item) => item.id)];
const packageLog = (message, level = "info") => {
  appendPluginRuntimeLog({
    type: "runtime:log",
    pluginId: "package-manager",
    level,
    message,
    timestamp: Date.now()
  });
};

function pmPackageStatus(message, isError = false) {
  const node = $("pmPackageStatus");
  if (!node) return;
  node.textContent = message;
  node.style.color = isError ? "#ff8176" : "#c1cbd3";
}

function checkPackageDependencies(manifest) {
  const errors = [];
  for (const [dependencyId, range] of Object.entries(manifest.dependencies || {})) {
    const dependency = pluginRuntime.getPlugin(dependencyId);
    if (!dependency) {
      errors.push(`缺少依赖插件：${dependencyId}（${range}）`);
      continue;
    }
    if (!satisfiesVersion(dependency.version, range)) {
      errors.push(`依赖版本不匹配：${dependencyId} 需要 ${range}，当前 ${dependency.version}`);
    }
  }
  return errors;
}

function renderPackagePreview() {
  const host = $("pmPackagePreview");
  const content = $("pmPackagePreviewContent");
  const install = $("pmInstallPackage");
  content.replaceChildren();
  if (!packageState.pending) {
    host.classList.add("hidden");
    install.disabled = true;
    return;
  }
  host.classList.remove("hidden");
  const { parsed, validation, dependencyErrors, updateRecord } = packageState.pending;
  const manifest = parsed.manifest;
  const heading = document.createElement("div");
  heading.className = "pm-package-preview-heading";
  const title = document.createElement("strong");
  title.textContent = `${manifest.name || "未命名插件"} · ${manifest.version || "未知版本"}`;
  const description = document.createElement("p");
  description.textContent = manifest.description || "无描述";
  heading.append(title, description);
  content.appendChild(heading);

  const details = document.createElement("div");
  details.className = "pm-package-details";
  const detailItems = [
    ["插件 ID", manifest.id || "—"],
    ["作者", manifest.author || "未提供"],
    ["类型", manifest.type || "—"],
    ["最低版本", manifest.minAppVersion || "未声明"],
    ["包大小", `${parsed.archiveBytes.toLocaleString()} bytes`],
    ["包指纹", parsed.packageHash.slice(0, 24) + "…"]
  ];
  for (const [labelText, valueText] of detailItems) {
    const item = document.createElement("div");
    const label = document.createElement("span");
    label.textContent = labelText;
    const value = document.createElement("strong");
    value.textContent = valueText;
    item.append(label, value);
    details.appendChild(item);
  }
  content.appendChild(details);

  const capability = document.createElement("div");
  capability.className = "pm-package-capabilities";
  const dependencyText = Object.entries(manifest.dependencies || {})
    .map(([id, range]) => `${id} ${range}`).join(" · ");
  capability.textContent = `申请能力：${(manifest.capabilities || []).join(" · ") || "无"}${dependencyText ? `\n依赖：${dependencyText}` : "\n依赖：无"}`;
  content.appendChild(capability);

  const diagnostics = document.createElement("div");
  diagnostics.className = "pm-package-diagnostics";
  for (const message of [...validation.errors, ...dependencyErrors]) {
    const row = document.createElement("div");
    row.className = "pm-package-diagnostic error";
    row.textContent = `✕ ${message}`;
    diagnostics.appendChild(row);
  }
  for (const message of validation.warnings) {
    const row = document.createElement("div");
    row.className = "pm-package-diagnostic warning";
    row.textContent = `! ${message}`;
    diagnostics.appendChild(row);
  }
  if (updateRecord) {
    const row = document.createElement("div");
    row.className = "pm-package-diagnostic";
    row.textContent = `升级：${updateRecord.current.manifest.version} → ${manifest.version}（保留历史版本）`;
    diagnostics.appendChild(row);
  }
  if (!diagnostics.childElementCount) {
    const ok = document.createElement("div");
    ok.className = "pm-package-diagnostic success";
    ok.textContent = "清单结构、能力声明和依赖检查通过。";
    diagnostics.appendChild(ok);
  }
  content.appendChild(diagnostics);

  install.disabled = !validation.valid || dependencyErrors.length > 0;
  install.textContent = updateRecord ? "安装更新" : "安装插件包";
}

async function inspectPluginPackage(file) {
  $("pmPackageFile").value = "";
  packageState.pending = null;
  renderPackagePreview();
  pmPackageStatus(`正在检查 ${file.name}……`);
  try {
    const parsed = await parsePluginZip(file);
    const validation = validatePluginManifest(parsed.manifest, { reservedIds: PM_RESERVED_PLUGIN_IDS });
    const existing = validation.valid ? await packageManager.get(parsed.manifest.id) : null;
    let versionError = "";
    if (existing && compareVersions(parsed.manifest.version, existing.current.manifest.version) <= 0) {
      versionError = `已安装版本为 ${existing.current.manifest.version}，导入版本必须更高。`;
    }
    if (!existing && pluginRuntime.getPlugin(parsed.manifest.id)) {
      versionError = `插件 ID ${parsed.manifest.id} 已被其他插件占用。`;
    }
    const graphCheck = validateDependencyGraph(packageState.installed, parsed.manifest);
    const dependencyErrors = [
      ...checkPackageDependencies(parsed.manifest),
      ...(graphCheck.valid ? [] : [graphCheck.error]),
      ...(versionError ? [versionError] : [])
    ];
    packageState.pending = { parsed, validation, dependencyErrors, updateRecord: existing };
    renderPackagePreview();
    const valid = validation.valid && dependencyErrors.length === 0;
    pmPackageStatus(valid
      ? `检查通过：${parsed.manifest.name} ${parsed.manifest.version}。请确认能力声明后安装。`
      : `检查未通过：发现 ${validation.errors.length + dependencyErrors.length} 项问题。`, !valid);
    packageLog(`插件包检查：${parsed.manifest.id || file.name} · ${valid ? "通过" : "未通过"}`, valid ? "info" : "warn");
  } catch (error) {
    packageState.pending = null;
    renderPackagePreview();
    pmPackageStatus(`导入失败：${error.message}`, true);
    packageLog(`插件包解析失败：${error.message}`, "error");
  }
}

async function refreshPackageState() {
  packageState.installed = await packageManager.list();
  renderPluginBoard();
  renderPackageManager();
}

function renderPackageManager() {
  const host = $("pmPackageList");
  if (!host) return;
  const records = packageState.installed;
  $("pmPackageCount").textContent = `${records.length} 个`;
  host.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "尚未导入第三方插件包。可以先导入示例包体验声明式插件。";
    host.appendChild(empty);
    return;
  }

  for (const record of records) {
    const manifest = record.current.manifest;
    const row = document.createElement("div");
    row.className = "pm-package-row";
    const main = document.createElement("div");
    main.className = "pm-package-main";
    const icon = document.createElement("div");
    icon.className = "pm-plugin-icon";
    icon.textContent = manifest.icon || "◇";
    const copy = document.createElement("div");
    copy.className = "pm-package-copy";
    const name = document.createElement("strong");
    name.textContent = manifest.name;
    const meta = document.createElement("span");
    meta.textContent = `${manifest.id} · v${manifest.version} · ${manifest.author || "未知作者"}`;
    const hash = document.createElement("small");
    hash.textContent = `包指纹：${(record.current.packageHash || "").slice(0, 20)}… · 历史版本 ${record.history?.length || 0}`;
    copy.append(name, meta, hash);
    main.append(icon, copy);

    const actions = document.createElement("div");
    actions.className = "pm-package-row-actions";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "打开 / 设置";
    open.addEventListener("click", () => openPlugin(manifest.id));
    const rollback = document.createElement("button");
    rollback.type = "button";
    rollback.textContent = "回滚";
    rollback.disabled = !(record.history || []).length;
    rollback.addEventListener("click", () => rollbackPluginPackage(manifest.id));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "danger";
    remove.textContent = "卸载";
    remove.addEventListener("click", () => uninstallPluginPackage(manifest.id));
    actions.append(open, rollback, remove);
    row.append(main, actions);
    host.appendChild(row);
  }
}

async function installPendingPluginPackage() {
  const pending = packageState.pending;
  const installButton = $("pmInstallPackage");
  if (!pending || installButton.disabled) return;
  installButton.disabled = true;
  const { parsed, updateRecord } = pending;
  const manifest = parsed.manifest;
  if (!window.confirm(
    `${updateRecord ? "确认升级" : "确认安装"}插件包？\n\n${manifest.name} · ${manifest.version}\n\n` +
    `能力：${(manifest.capabilities || []).join(", ") || "无"}\n\n` +
    "插件只运行声明式白名单动作，不会执行 ZIP 内的脚本代码。"
  )) {
    installButton.disabled = false;
    return;
  }

  const before = updateRecord ? await packageManager.get(manifest.id) : null;
  try {
    await packageManager.install(parsed);
    const definition = createDeclarativePluginDefinition(manifest);
    if (updateRecord) await pluginRuntime.replace(definition);
    else pluginRuntime.register(definition);
    packageState.pending = null;
    $("pmPackageFile").value = "";
    renderPackagePreview();
    await refreshPackageState();
    pmPackageStatus(`${manifest.name} ${manifest.version} 已${updateRecord ? "升级" : "安装"}。`);
    setPmRuntimeStatus(`插件包${updateRecord ? "升级" : "安装"}成功：${manifest.name}`);
    packageLog(`插件包${updateRecord ? "升级" : "安装"}成功：${manifest.id}@${manifest.version}`);
  } catch (error) {
    try { await packageManager.restore(manifest.id, before); } catch (_) {}
    pmPackageStatus(`安装失败：${error.message}`, true);
    packageLog(`插件包安装失败：${manifest.id} · ${error.message}`, "error");
    if (packageState.pending) renderPackagePreview();
  }
}

async function rollbackPluginPackage(id) {
  const before = await packageManager.get(id);
  if (!before?.history?.length) return;
  const targetVersion = before.history[0].manifest.version;
  if (!window.confirm(`确认将 ${id} 回滚到 ${targetVersion}？`)) return;
  try {
    const record = await packageManager.rollback(id);
    await pluginRuntime.replace(createDeclarativePluginDefinition(record.current.manifest));
    await refreshPackageState();
    pmPackageStatus(`${id} 已回滚到 ${record.current.manifest.version}。`);
    packageLog(`插件包回滚：${id}@${record.current.manifest.version}`, "warn");
  } catch (error) {
    await packageManager.restore(id, before);
    pmPackageStatus(`回滚失败：${error.message}`, true);
    packageLog(`插件包回滚失败：${id} · ${error.message}`, "error");
  }
}

async function uninstallPluginPackage(id) {
  const record = await packageManager.get(id);
  if (!record) return;
  if (!window.confirm(`确认卸载 ${record.current.manifest.name}？\n\n插件包和版本历史将被移除；插件独立设置数据会保留。`)) return;
  try {
    await pluginRuntime.unregister(id);
    await packageManager.remove(id);
    await refreshPackageState();
    pmPackageStatus(`${record.current.manifest.name} 已卸载。插件设置数据仍保留。`);
    packageLog(`插件包已卸载：${id}`, "warn");
  } catch (error) {
    pmPackageStatus(`卸载失败：${error.message}`, true);
    packageLog(`插件包卸载失败：${id} · ${error.message}`, "error");
  }
}

function cancelPendingPluginPackage() {
  packageState.pending = null;
  $("pmPackageFile").value = "";
  renderPackagePreview();
  pmPackageStatus("已取消导入。");
}


// Plugin Manager V1.6 — runtime overview, lifecycle controls and SDK event log.
const pmState = { logs: [] };
const PM_SDK_EXAMPLE = `// 在插件 onActivate(context) 中使用 SDK
const { api, storage, events, messaging, permissions, lifecycle } = context;
await storage.set("lastTarget", "https://example.com");
const target = await storage.get("lastTarget", "");
events.emit("task-finished", { count: 12 });
const unsubscribe = events.on("task-finished", (payload) => console.log(payload));
lifecycle.onDispose(unsubscribe);
const pong = await messaging.send("browser-automation", "ping");`;

function setPmRuntimeStatus(message, isError = false) {
  const node = $("pmRuntimeStatus");
  if (!node) return;
  node.textContent = message;
  node.style.color = isError ? "#ff8176" : "#c1cbd3";
}

function pmStatusLabel(status) {
  return ({
    registered: "已注册", inactive: "已启用 · 待命", activating: "正在启动",
    active: "运行中", deactivating: "正在停止", disabled: "已停用", error: "运行异常"
  })[status] || status;
}

let pmSelectedPluginId = "plugin-manager";

function pmNode(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined && value !== null) node.textContent = String(value);
  return node;
}

function pmStatusTone(status) {
  if (status === "active") return "good";
  if (status === "disabled") return "off";
  if (status === "error") return "error";
  return "blue";
}

function pmRenderPluginDetail(plugin) {
  const host = $("pmPluginDetail");
  if (!host || !plugin) return;
  host.replaceChildren();

  const card = pmNode("article", "pm-detail-card");
  const head = pmNode("header", "pm-detail-head");
  const intro = pmNode("div", "pm-detail-intro");
  intro.append(
    pmNode("div", "pm-detail-eyebrow mono", "TOOLORBIT / PLUGINS / " + plugin.id),
    pmNode("h3", "pm-detail-title", getPluginDisplayName(plugin)),
    pmNode("p", "pm-detail-description", plugin.description || "暂无插件说明。")
  );
  const aside = pmNode("div", "pm-detail-head-aside");
  aside.append(
    pmNode("span", "pm-detail-tag " + pmStatusTone(plugin.status), pmStatusLabel(plugin.status)),
    pmNode("strong", "mono", "V" + (plugin.version || "—"))
  );
  head.append(intro, aside);
  card.appendChild(head);

  const facts = pmNode("div", "pm-detail-facts");
  [
    ["VERSION", plugin.version || "未知"],
    ["TYPE", getPluginCategoryLabel(plugin.category)],
    ["STATE", pmStatusLabel(plugin.status)],
    ["GROUP", plugin.system ? "系统模块" : getPluginCategoryLabel(plugin.category)]
  ].forEach(([label, value]) => {
    const fact = pmNode("div", "pm-detail-fact");
    fact.append(pmNode("small", "mono", label), pmNode("strong", "", value));
    facts.appendChild(fact);
  });
  card.appendChild(facts);

  const capabilities = pmNode("section", "pm-detail-block");
  const capTitle = pmNode("div", "pm-detail-block-title");
  capTitle.append(pmNode("h4", "", "能力"), pmNode("span", "mono", "CAPABILITIES"));
  capabilities.appendChild(capTitle);
  const chips = pmNode("div", "pm-detail-chips");
  const labels = getPluginCapabilityLabels(plugin.capabilities);
  (labels.length ? labels : ["未声明独立能力"]).forEach((label) => {
    chips.appendChild(pmNode("span", "pm-detail-tag blue", label));
  });
  capabilities.append(chips);
  card.appendChild(capabilities);

  const notes = pmNode("section", "pm-detail-block");
  const noteTitle = pmNode("div", "pm-detail-block-title");
  noteTitle.append(pmNode("h4", "", "运行说明"), pmNode("span", "mono", "NOTES"));
  notes.append(noteTitle);
  notes.appendChild(pmNode("p", "pm-detail-note", plugin.error
    ? "运行异常：" + plugin.error
    : (plugin.description || "由 ToolOrbit 本地运行时统一管理。")));
  card.appendChild(notes);

  const identity = pmNode("section", "pm-detail-block");
  const identityTitle = pmNode("div", "pm-detail-block-title");
  identityTitle.append(pmNode("h4", "", "插件标识"), pmNode("span", "mono", "PLUGIN KEY"));
  identity.appendChild(identityTitle);
  const keyRow = pmNode("div", "pm-detail-key");
  keyRow.append(pmNode("strong", "mono", plugin.id), pmNode("span", "", "用于插件注册、生命周期管理与消息路由"));
  const copy = pmNode("button", "pm-copy-button", "复制标识");
  copy.type = "button";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(plugin.id);
      copy.textContent = "已复制";
    } catch {
      copy.textContent = "复制失败";
    }
    window.setTimeout(() => { copy.textContent = "复制标识"; }, 1400);
  });
  keyRow.appendChild(copy);
  identity.appendChild(keyRow);
  card.appendChild(identity);

  const actions = pmNode("div", "pm-detail-actions");
  const label = pmNode("label", "pm-switch-row", "启用插件");
  const switchWrap = pmNode("span", "pm-switch");
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = !!plugin.enabled;
  toggle.disabled = !!plugin.system || plugin.status === "activating" || plugin.status === "deactivating";
  toggle.setAttribute("aria-label", "启用或停用 " + getPluginDisplayName(plugin));
  const track = document.createElement("span");
  switchWrap.append(toggle, track);
  label.appendChild(switchWrap);
  toggle.addEventListener("change", async () => {
    toggle.disabled = true;
    try {
      if (toggle.checked) await pluginRuntime.enable(plugin.id);
      else await pluginRuntime.disable(plugin.id);
      setPmRuntimeStatus(getPluginDisplayName(plugin) + (toggle.checked ? " 已启用。" : " 已停用。"));
      renderPluginManager();
    } catch (error) {
      setPmRuntimeStatus(error.message, true);
      renderPluginManager();
    }
  });
  actions.append(label);
  const hint = pmNode("span", "pm-detail-hint", plugin.system ? "系统入口不可停用" : "插件状态由本地运行时实时提供");
  actions.appendChild(hint);
  const open = pmNode("button", "primary-button pm-open-plugin", "打开插件 ↗");
  open.type = "button";
  open.disabled = !plugin.enabled || plugin.status === "activating" || plugin.status === "deactivating";
  open.addEventListener("click", () => openPlugin(plugin.id));
  actions.appendChild(open);
  card.appendChild(actions);
  host.appendChild(card);
}

function renderPluginManager() {
  renderPackageManager();
  const plugins = pluginRuntime.list();
  const enabled = plugins.filter((plugin) => plugin.enabled).length;
  const active = plugins.filter((plugin) => plugin.status === "active").length;
  const errors = plugins.filter((plugin) => plugin.status === "error").length;
  $("pmTotal").textContent = String(plugins.length);
  $("pmEnabled").textContent = String(enabled);
  $("pmActive").textContent = String(active);
  $("pmErrors").textContent = String(errors);
  $("pmPluginCount").textContent = String(plugins.length).padStart(2, "0") + " 个插件";

  const nav = $("pmPluginNav");
  if (!nav) return;
  nav.replaceChildren();
  const navHead = pmNode("div", "pm-workbench-nav-head");
  navHead.append(pmNode("strong", "", "插件"), pmNode("span", "mono", String(plugins.length).padStart(2, "0") + " / REGISTERED"));
  nav.appendChild(navHead);

  const groupOrder = ["system", "browser", "automation", "content", "other"];
  const groupLabels = {
    system: "PLUGIN & RUNTIME",
    browser: "BROWSER & AUTOMATION",
    automation: "WORKFLOW",
    content: "CONTENT TOOLS",
    other: "GENERAL TOOLS"
  };
  const grouped = new Map();
  for (const plugin of plugins) {
    const key = plugin.system ? "system" : (plugin.category || "other");
    const normalized = ["system", "browser", "automation", "content"].includes(key) ? key : "other";
    if (!grouped.has(normalized)) grouped.set(normalized, []);
    grouped.get(normalized).push(plugin);
  }

  for (const groupKey of groupOrder) {
    const members = grouped.get(groupKey);
    if (!members || !members.length) continue;
    const group = pmNode("section", "pm-workbench-nav-group");
    group.appendChild(pmNode("div", "pm-workbench-nav-label mono", groupLabels[groupKey]));
    members.forEach((plugin) => {
      const item = pmNode("button", "pm-workbench-nav-item");
      item.type = "button";
      item.classList.toggle("is-active", plugin.id === pmSelectedPluginId);
      item.setAttribute("aria-current", plugin.id === pmSelectedPluginId ? "page" : "false");
      const no = pmNode("span", "pm-workbench-nav-no mono", String(plugins.indexOf(plugin) + 1).padStart(2, "0"));
      const copy = pmNode("span", "pm-workbench-nav-copy");
      copy.append(
        pmNode("strong", "", getPluginDisplayName(plugin)),
        pmNode("small", "mono", "V" + (plugin.version || "—") + " · " + getPluginCategoryLabel(plugin.category))
      );
      const dot = pmNode("i", "pm-workbench-nav-dot " + pmStatusTone(plugin.status));
      item.append(no, copy, dot);
      item.addEventListener("click", () => {
        pmSelectedPluginId = plugin.id;
        renderPluginManager();
      });
      group.appendChild(item);
    });
    nav.appendChild(group);
  }

  const selected = plugins.find((plugin) => plugin.id === pmSelectedPluginId)
    || plugins.find((plugin) => plugin.id === "plugin-manager")
    || plugins[0];
  if (selected) {
    pmSelectedPluginId = selected.id;
    pmRenderPluginDetail(selected);
  } else {
    $("pmPluginDetail").replaceChildren(pmNode("div", "ve-empty", "尚未注册插件。"));
  }
  const legacyHost = $("pmPluginList");
  if (legacyHost) legacyHost.replaceChildren();
}

function appendPluginRuntimeLog(event) {
  const time = new Date(event.timestamp || Date.now()).toLocaleTimeString();
  let message = "";
  let level = "info";
  if (event.type === "runtime:log") {
    message = `[${event.pluginId}] ${event.message}${event.detail ? ` · ${typeof event.detail === "string" ? event.detail : JSON.stringify(event.detail)}` : ""}`;
    level = event.level || "info";
  } else if (event.type === "runtime:lifecycle") {
    message = `${event.name}${event.pluginId ? ` · ${event.pluginId}` : ""}${event.error ? ` · ${event.error}` : ""}`;
    level = event.name === "plugin:error" ? "error" : "info";
  } else if (event.type === "plugin:event") {
    message = `[${event.source}] event: ${event.name}`;
  }
  if (!message) return;
  pmState.logs.unshift({ time, message, level });
  pmState.logs = pmState.logs.slice(0, 120);
  if (!$("pmLogsSection")?.classList.contains("hidden")) renderPluginRuntimeLogs();
}

function renderPluginRuntimeLogs() {
  const host = $("pmLogs");
  host.replaceChildren();
  if (!pmState.logs.length) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "尚无运行事件。";
    host.appendChild(empty);
    return;
  }
  for (const entry of pmState.logs) {
    const row = document.createElement("div");
    row.className = "pm-log-row";
    const time = document.createElement("span");
    time.className = "pm-log-time";
    time.textContent = entry.time;
    const message = document.createElement("span");
    message.className = `pm-log-message ${entry.level === "error" ? "error" : ""}`;
    message.textContent = entry.message;
    row.append(time, message);
    host.appendChild(row);
  }
}

async function copyPluginSdkExample() {
  try {
    await navigator.clipboard.writeText(PM_SDK_EXAMPLE);
    setPmRuntimeStatus("插件开发接口示例已复制。");
  } catch (error) {
    setPmRuntimeStatus(`复制失败：${error.message}`, true);
  }
}

function clearPluginRuntimeLogs() {
  pmState.logs = [];
  renderPluginRuntimeLogs();
}

// Browser Automation Console V1.5 — all browser operations go through
// the shared BrowserAutomationAPI instance exposed as window.LinkBatchAutomation.
function baWriteOutput(value) {
  $("baOutput").textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function baSetStatus(message, isError = false) {
  $("baStatus").textContent = message;
  $("baStatus").style.color = isError ? "#b34b4b" : "#16835d";
}

function baLog(title, detail = "") {
  baState.log.unshift({ title, detail, at: new Date().toLocaleTimeString() });
  baState.log = baState.log.slice(0, 30);
  const host = $("baLog");
  host.replaceChildren();
  for (const item of baState.log) {
    const row = document.createElement("div");
    row.className = "ve-log-item";
    row.textContent = `${item.at} · ${item.title}${item.detail ? ` · ${item.detail}` : ""}`;
    host.appendChild(row);
  }
}

function baSelectedTab() {
  return baState.tabs.find((tab) => tab.id === baState.selectedTabId) || null;
}

function baSetSelectedTab(tabId) {
  baState.selectedTabId = Number(tabId);
  const tab = baSelectedTab();
  $("baSelectedTabLabel").textContent = tab ? `${tab.title} · ${tab.url}` : "尚未选择";
  renderBaTabs();
  updateBaPermissionState();
}

function renderBaTabs() {
  const host = $("baTabsList");
  host.replaceChildren();
  if (!baState.tabs.length) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "当前没有可显示的标签页。";
    host.appendChild(empty);
    return;
  }

  for (const tab of baState.tabs) {
    const row = document.createElement("div");
    row.className = `ba-tab-row${tab.id === baState.selectedTabId ? " selected" : ""}`;
    const main = document.createElement("div");
    main.className = "ba-tab-main";
    main.title = "选择此标签页作为自动化目标";
    const title = document.createElement("div");
    title.className = "ba-tab-title";
    title.textContent = `${tab.active ? "● " : ""}${tab.title}`;
    const url = document.createElement("div");
    url.className = "ba-tab-url";
    url.textContent = tab.url || "受限页面或 URL 不可用";
    main.append(title, url);
    main.addEventListener("click", () => baSetSelectedTab(tab.id));

    const actions = document.createElement("div");
    actions.className = "ba-tab-actions";
    const activate = document.createElement("button");
    activate.type = "button";
    activate.textContent = "切换";
    activate.addEventListener("click", async (event) => {
      event.stopPropagation();
      try {
        await browserAutomation.activateTab(tab.id);
        await refreshBrowserTabs(tab.id);
        baSetStatus(`已切换到标签页 ${tab.id}。`);
      } catch (error) { baSetStatus(error.message, true); }
    });
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "关闭";
    close.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (!window.confirm(`确认关闭标签页？\n\n${tab.title}\n${tab.url}`)) return;
      try {
        await browserAutomation.closeTab(tab.id);
        await refreshBrowserTabs();
        baSetStatus("标签页已关闭。");
      } catch (error) { baSetStatus(error.message, true); }
    });
    actions.append(activate, close);
    row.append(main, actions);
    host.appendChild(row);
  }
}

async function refreshBrowserTabs(preferredId = baState.selectedTabId) {
  try {
    baState.tabs = await browserAutomation.getTabs();
    if (!baState.tabs.some((tab) => tab.id === preferredId)) {
      preferredId = baState.tabs.find((tab) => tab.active)?.id ?? baState.tabs[0]?.id ?? null;
    }
    baState.selectedTabId = preferredId;
    renderBaTabs();
    const tab = baSelectedTab();
    $("baSelectedTabLabel").textContent = tab ? `${tab.title} · ${tab.url}` : "尚未选择";
    await updateBaPermissionState();
  } catch (error) {
    baSetStatus(`读取标签页失败：${error.message}`, true);
  }
}

async function updateBaPermissionState() {
  const tab = baSelectedTab();
  const stateNode = $("baPermissionState");
  if (!tab?.url) {
    stateNode.textContent = "不可访问";
    stateNode.className = "target-state ba-permission-denied";
    return false;
  }
  try {
    const granted = await browserAutomation.hasOriginPermission(tab.url);
    stateNode.textContent = granted ? "已授权" : "待授权";
    stateNode.className = `target-state ${granted ? "ba-permission-ok" : "ba-permission-denied"}`;
    return granted;
  } catch (error) {
    stateNode.textContent = "受限页面";
    stateNode.className = "target-state ba-permission-denied";
    return false;
  }
}

async function baRequireAccess() {
  const tab = baSelectedTab();
  if (!tab) throw new Error("请先选择一个标签页。");
  if (!tab.url || !/^https?:\/\//i.test(tab.url)) {
    throw new Error("当前是浏览器内部页、扩展页或其他受限页面，不能注入网页脚本。");
  }
  const granted = await browserAutomation.hasOriginPermission(tab.url);
  if (!granted) throw new Error("尚未授权当前网站。请先点击「授权访问当前网站」。");
  return tab;
}

function baReadLocator() {
  const selector = $("baSelector").value.trim();
  if (!selector) throw new Error("请填写 CSS 选择器。");
  const fallbackText = $("baFallback").value.trim();
  if (!fallbackText) return selector;
  let fallback;
  try { fallback = JSON.parse(fallbackText); }
  catch (_) { throw new Error("备用定位属性不是有效 JSON。"); }
  if (!fallback || typeof fallback !== "object" || Array.isArray(fallback)) {
    throw new Error("备用定位属性必须是 JSON 对象。");
  }
  return { selector, ...fallback };
}

async function loadBrowserAutomationData() {
  await refreshBrowserTabs();
  baSetStatus("Browser Automation API 已就绪。选择标签页并授权网站后即可操作。");
}

async function baConnectSelectedTab() {
  const tab = baSelectedTab();
  if (!tab) return baSetStatus("请先选择一个标签页。", true);
  try {
    // Invoke permissions.request directly from this button's user gesture.
    const permissionPromise = browserAutomation.requestOriginPermission(tab.url);
    const granted = await permissionPromise;
    if (!granted) throw new Error("未授予网站访问权限。");
    await updateBaPermissionState();
    baSetStatus(`已授权访问 ${new URL(tab.url).origin}。`);
    baLog("授权网站访问", new URL(tab.url).origin);
  } catch (error) {
    baSetStatus(error.message, true);
    baLog("授权失败", error.message);
  }
}

async function baNavigate(openNewTab = false) {
  try {
    const url = browserAutomation.normalizeHttpUrl($("baUrl").value);
    if (openNewTab) {
      const tab = await browserAutomation.openTab(url, true);
      await refreshBrowserTabs(tab.id);
      baSetStatus(`已在新标签页打开：${tab.url}`);
      baLog("新建标签页", tab.url);
    } else {
      const selected = baSelectedTab();
      if (!selected) throw new Error("请先选择目标标签页。");
      const tab = await browserAutomation.navigate(selected.id, url, { timeoutMs: 45000 });
      await refreshBrowserTabs(tab.id);
      baSetStatus(`页面加载完成：${tab.url}`);
      baLog("页面导航完成", tab.url);
    }
  } catch (error) {
    baSetStatus(error.message, true);
    baLog("页面导航失败", error.message);
  }
}

async function baRun(action, payload = {}) {
  try {
    const tab = await baRequireAccess();
    const result = await browserAutomation.execute(tab.id, action, payload);
    baWriteOutput(result);
    baSetStatus(`操作成功：${action}`);
    baLog(action, `${tab.url}`);
    return result;
  } catch (error) {
    baWriteOutput({ ok: false, error: error.message });
    baSetStatus(error.message, true);
    baLog(`${action} 失败`, error.message);
    return null;
  }
}

async function baReadPageInfo() {
  const result = await baRun("pageInfo");
  if (result?.page) {
    const p = result.page;
    $("baPageSummary").textContent =
      `标题：${p.title}\nURL：${p.url}\n加载状态：${p.readyState}\n视口：${p.viewport.width} × ${p.viewport.height}\n页面资源：${p.resourceCount}`;
  }
}

async function baFindElements() {
  try { await baRun("find", { locator: baReadLocator(), limit: 100 }); }
  catch (error) { baSetStatus(error.message, true); }
}

async function baReadElementText() {
  try { await baRun("readText", { locator: baReadLocator() }); }
  catch (error) { baSetStatus(error.message, true); }
}

async function baWaitForElement() {
  try { await baRun("waitFor", { locator: baReadLocator(), timeoutMs: 15000, visible: true }); }
  catch (error) { baSetStatus(error.message, true); }
}

async function baFillElement(batch = false) {
  try {
    const value = $("baFillValue").value;
    if (!value) throw new Error("请填写要写入的内容。");
    const locator = baReadLocator();
    if (batch) {
      if (!window.confirm(`确认将内容填写到最多 100 个匹配输入元素？\n\n${$("baSelector").value}\n\n该操作会替换匹配输入框中的现有内容。`)) return;
      const result = await baRun("batchFill", { locator, value, mode: "replace", limit: 100 });
      if (result) baSetStatus(`批量填写完成：${result.count} 个元素。`);
    } else {
      await baRun("fill", { locator, value, mode: "replace" });
    }
  } catch (error) { baSetStatus(error.message, true); }
}

async function baClickElement() {
  let locator;
  try { locator = baReadLocator(); }
  catch (error) { return baSetStatus(error.message, true); }
  if (!window.confirm(`确认对匹配的第一个网页元素执行 click()？\n\n${$("baSelector").value}\n\n请先核对目标，避免触发提交、删除、付款或账户变更。`)) return;
  await baRun("click", { locator, confirmed: true });
}

async function baReadResources() {
  await baRun("resources", { limit: 100 });
}

function clearBaOutput() {
  $("baOutput").textContent = "等待操作……";
  baState.log = [];
  $("baLog").replaceChildren();
  const empty = document.createElement("div");
  empty.className = "ve-empty";
  empty.textContent = "尚无操作记录。";
  $("baLog").appendChild(empty);
}


$("boardOpenManager")?.addEventListener("click", openPluginManager);
$("pluginSearch")?.addEventListener("input", applyPluginBoardFilters);
$("pluginSearchClear")?.addEventListener("click", () => {
  $("pluginSearch").value = "";
  applyPluginBoardFilters();
  $("pluginSearch").focus();
});
$("pluginSearchReset")?.addEventListener("click", () => {
  $("pluginSearch").value = "";
  pluginBoardSearchState.category = "__all__";
  applyPluginBoardFilters();
  $("pluginSearch").focus();
});
$("pluginCategoryFilters")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-plugin-filter]");
  if (!button) return;
  pluginBoardSearchState.category = button.dataset.pluginFilter;
  applyPluginBoardFilters();
});
document.addEventListener("keydown", (event) => {
  if ($("boardView").classList.contains("hidden")) return;
  const search = $("pluginSearch");
  const target = event.target;
  const isTyping = target instanceof HTMLElement
    && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    search.focus();
    search.select();
    return;
  }
  if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping) {
    event.preventDefault();
    search.focus();
    return;
  }
  if (event.key === "Escape" && document.activeElement === search) {
    if (search.value) {
      search.value = "";
      applyPluginBoardFilters();
    } else {
      search.blur();
    }
  }
});
$("pluginManagerBack").addEventListener("click", showBoard);
$("pluginHostBack").addEventListener("click", showBoard);

$("pmImportPackage").addEventListener("click", () => $("pmPackageFile").click());
$("pmPackageFile").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (file) inspectPluginPackage(file);
});
$("pmInstallPackage").addEventListener("click", installPendingPluginPackage);
$("pmCancelPackage").addEventListener("click", cancelPendingPluginPackage);

$("pmRefresh").addEventListener("click", () => {
  renderPluginManager();
  setPmRuntimeStatus("插件状态已刷新。");
});
$("pmCopyExample").addEventListener("click", copyPluginSdkExample);
$("pmShowLogs").addEventListener("click", () => {
  $("pmLogsSection").classList.toggle("hidden");
  if (!$("pmLogsSection").classList.contains("hidden")) renderPluginRuntimeLogs();
});
$("pmClearLogs").addEventListener("click", clearPluginRuntimeLogs);
$("backToBoard").addEventListener("click", showBoard);
$("parseButton").addEventListener("click", parseInput);
$("clearInput").addEventListener("click", () => {
  $("sourceInput").value = "";
  $("parseHint").textContent = "等待输入";
});
$("categorySelect").addEventListener("change", (event) => {
  state.selectedCategory = event.target.value;
  rebuildFilteredItems(true);
});
$("searchInput").addEventListener("input", () => rebuildFilteredItems(true));
$("batchSize").addEventListener("change", changeBatchSize);
$("prevBatch").addEventListener("click", () => {
  state.pageIndex = Math.max(0, state.pageIndex - 1);
  renderBatch();
});
$("nextBatch").addEventListener("click", () => {
  state.pageIndex++;
  renderBatch();
});
$("copyBatch").addEventListener("click", copyCurrentBatch);
$("selectTarget").addEventListener("click", chooseTarget);
$("pasteBatch").addEventListener("click", () => pasteCurrentBatch($("autoNext").checked));
$("autoNext").addEventListener("change", (event) => {
  $("pasteBatch").textContent = event.target.checked ? "粘贴本批并下一批" : "粘贴本批";
});


// Visual Interaction Engine state and helpers.
const veState = {
  tabId: null,
  selectedInfo: null,
  savedTargets: [],
  actionLog: []
};

function setVeStatus(message, isError = false) {
  const node = $("veStatus");
  if (!node) return;
  node.textContent = message;
  node.style.color = isError ? "#b34b4b" : "#16835d";
}

function addVeLog(title, detail) {
  veState.actionLog.unshift({ title, detail, at: new Date().toLocaleTimeString() });
  veState.actionLog = veState.actionLog.slice(0, 30);
  renderVeLog();
}

function renderVeLog() {
  const host = $("veActionLog");
  if (!host) return;
  host.replaceChildren();
  if (!veState.actionLog.length) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "暂无操作记录。";
    host.appendChild(empty);
    return;
  }
  for (const item of veState.actionLog) {
    const row = document.createElement("div");
    row.className = "ve-log-item";
    const dot = document.createElement("span");
    dot.className = "ve-log-dot";
    const content = document.createElement("div");
    const title = document.createElement("div");
    title.className = "ve-log-text";
    title.textContent = `${item.title} · ${item.detail}`;
    const time = document.createElement("div");
    time.className = "ve-log-time";
    time.textContent = item.at;
    content.append(title, time);
    row.append(dot, content);
    host.appendChild(row);
  }
}

function renderSelectedElement() {
  const info = veState.selectedInfo;
  const has = !!info;
  $("veEmpty").classList.toggle("hidden", has);
  $("veInspector").classList.toggle("hidden", !has);
  $("veElementType").textContent = has ? info.tagName : "未选择";
  $("veStartPicker").textContent = "◎ 重新选择元素";
  $("veHighlight").disabled = !has;
  $("veClear").disabled = !has;
  $("veFill").disabled = !has || !info.editable;
  $("veClick").disabled = !has;

  if (!has) return;
  $("veTag").textContent = info.tagName || "—";
  $("veId").textContent = info.id || "—";
  $("veType").textContent = info.type || "—";
  $("veRole").textContent = info.role || "—";
  $("veName").textContent = info.name || "—";
  $("vePlaceholder").textContent = info.placeholder || "—";
  $("veSelector").textContent = info.selector || "—";
  $("vePageInfo").textContent = `${info.domain || ""} · ${info.pageTitle || ""}`;
  $("veTextInfo").textContent = info.text || info.ariaLabel || info.href || "无可见文本";
  $("veTemplateName").value = `${info.domain || "网页"} · ${info.tagName || "元素"}`;
}

async function getVeActiveTab() {
  return await browserAutomation.getActiveTab();
}

async function ensureVeContent(tabId) {
  return await browserAutomation.injectScript(tabId, "visual-engine-content.js");
}

async function veSend(type, extra = {}) {
  const tabId = veState.tabId;
  if (!Number.isInteger(tabId)) throw new Error("尚未绑定网页标签页。请先选择元素。");
  await ensureVeContent(tabId);
  return await browserAutomation.sendMessage(tabId, { type, ...extra });
}

async function startVePicker() {
  try {
    const tab = await getVeActiveTab();
    await ensureVeContent(tab.id);
    const result = await browserAutomation.sendMessage(tab.id, { type: "VE_START_PICKER" });
    if (!result?.ok) throw new Error("无法启动元素选择器。");
    veState.tabId = tab.id;
    $("vePickerState").textContent = "选择中";
    setVeStatus("请切换到网页，鼠标悬停查看蓝色高亮，再点击目标元素。按 Esc 可取消。");
  } catch (error) {
    setVeStatus(`启动失败：${error.message}`, true);
  }
}

async function veHighlight() {
  try {
    const result = await veSend("VE_HIGHLIGHT");
    if (!result?.ok) throw new Error(result?.error || "高亮失败。");
    setVeStatus("已滚动定位并高亮当前元素。");
  } catch (error) { setVeStatus(error.message, true); }
}

async function veClear() {
  try { await veSend("VE_CLEAR"); } catch (_) {}
  veState.selectedInfo = null;
  renderSelectedElement();
  $("vePickerState").textContent = "待命";
  setVeStatus("已清除当前选择。");
}

async function veFill() {
  try {
    const value = $("veFillValue").value;
    const result = await veSend("VE_FILL", { value, mode: $("veFillMode").value });
    if (!result?.ok) throw new Error(result?.error || "填入失败。");
    addVeLog("填入内容", `${veState.selectedInfo?.tagName || "元素"} · ${value.length} 字符`);
    setVeStatus(result.message || "内容已填入。");
  } catch (error) { setVeStatus(error.message, true); }
}

async function veClick() {
  if (!veState.selectedInfo) return;
  const label = veState.selectedInfo.text || veState.selectedInfo.ariaLabel || veState.selectedInfo.tagName;
  if (!window.confirm(`确认对选中元素执行 click()？\\n\\n${label}\\n\\n请确认这不会触发未经核对的提交、删除或付款操作。`)) return;
  try {
    const result = await veSend("VE_CLICK");
    if (!result?.ok) throw new Error(result?.error || "点击失败。");
    addVeLog("执行点击", `${veState.selectedInfo?.tagName || "元素"} · ${label}`);
    setVeStatus(result.message || "已触发点击。");
  } catch (error) { setVeStatus(error.message, true); }
}

async function veCopySelector() {
  const selector = veState.selectedInfo?.selector;
  if (!selector) return;
  try {
    await navigator.clipboard.writeText(selector);
    setVeStatus("CSS 定位器已复制。");
  } catch {
    setVeStatus(`定位器：${selector}`);
  }
}

async function loadVisualEngineData() {
  const saved = await chrome.storage.local.get(["veSavedTargets"]);
  veState.savedTargets = Array.isArray(saved.veSavedTargets) ? saved.veSavedTargets : [];
  renderVeSavedTargets();
  renderSelectedElement();
  renderVeLog();
}

async function saveVeTarget() {
  const info = veState.selectedInfo;
  if (!info) return;
  const name = $("veTemplateName").value.trim() || `${info.domain} · ${info.tagName}`;
  const record = {
    id: `ve-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    selector: info.selector,
    domain: info.domain,
    pageUrl: info.pageUrl,
    pageTitle: info.pageTitle,
    tagName: info.tagName,
    savedAt: new Date().toISOString()
  };
  veState.savedTargets.unshift(record);
  veState.savedTargets = veState.savedTargets.slice(0, 100);
  await chrome.storage.local.set({ veSavedTargets: veState.savedTargets });
  renderVeSavedTargets();
  addVeLog("保存元素定位", `${name} · ${info.selector}`);
  setVeStatus("元素定位已保存到本地定位库。");
}

function renderVeSavedTargets() {
  const host = $("veSavedTargets");
  if (!host) return;
  host.replaceChildren();
  if (!veState.savedTargets.length) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "还没有保存的元素定位。";
    host.appendChild(empty);
    return;
  }
  for (const record of veState.savedTargets) {
    const row = document.createElement("div");
    row.className = "ve-saved-item";
    const main = document.createElement("div");
    main.className = "ve-saved-main";
    const name = document.createElement("div");
    name.className = "ve-saved-name";
    name.textContent = record.name;
    const meta = document.createElement("div");
    meta.className = "ve-saved-meta";
    meta.textContent = `${record.domain} · ${record.selector}`;
    main.append(name, meta);

    const buttons = document.createElement("div");
    buttons.className = "ve-saved-buttons";
    const locate = document.createElement("button");
    locate.className = "ve-mini-button";
    locate.type = "button";
    locate.textContent = "定位";
    locate.addEventListener("click", () => restoreVeTarget(record));
    const remove = document.createElement("button");
    remove.className = "ve-mini-button danger";
    remove.type = "button";
    remove.textContent = "删除";
    remove.addEventListener("click", () => deleteVeTarget(record.id));
    buttons.append(locate, remove);
    row.append(main, buttons);
    host.appendChild(row);
  }
}

async function restoreVeTarget(record) {
  try {
    const tab = await getVeActiveTab();
    if (tab.url && new URL(tab.url).hostname !== record.domain) {
      if (!window.confirm(`保存的元素来自 ${record.domain}，当前页面是 ${new URL(tab.url).hostname}。仍尝试使用定位器吗？`)) return;
    }
    await ensureVeContent(tab.id);
    veState.tabId = tab.id;
    const result = await browserAutomation.sendMessage(tab.id, {
      type: "VE_RESTORE_SELECTOR",
      selector: record.selector
    });
    if (!result?.ok) throw new Error(result?.error || "定位失败。");
    veState.selectedInfo = result.info;
    renderSelectedElement();
    addVeLog("恢复元素定位", record.name);
    setVeStatus("已在当前页面找到并高亮保存的元素。");
  } catch (error) { setVeStatus(`恢复失败：${error.message}`, true); }
}

async function deleteVeTarget(id) {
  veState.savedTargets = veState.savedTargets.filter((item) => item.id !== id);
  await chrome.storage.local.set({ veSavedTargets: veState.savedTargets });
  renderVeSavedTargets();
  setVeStatus("已从定位库删除。");
}

function clearVeLog() {
  veState.actionLog = [];
  renderVeLog();
}

$("engineBack").addEventListener("click", showBoard);
$("veStartPicker").addEventListener("click", startVePicker);
$("veHighlight").addEventListener("click", veHighlight);
$("veClear").addEventListener("click", veClear);
$("veFill").addEventListener("click", veFill);
$("veClick").addEventListener("click", veClick);
$("veCopySelector").addEventListener("click", veCopySelector);
$("veSaveTemplate").addEventListener("click", saveVeTarget);
$("veClearLog").addEventListener("click", clearVeLog);


// Automation Runtime V1.3
const wfState = {
  workflows: [],
  savedTargets: [],
  steps: [],
  currentWorkflowId: null,
  scopePath: [],
  running: false,
  stopRequested: false,
  runTabId: null,
  runLog: [],
  completedUnits: 0,
  totalUnits: 0,
  runId: null,
  selectedNodeId: null,
  connectFromId: null,
  connectMode: false,
  zoom: 1,
  activeNodeId: null,
  errorNodeId: null
};

const WF_ACTIONS = {
  highlight: "定位并高亮",
  fill: "填写内容（替换）",
  append: "追加内容",
  click: "点击元素（需确认）",
  "verify-visible": "检查元素可见",
  "verify-enabled": "检查元素可用",
  "verify-text": "检查元素文本",
  "wait-element": "等待元素出现",
  "wait-navigation": "等待页面导航",
  wait: "等待指定时间",
  if: "IF 条件分支",
  repeat: "LOOP 循环",
  checkpoint: "人工确认 / 暂停点"
};

function wfStatus(message, error = false) {
  $("wfStatus").textContent = message;
  $("wfStatus").style.color = error ? "#b34b4b" : "#16835d";
}

function wfLog(message, type = "success") {
  wfState.runLog.unshift({ message, type, at: new Date().toLocaleTimeString() });
  wfState.runLog = wfState.runLog.slice(0, 80);
  renderWfLog();
}

function renderWfLog() {
  const host = $("wfRunLog");
  if (!host) return;
  host.replaceChildren();
  if (!wfState.runLog.length) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "尚无执行记录。";
    host.appendChild(empty);
    return;
  }
  for (const entry of wfState.runLog) {
    const row = document.createElement("div");
    row.className = `wf-log-entry ${entry.type}`;
    row.textContent = `${entry.at} · ${entry.message}`;
    host.appendChild(row);
  }
}

function wfCountUnits(steps) {
  return (steps || []).reduce((sum, step) => {
    if (step.action === "if") {
      return sum + 1 + wfCountUnits(step.thenSteps) + wfCountUnits(step.elseSteps);
    }
    if (step.action === "repeat") {
      return sum + 1 + (Math.max(1, Math.min(20, Number(step.repeatCount) || 1)) * wfCountUnits(step.children));
    }
    return sum + 1;
  }, 0);
}

function updateWfProgress() {
  const total = Math.max(1, wfState.totalUnits);
  const completed = Math.min(wfState.completedUnits, total);
  $("wfProgressBar").style.width = `${Math.round(completed / total * 100)}%`;
  $("wfProgressText").textContent = `${completed} / ${wfState.totalUnits} 个执行单元`;
}

async function persistWfSnapshot(status) {
  const snapshot = {
    runId: wfState.runId,
    workflowId: wfState.currentWorkflowId,
    workflowName: $("wfName")?.value?.trim() || "未命名工作流",
    status,
    updatedAt: new Date().toISOString(),
    completedUnits: wfState.completedUnits,
    totalUnits: wfState.totalUnits,
    log: wfState.runLog.slice(0, 80)
  };
  await chrome.storage.local.set({ wfRunSnapshot: snapshot });
}

function getWfScopeArray(path = wfState.scopePath) {
  let list = wfState.steps;
  for (const segment of path) {
    const node = list.find((item) => item.id === segment.id);
    if (!node) return null;
    if (segment.slot === "then") list = node.thenSteps || (node.thenSteps = []);
    else if (segment.slot === "else") list = node.elseSteps || (node.elseSteps = []);
    else if (segment.slot === "children") list = node.children || (node.children = []);
    else return null;
  }
  return list;
}

function collectWfScopes(steps, path = [], label = "主流程", output = []) {
  output.push({ path, label });
  for (const step of steps || []) {
    if (step.action === "if") {
      collectWfScopes(step.thenSteps || [], [...path, { id: step.id, slot: "then" }], `${label} / IF「${step.targetName || "条件"}」`, output);
      collectWfScopes(step.elseSteps || [], [...path, { id: step.id, slot: "else" }], `${label} / ELSE「${step.targetName || "条件"}」`, output);
    } else if (step.action === "repeat") {
      collectWfScopes(step.children || [], [...path, { id: step.id, slot: "children" }], `${label} / LOOP ×${step.repeatCount || 1}`, output);
    }
  }
  return output;
}

function renderWfScopes() {
  const select = $("wfScope");
  const wanted = JSON.stringify(wfState.scopePath);
  select.replaceChildren();
  for (const scope of collectWfScopes(wfState.steps)) {
    const option = document.createElement("option");
    option.value = JSON.stringify(scope.path);
    option.textContent = scope.label;
    select.appendChild(option);
  }
  if ([...select.options].some((option) => option.value === wanted)) select.value = wanted;
  else {
    wfState.scopePath = [];
    select.value = "[]";
  }
}

function renderWfTargetOptions() {
  const select = $("wfTarget");
  const previous = select.value;
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = wfState.savedTargets.length ? "选择已保存的元素定位" : "先保存一个元素定位";
  select.appendChild(placeholder);
  for (const target of wfState.savedTargets) {
    const option = document.createElement("option");
    option.value = target.id;
    option.textContent = `${target.name} · ${target.domain}`;
    select.appendChild(option);
  }
  if (wfState.savedTargets.some((target) => target.id === previous)) select.value = previous;
}

function renderWfWorkflowOptions() {
  const select = $("wfSavedSelect");
  const previous = select.value;
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "选择已保存工作流";
  select.appendChild(placeholder);
  for (const workflow of wfState.workflows) {
    const option = document.createElement("option");
    option.value = workflow.id;
    option.textContent = `${workflow.name} (${workflow.steps.length} 步)`;
    select.appendChild(option);
  }
  if (wfState.workflows.some((workflow) => workflow.id === previous)) select.value = previous;
}

function renderWfSteps() {
  const host = $("wfSteps");
  host.replaceChildren();
  const total = wfState.steps.length;
  $("wfStepCount").textContent = `${total} 个顶层步骤`;
  renderWfScopes();

  if (!total) {
    const empty = document.createElement("div");
    empty.className = "ve-empty";
    empty.textContent = "还没有步骤。先添加一个操作。";
    host.appendChild(empty);
    renderWfCanvas();
    renderWfInspector();
    return;
  }

  function renderList(container, list, parentPath, emptyText = "此分支暂时为空。") {
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "ve-empty";
      empty.textContent = emptyText;
      container.appendChild(empty);
      return;
    }

    list.forEach((step, index) => {
      const row = document.createElement("div");
      row.className = `wf-step ${step.action === "if" ? "control-step" : ""} ${step.action === "repeat" ? "loop-step" : ""}`;

      const number = document.createElement("span");
      number.className = "wf-step-index";
      number.textContent = String(index + 1);

      const main = document.createElement("div");
      main.className = "wf-step-main";
      const title = document.createElement("div");
      title.className = "wf-step-title";
      title.textContent = WF_ACTIONS[step.action] || step.action;
      const detail = document.createElement("div");
      detail.className = "wf-step-detail";

      if (step.action === "if") {
        const conditionName = step.conditionType === "text" ? `文本包含「${step.value || ""}」`
          : step.conditionType === "enabled" ? "元素可用" : "元素可见";
        detail.textContent = `${step.targetName || "目标元素"} · ${conditionName}`;
      } else if (step.action === "repeat") {
        detail.textContent = `循环 ${step.repeatCount || 1} 次`;
      } else if (step.action === "wait") {
        detail.textContent = `等待 ${step.delayMs} ms`;
      } else if (step.action === "wait-navigation") {
        detail.textContent = step.value ? `等待 URL 包含：${step.value}` : "等待当前标签页 URL 发生变化";
      } else if (step.action === "checkpoint") {
        detail.textContent = "执行时暂停并等待人工确认";
      } else {
        detail.textContent = `${step.targetName || "目标元素"} · ${step.domain || ""}${step.value ? `\n${step.value.slice(0, 100)}` : ""}`;
      }

      const meta = document.createElement("div");
      meta.className = "wf-step-meta";
      if (step.timeoutMs) {
        const timeoutChip = document.createElement("span");
        timeoutChip.className = "wf-step-chip";
        timeoutChip.textContent = `超时 ${step.timeoutMs}ms`;
        meta.appendChild(timeoutChip);
      }
      if (step.retryCount) {
        const retryChip = document.createElement("span");
        retryChip.className = "wf-step-chip warn";
        retryChip.textContent = `重试 ${step.retryCount} 次`;
        meta.appendChild(retryChip);
      }
      if (step.action === "if") {
        const chip = document.createElement("span");
        chip.className = "wf-step-chip if";
        chip.textContent = "IF / ELSE";
        meta.appendChild(chip);
      }
      if (step.action === "repeat") {
        const chip = document.createElement("span");
        chip.className = "wf-step-chip loop";
        chip.textContent = `LOOP ×${step.repeatCount}`;
        meta.appendChild(chip);
      }
      main.append(title, detail, meta);

      const actions = document.createElement("div");
      actions.className = "wf-step-actions";
      const up = document.createElement("button");
      up.type = "button"; up.textContent = "↑"; up.title = "上移";
      up.disabled = index === 0 || wfState.running;
      up.addEventListener("click", () => moveWfStep(parentPath, index, -1));
      const down = document.createElement("button");
      down.type = "button"; down.textContent = "↓"; down.title = "下移";
      down.disabled = index === list.length - 1 || wfState.running;
      down.addEventListener("click", () => moveWfStep(parentPath, index, 1));
      const remove = document.createElement("button");
      remove.type = "button"; remove.textContent = "×"; remove.title = "删除";
      remove.disabled = wfState.running;
      remove.addEventListener("click", () => removeWfStep(parentPath, index));
      actions.append(up, down, remove);
      row.append(number, main, actions);
      container.appendChild(row);

      if (step.action === "if") {
        const thenWrap = document.createElement("div");
        thenWrap.className = "wf-step-children";
        const thenLabel = document.createElement("div");
        thenLabel.className = "wf-scope-label";
        thenLabel.textContent = "THEN · 条件成立";
        thenWrap.appendChild(thenLabel);
        renderList(thenWrap, step.thenSteps || [], [...parentPath, { id: step.id, slot: "then" }], "THEN 分支为空：切换“插入位置”添加步骤。");
        container.appendChild(thenWrap);

        const elseWrap = document.createElement("div");
        elseWrap.className = "wf-step-children else-branch";
        const elseLabel = document.createElement("div");
        elseLabel.className = "wf-scope-label";
        elseLabel.textContent = "ELSE · 条件不成立";
        elseWrap.appendChild(elseLabel);
        renderList(elseWrap, step.elseSteps || [], [...parentPath, { id: step.id, slot: "else" }], "ELSE 分支为空：切换“插入位置”添加步骤。");
        container.appendChild(elseWrap);
      } else if (step.action === "repeat") {
        const loopWrap = document.createElement("div");
        loopWrap.className = "wf-step-children";
        const loopLabel = document.createElement("div");
        loopLabel.className = "wf-scope-label";
        loopLabel.textContent = `LOOP BODY · 重复 ${step.repeatCount || 1} 次`;
        loopWrap.appendChild(loopLabel);
        renderList(loopWrap, step.children || [], [...parentPath, { id: step.id, slot: "children" }], "循环体为空：切换“插入位置”添加步骤。");
        container.appendChild(loopWrap);
      }
    });
  }

  renderList(host, wfState.steps, []);
  renderWfCanvas();
  renderWfInspector();
}

function moveWfStep(path, index, delta) {
  const list = getWfScopeArray(path);
  if (!list) return;
  const next = index + delta;
  if (next < 0 || next >= list.length) return;
  [list[index], list[next]] = [list[next], list[index]];
  renderWfSteps();
}

function removeWfStep(path, index) {
  const list = getWfScopeArray(path);
  if (!list) return;
  list.splice(index, 1);
  renderWfSteps();
}

async function loadWorkflowData() {
  const saved = await chrome.storage.local.get(["veSavedTargets", "veWorkflows", "wfRunSnapshot"]);
  wfState.savedTargets = Array.isArray(saved.veSavedTargets) ? saved.veSavedTargets : [];
  wfState.workflows = Array.isArray(saved.veWorkflows) ? saved.veWorkflows : [];
  renderWfTargetOptions();
  renderWfWorkflowOptions();
  renderWfSteps();
  updateWfActionFields();
  updateWfControls();
  wfState.runLog = Array.isArray(saved.wfRunSnapshot?.log) ? saved.wfRunSnapshot.log : [];
  wfState.selectedNodeId = null;
  wfState.connectFromId = null;
  renderWfLog();
  renderWfSteps();
  if (saved.wfRunSnapshot?.updatedAt) {
    const stamp = new Date(saved.wfRunSnapshot.updatedAt).toLocaleString();
    wfStatus(`上次运行：${saved.wfRunSnapshot.status} · ${stamp}。不会自动恢复执行，请人工确认后重新运行。`);
  }
}

function updateWfActionFields() {
  const action = $("wfAction").value;
  const valueActions = ["fill", "append", "verify-text", "wait-navigation"];
  const showIfText = action === "if" && $("wfConditionType").value === "text";
  $("wfValueGroup").classList.toggle("hidden", !(valueActions.includes(action) || showIfText));
  $("wfConditionGroup").classList.toggle("hidden", action !== "if");
  $("wfWaitGroup").classList.toggle("hidden", action !== "wait");
  $("wfRepeatGroup").classList.toggle("hidden", action !== "repeat");
  const targetDisabled = ["wait", "wait-navigation", "repeat", "checkpoint"].includes(action);
  $("wfTarget").disabled = targetDisabled;
  if (action === "wait-navigation") $("wfValue").placeholder = "可选：等待 URL 包含的片段，例如 /dashboard";
  else if (action === "verify-text") $("wfValue").placeholder = "填写目标元素文本必须包含的内容";
  else $("wfValue").placeholder = "填写要输入的内容……";
}

function updateWfControls() {
  $("wfRun").disabled = wfState.running || wfState.steps.length === 0;
  $("wfStop").disabled = !wfState.running;
  $("wfSave").disabled = wfState.running;
  $("wfAddStep").disabled = wfState.running;
  $("wfRunState").textContent = wfState.running ? "执行中" : "待命";
  renderWfSteps();
}

function addWfStep() {
  const action = $("wfAction").value;
  const scope = getWfScopeArray(wfState.scopePath);
  if (!scope) {
    wfStatus("插入位置已经失效，请重新选择主流程或分支。", true);
    return;
  }

  const targetRequired = [
    "highlight", "fill", "append", "click", "verify-visible", "verify-enabled",
    "verify-text", "wait-element", "if"
  ].includes(action);
  const target = wfState.savedTargets.find((item) => item.id === $("wfTarget").value);
  if (targetRequired && !target) {
    wfStatus("此操作需要先选择一个已保存的元素定位。", true);
    return;
  }

  const conditionType = $("wfConditionType").value;
  const value = $("wfValue").value;
  if (["fill", "append"].includes(action) && !value) {
    wfStatus("请填写要输入的内容。", true);
    return;
  }
  if ((action === "verify-text" || (action === "if" && conditionType === "text")) && !value.trim()) {
    wfStatus("文本判断需要填写预期包含的文字。", true);
    return;
  }
  if (action === "repeat" && (!Number.isFinite(Number($("wfRepeatCount").value)) ||
      Number($("wfRepeatCount").value) < 1 || Number($("wfRepeatCount").value) > 20)) {
    wfStatus("循环次数必须在 1–20 之间。", true);
    return;
  }

  const timeoutMs = Math.max(500, Math.min(120000, Number($("wfTimeout").value) || 10000));
  const retryCount = action === "click" || action === "checkpoint"
    ? 0 : Math.max(0, Math.min(5, Number($("wfRetries").value) || 0));

  let step;
  if (action === "if") {
    step = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      action: "if",
      targetId: target.id,
      targetName: target.name,
      domain: target.domain,
      pageUrl: target.pageUrl || "",
      selector: target.selector,
      conditionType,
      value: conditionType === "text" ? value : "",
      thenSteps: [],
      elseSteps: [],
      timeoutMs,
      retryCount
    };
  } else if (action === "repeat") {
    step = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      action: "repeat",
      repeatCount: Math.max(1, Math.min(20, Number($("wfRepeatCount").value) || 1)),
      children: []
    };
  } else {
    step = {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      action,
      targetId: target?.id || null,
      targetName: target?.name || "",
      domain: target?.domain || "",
      pageUrl: target?.pageUrl || "",
      selector: target?.selector || "",
      value,
      delayMs: Math.max(100, Math.min(120000, Number($("wfWait").value) || 1000)),
      timeoutMs,
      retryCount
    };
  }

  scope.push(step);
  if (action === "if") wfState.scopePath = [...wfState.scopePath, { id: step.id, slot: "then" }];
  if (action === "repeat") wfState.scopePath = [...wfState.scopePath, { id: step.id, slot: "children" }];
  renderWfSteps();
  updateWfControls();
  wfStatus(`已添加：${WF_ACTIONS[action]}。可以继续在当前分支或循环体内添加步骤。`);
}

async function saveWorkflow() {
  if (!wfState.steps.length) {
    wfStatus("至少添加一个步骤后才能保存。", true);
    return;
  }
  const name = $("wfName").value.trim() || "未命名工作流";
  const existing = wfState.workflows.find((item) => item.id === wfState.currentWorkflowId);
  const record = {
    id: existing?.id || `workflow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    version: 3,
    name,
    steps: structuredClone(wfState.steps),
    updatedAt: new Date().toISOString()
  };
  if (existing) wfState.workflows = wfState.workflows.map((item) => item.id === existing.id ? record : item);
  else {
    wfState.workflows.unshift(record);
    wfState.currentWorkflowId = record.id;
  }
  await chrome.storage.local.set({ veWorkflows: wfState.workflows });
  renderWfWorkflowOptions();
  $("wfSavedSelect").value = record.id;
  wfStatus(`工作流「${name}」已保存到本地。`);
}

function loadSelectedWorkflow() {
  const id = $("wfSavedSelect").value;
  const record = wfState.workflows.find((item) => item.id === id);
  if (!record) {
    wfStatus("请先选择一个已保存的工作流。", true);
    return;
  }
  wfState.currentWorkflowId = record.id;
  wfState.steps = structuredClone(record.steps || []);
  wfState.scopePath = [];
  wfState.selectedNodeId = null;
  wfState.connectFromId = null;
  $("wfName").value = record.name;
  renderWfSteps();
  updateWfControls();
  wfStatus(`已载入「${record.name}」，共 ${wfCountUnits(wfState.steps)} 个执行单元。`);
}

function newWorkflow() {
  if (wfState.running) return;
  wfState.currentWorkflowId = null;
  wfState.steps = [];
  wfState.scopePath = [];
  wfState.selectedNodeId = null;
  wfState.connectFromId = null;
  $("wfName").value = "新建网页操作流程";
  $("wfSavedSelect").value = "";
  renderWfSteps();
  updateWfControls();
  wfStatus("已新建空白工作流。");
}

async function deleteSelectedWorkflow() {
  const id = $("wfSavedSelect").value;
  const record = wfState.workflows.find((item) => item.id === id);
  if (!record) {
    wfStatus("请先选择要删除的工作流。", true);
    return;
  }
  if (!window.confirm(`确定删除工作流「${record.name}」？`)) return;
  wfState.workflows = wfState.workflows.filter((item) => item.id !== id);
  await chrome.storage.local.set({ veWorkflows: wfState.workflows });
  if (wfState.currentWorkflowId === id) newWorkflow();
  renderWfWorkflowOptions();
  wfStatus(`已删除「${record.name}」。`);
}

// Visual Workflow Designer V1.4
const wfSvgNS = "http://www.w3.org/2000/svg";

function wfCurrentScope() {
  return getWfScopeArray(wfState.scopePath) || [];
}

function wfNodeById(id) {
  return wfCurrentScope().find((step) => step.id === id) || null;
}

function wfNodeType(step) {
  if (step.action === "if") return "condition";
  if (step.action === "repeat") return "loop";
  return "action";
}

function wfNodeIcon(step) {
  if (step.action === "if") return "IF";
  if (step.action === "repeat") return "↻";
  if (step.action === "click") return "↗";
  if (step.action === "fill" || step.action === "append") return "T";
  if (step.action.startsWith("verify")) return "✓";
  if (step.action.startsWith("wait")) return "◷";
  if (step.action === "checkpoint") return "Ⅱ";
  if (step.action === "highlight") return "◎";
  return "•";
}

function wfNodeDescription(step) {
  if (step.action === "if") {
    const condition = step.conditionType === "text" ? `文本包含「${step.value || ""}」`
      : step.conditionType === "enabled" ? "目标元素可用" : "目标元素可见";
    return `${step.targetName || "未命名目标"} · ${condition}`;
  }
  if (step.action === "repeat") return `循环 ${step.repeatCount || 1} 次`;
  if (step.action === "wait") return `等待 ${step.delayMs || 1000} ms`;
  if (step.action === "wait-navigation") return step.value ? `URL 包含：${step.value}` : "等待当前标签页 URL 变化";
  if (step.action === "checkpoint") return "需要人工确认后继续";
  return `${step.targetName || "未绑定元素"}${step.value ? ` · ${String(step.value).slice(0, 48)}` : ""}`;
}

function wfEnsureNodePositions(list) {
  list.forEach((step, index) => {
    if (!step.ui || !Number.isFinite(step.ui.x) || !Number.isFinite(step.ui.y)) {
      step.ui = { x: 48 + index * 270, y: 72 };
    }
  });
}

function wfCanvasScopeLabel() {
  const scopes = collectWfScopes(wfState.steps);
  const current = JSON.stringify(wfState.scopePath);
  return scopes.find((scope) => JSON.stringify(scope.path) === current)?.label || "当前流程区域";
}

function renderWfCanvas() {
  const stage = $("wfCanvasStage");
  const nodesHost = $("wfCanvasNodes");
  const svg = $("wfCanvasEdges");
  if (!stage || !nodesHost || !svg) return;

  const list = wfCurrentScope();
  wfEnsureNodePositions(list);
  nodesHost.replaceChildren();
  svg.replaceChildren();

  if (!list.length) {
    stage.style.width = "680px";
    stage.style.height = "250px";
    const empty = document.createElement("div");
    empty.className = "wf-canvas-empty";
    empty.textContent = "此流程区域还没有节点。使用下方「添加节点」创建第一个节点。";
    nodesHost.appendChild(empty);
    stage.style.transform = `scale(${wfState.zoom})`;
    return;
  }

  const nodeW = 210;
  const nodeH = 108;
  const maxX = Math.max(...list.map((step) => step.ui.x + nodeW + 70), 680);
  const maxY = Math.max(...list.map((step) => step.ui.y + nodeH + 80), 250);
  stage.style.width = `${maxX}px`;
  stage.style.height = `${maxY}px`;
  stage.style.transform = `scale(${wfState.zoom})`;
  svg.setAttribute("width", String(maxX));
  svg.setAttribute("height", String(maxY));
  svg.setAttribute("viewBox", `0 0 ${maxX} ${maxY}`);

  const defs = document.createElementNS(wfSvgNS, "defs");
  const marker = document.createElementNS(wfSvgNS, "marker");
  marker.setAttribute("id", "wfArrowHead");
  marker.setAttribute("markerWidth", "8");
  marker.setAttribute("markerHeight", "8");
  marker.setAttribute("refX", "6");
  marker.setAttribute("refY", "3");
  marker.setAttribute("orient", "auto");
  const arrow = document.createElementNS(wfSvgNS, "path");
  arrow.setAttribute("d", "M0,0 L0,6 L7,3 z");
  arrow.setAttribute("fill", "#aeb9cc");
  marker.appendChild(arrow);
  defs.appendChild(marker);
  svg.appendChild(defs);

  // The current structured scope is a single ordered lane. Connections are
  // represented by adjacent nodes; manual linking reorders the lane.
  for (let index = 0; index < list.length - 1; index++) {
    const from = list[index];
    const to = list[index + 1];
    const x1 = from.ui.x + nodeW;
    const y1 = from.ui.y + 53;
    const x2 = to.ui.x;
    const y2 = to.ui.y + 53;
    const curve = Math.max(35, Math.abs(x2 - x1) * .45);
    const path = document.createElementNS(wfSvgNS, "path");
    path.setAttribute("d", `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`);
    path.setAttribute("class", "wf-edge");
    path.setAttribute("marker-end", "url(#wfArrowHead)");
    svg.appendChild(path);
  }

  for (const step of list) {
    const card = document.createElement("article");
    const type = wfNodeType(step);
    card.className = `wf-node ${type}${wfState.selectedNodeId === step.id ? " selected" : ""}${wfState.activeNodeId === step.id ? " running" : ""}${wfState.errorNodeId === step.id ? " failed" : ""}`;
    card.dataset.nodeId = step.id;
    card.style.left = `${step.ui.x}px`;
    card.style.top = `${step.ui.y}px`;

    const input = document.createElement("button");
    input.type = "button";
    input.className = "wf-node-port in";
    input.title = "连接到此节点";
    input.setAttribute("aria-label", "输入端口");
    input.addEventListener("click", (event) => {
      event.stopPropagation();
      wfConnectToNode(step.id);
    });

    const output = document.createElement("button");
    output.type = "button";
    output.className = `wf-node-port out${wfState.connectFromId === step.id ? " pending" : ""}`;
    output.title = "从此节点输出";
    output.setAttribute("aria-label", "输出端口");
    output.addEventListener("click", (event) => {
      event.stopPropagation();
      wfConnectFromNode(step.id);
    });

    const head = document.createElement("div");
    head.className = "wf-node-head";
    const icon = document.createElement("span");
    icon.className = "wf-node-icon";
    icon.textContent = wfNodeIcon(step);
    const title = document.createElement("span");
    title.className = "wf-node-title";
    title.textContent = step.nodeName || WF_ACTIONS[step.action] || step.action;
    const status = document.createElement("span");
    status.className = "wf-node-status";
    status.textContent = wfState.activeNodeId === step.id ? "RUNNING" : wfState.errorNodeId === step.id ? "ERROR" : "NODE";
    head.append(icon, title, status);

    const body = document.createElement("div");
    body.className = "wf-node-body";
    body.textContent = wfNodeDescription(step);

    const footer = document.createElement("div");
    footer.className = "wf-node-footer";
    if (step.action === "if") {
      const thenButton = document.createElement("button");
      thenButton.type = "button";
      thenButton.textContent = `THEN · ${(step.thenSteps || []).length}`;
      thenButton.addEventListener("click", (event) => {
        event.stopPropagation();
        wfEnterScope(step.id, "then");
      });
      const elseButton = document.createElement("button");
      elseButton.type = "button";
      elseButton.textContent = `ELSE · ${(step.elseSteps || []).length}`;
      elseButton.addEventListener("click", (event) => {
        event.stopPropagation();
        wfEnterScope(step.id, "else");
      });
      footer.append(thenButton, elseButton);
    } else if (step.action === "repeat") {
      const bodyButton = document.createElement("button");
      bodyButton.type = "button";
      bodyButton.textContent = `LOOP BODY · ${(step.children || []).length}`;
      bodyButton.addEventListener("click", (event) => {
        event.stopPropagation();
        wfEnterScope(step.id, "children");
      });
      footer.appendChild(bodyButton);
    } else {
      const meta = document.createElement("span");
      meta.textContent = step.domain || (step.action === "wait" ? "DELAY" : "ACTION");
      meta.style.cssText = "font-size:8px;color:#9aa4b5;align-self:center";
      footer.appendChild(meta);
    }

    card.append(input, output, head, body, footer);
    card.addEventListener("click", () => {
      wfState.selectedNodeId = step.id;
      renderWfCanvas();
      renderWfInspector();
    });
    head.addEventListener("pointerdown", (event) => startWfNodeDrag(event, step.id));
    nodesHost.appendChild(card);
  }

  if (wfState.connectMode) {
    $("wfCanvasHint").textContent = wfState.connectFromId
      ? "已选择输出节点。现在点击目标节点左侧输入端口完成连接。连接会调整当前流程区域中的执行顺序。"
      : "连线模式已开启：点击源节点右侧输出端口，再点击目标节点左侧输入端口。";
  } else {
    $("wfCanvasHint").textContent = `当前区域：${wfCanvasScopeLabel()}。拖动节点调整布局；连线模式下可重新排列节点执行顺序。`;
  }
}

function startWfNodeDrag(event, nodeId) {
  if (wfState.connectMode || event.button !== 0) return;
  const step = wfNodeById(nodeId);
  if (!step) return;
  wfState.selectedNodeId = nodeId;
  renderWfInspector();

  const startX = event.clientX;
  const startY = event.clientY;
  const originalX = step.ui?.x || 0;
  const originalY = step.ui?.y || 0;
  const move = (moveEvent) => {
    const current = wfNodeById(nodeId);
    if (!current) return;
    current.ui = {
      x: Math.max(12, Math.round(originalX + (moveEvent.clientX - startX) / wfState.zoom)),
      y: Math.max(12, Math.round(originalY + (moveEvent.clientY - startY) / wfState.zoom))
    };
    const card = $("wfCanvasNodes").querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`);
    if (card) {
      card.style.left = `${current.ui.x}px`;
      card.style.top = `${current.ui.y}px`;
    }
    wfRedrawEdgesOnly();
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    renderWfCanvas();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up, { once: true });
  event.preventDefault();
}

function wfRedrawEdgesOnly() {
  const svg = $("wfCanvasEdges");
  const list = wfCurrentScope();
  if (!svg) return;
  svg.querySelectorAll(".wf-edge").forEach((node) => node.remove());
  for (let index = 0; index < list.length - 1; index++) {
    const from = list[index], to = list[index + 1];
    const x1 = from.ui.x + 210, y1 = from.ui.y + 53;
    const x2 = to.ui.x, y2 = to.ui.y + 53;
    const curve = Math.max(35, Math.abs(x2 - x1) * .45);
    const path = document.createElementNS(wfSvgNS, "path");
    path.setAttribute("d", `M ${x1} ${y1} C ${x1 + curve} ${y1}, ${x2 - curve} ${y2}, ${x2} ${y2}`);
    path.setAttribute("class", "wf-edge");
    path.setAttribute("marker-end", "url(#wfArrowHead)");
    svg.appendChild(path);
  }
}

function wfConnectFromNode(nodeId) {
  if (!wfState.connectMode) {
    wfStatus("请先开启「连线模式」。", true);
    return;
  }
  wfState.connectFromId = nodeId;
  renderWfCanvas();
}

function wfConnectToNode(targetId) {
  if (!wfState.connectMode || !wfState.connectFromId) {
    wfStatus("请先点击一个节点右侧的输出端口。", true);
    return;
  }
  const fromId = wfState.connectFromId;
  if (fromId === targetId) {
    wfStatus("不能将节点连接到自身。", true);
    return;
  }
  const list = wfCurrentScope();
  const fromIndex = list.findIndex((item) => item.id === fromId);
  const targetIndex = list.findIndex((item) => item.id === targetId);
  if (fromIndex < 0 || targetIndex < 0) {
    wfStatus("两个节点必须位于同一个流程区域。", true);
    return;
  }
  const [target] = list.splice(targetIndex, 1);
  const newFromIndex = list.findIndex((item) => item.id === fromId);
  list.splice(newFromIndex + 1, 0, target);
  wfState.connectFromId = null;
  wfState.selectedNodeId = targetId;
  wfState.connectMode = false;
  $("wfConnectMode").classList.remove("active");
  $("wfConnectMode").textContent = "连线模式";
  wfAutoLayout(false);
  renderWfSteps();
  wfStatus("节点连接完成：目标节点已接入源节点之后的执行顺序。");
}

function wfEnterScope(nodeId, slot) {
  const parent = wfNodeById(nodeId);
  if (!parent) return;
  wfState.scopePath = [...wfState.scopePath, { id: nodeId, slot }];
  wfState.selectedNodeId = null;
  wfState.connectFromId = null;
  renderWfSteps();
  $("wfCanvasViewport").scrollTop = 0;
  $("wfCanvasViewport").scrollLeft = 0;
}

function wfAutoLayout(showMessage = true) {
  const list = wfCurrentScope();
  list.forEach((step, index) => {
    step.ui = { x: 48 + index * 270, y: 72 };
  });
  renderWfSteps();
  if (showMessage) wfStatus("当前流程区域已自动布局。");
}

function wfSetZoom(deltaOrValue) {
  if (deltaOrValue === 0) wfState.zoom = 1;
  else wfState.zoom = Math.max(.65, Math.min(1.5, wfState.zoom + deltaOrValue));
  renderWfCanvas();
}

function wfFindStepInScope(path, nodeId) {
  const list = getWfScopeArray(path);
  return list?.find((step) => step.id === nodeId) || null;
}

function renderWfInspector() {
  const fields = $("wfInspectorFields");
  const empty = $("wfInspectorEmpty");
  if (!fields || !empty) return;
  const step = wfFindStepInScope(wfState.scopePath, wfState.selectedNodeId);
  if (!step) {
    fields.classList.add("hidden");
    empty.classList.remove("hidden");
    $("wfInspectorType").textContent = "未选择节点";
    return;
  }

  empty.classList.add("hidden");
  fields.classList.remove("hidden");
  $("wfInspectorType").textContent = WF_ACTIONS[step.action] || step.action;
  $("wfInspectorName").value = step.nodeName || WF_ACTIONS[step.action] || step.action;
  const targetSelect = $("wfInspectorTarget");
  targetSelect.replaceChildren();
  const noTarget = document.createElement("option");
  noTarget.value = "";
  noTarget.textContent = "不绑定元素";
  targetSelect.appendChild(noTarget);
  for (const target of wfState.savedTargets) {
    const option = document.createElement("option");
    option.value = target.id;
    option.textContent = `${target.name} · ${target.domain}`;
    targetSelect.appendChild(option);
  }
  targetSelect.value = step.targetId || "";
  $("wfInspectorValue").value = step.value || "";
  $("wfInspectorTimeout").value = step.timeoutMs || 10000;
  $("wfInspectorRetries").value = step.retryCount || 0;
  $("wfInspectorCondition").value = step.conditionType || "visible";
  $("wfInspectorRepeat").value = step.repeatCount || 3;

  const needsValue = ["fill", "append", "verify-text", "wait-navigation"].includes(step.action) ||
    (step.action === "if" && step.conditionType === "text");
  $("wfInspectorValueWrap").classList.toggle("hidden", !needsValue);
  $("wfInspectorConditionWrap").classList.toggle("hidden", step.action !== "if");
  $("wfInspectorRepeatWrap").classList.toggle("hidden", step.action !== "repeat");
  $("wfInspectorTarget").disabled = ["wait", "wait-navigation", "repeat", "checkpoint"].includes(step.action);
  $("wfInspectorThen").classList.toggle("hidden", step.action !== "if");
  $("wfInspectorElse").classList.toggle("hidden", step.action !== "if");
  $("wfInspectorBody").classList.toggle("hidden", step.action !== "repeat");
}

function saveWfInspector() {
  const step = wfFindStepInScope(wfState.scopePath, wfState.selectedNodeId);
  if (!step) return;
  const targetId = $("wfInspectorTarget").value;
  const target = wfState.savedTargets.find((item) => item.id === targetId);
  step.nodeName = $("wfInspectorName").value.trim() || WF_ACTIONS[step.action];
  if (target) {
    step.targetId = target.id;
    step.targetName = target.name;
    step.selector = target.selector;
    step.domain = target.domain;
    step.pageUrl = target.pageUrl || "";
  } else if (!["wait", "wait-navigation", "repeat", "checkpoint"].includes(step.action)) {
    step.targetId = null;
    step.targetName = "";
    step.selector = "";
    step.domain = "";
    step.pageUrl = "";
  }
  step.value = $("wfInspectorValue").value;
  step.timeoutMs = Math.max(500, Math.min(120000, Number($("wfInspectorTimeout").value) || 10000));
  step.retryCount = step.action === "click" || step.action === "checkpoint"
    ? 0 : Math.max(0, Math.min(5, Number($("wfInspectorRetries").value) || 0));
  if (step.action === "if") step.conditionType = $("wfInspectorCondition").value;
  if (step.action === "repeat") step.repeatCount = Math.max(1, Math.min(20, Number($("wfInspectorRepeat").value) || 3));
  renderWfSteps();
  wfStatus("节点属性已更新。记得保存工作流以持久化修改。");
}

function deleteSelectedWfNode() {
  const list = wfCurrentScope();
  const index = list.findIndex((step) => step.id === wfState.selectedNodeId);
  if (index < 0) return;
  list.splice(index, 1);
  wfState.selectedNodeId = null;
  renderWfSteps();
  wfStatus("节点已删除。");
}

function toggleWfConnectMode() {
  wfState.connectMode = !wfState.connectMode;
  wfState.connectFromId = null;
  $("wfConnectMode").classList.toggle("active", wfState.connectMode);
  $("wfConnectMode").textContent = wfState.connectMode ? "退出连线" : "连线模式";
  renderWfCanvas();
}

function exportWorkflowJson() {
  const payload = {
    format: "link-batch-workflow",
    version: 4,
    exportedAt: new Date().toISOString(),
    workflow: {
      name: $("wfName").value.trim() || "未命名工作流",
      steps: structuredClone(wfState.steps)
    }
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${payload.workflow.name.replace(/[\\/:*?"<>|]+/g, "_") || "workflow"}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  wfStatus("工作流 JSON 已导出。");
}

function validateImportedSteps(steps, depth = 0, counter = { count: 0 }) {
  if (!Array.isArray(steps)) throw new Error("工作流 steps 必须是数组。");
  if (depth > 6) throw new Error("导入失败：工作流嵌套超过 6 层。");
  const validActions = new Set(Object.keys(WF_ACTIONS));
  for (const step of steps) {
    counter.count++;
    if (counter.count > 500) throw new Error("导入失败：节点数量不能超过 500。");
    if (!step || typeof step !== "object" || !validActions.has(step.action)) {
      throw new Error("导入失败：发现不支持的节点类型。");
    }
    if (!step.id) step.id = `import-${Date.now()}-${counter.count}`;
    if (step.action === "if") {
      step.thenSteps = step.thenSteps || [];
      step.elseSteps = step.elseSteps || [];
      validateImportedSteps(step.thenSteps, depth + 1, counter);
      validateImportedSteps(step.elseSteps, depth + 1, counter);
    } else if (step.action === "repeat") {
      step.children = step.children || [];
      validateImportedSteps(step.children, depth + 1, counter);
    }
    step.ui = step.ui && Number.isFinite(step.ui.x) && Number.isFinite(step.ui.y)
      ? { x: Math.max(0, step.ui.x), y: Math.max(0, step.ui.y) }
      : null;
  }
  return counter.count;
}

async function importWorkflowJson(file) {
  try {
    const parsed = JSON.parse(await file.text());
    const record = parsed.workflow || parsed;
    if (!record || !Array.isArray(record.steps)) throw new Error("JSON 中没有找到 workflow.steps。");
    const steps = structuredClone(record.steps);
    const count = validateImportedSteps(steps);
    const name = String(record.name || "导入的工作流").slice(0, 100);
    const imported = {
      id: `workflow-import-${Date.now()}`,
      version: 4,
      name,
      steps,
      updatedAt: new Date().toISOString()
    };
    wfState.workflows.unshift(imported);
    wfState.currentWorkflowId = imported.id;
    wfState.steps = steps;
    wfState.scopePath = [];
    wfState.selectedNodeId = null;
    wfState.connectFromId = null;
    await chrome.storage.local.set({ veWorkflows: wfState.workflows });
    $("wfName").value = name;
    renderWfWorkflowOptions();
    $("wfSavedSelect").value = imported.id;
    renderWfSteps();
    updateWfControls();
    wfStatus(`已导入「${name}」，共 ${count} 个节点。`);
  } catch (error) {
    wfStatus(`导入失败：${error.message}`, true);
  } finally {
    $("wfImportFile").value = "";
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout(promise, timeoutMs, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message || `步骤超时（${timeoutMs}ms）`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function getTabById(tabId) {
  return await browserAutomation.getTab(tabId);
}

async function ensureWorkflowContent(tabId) {
  return await browserAutomation.injectScript(tabId, "visual-engine-content.js");
}

async function workflowMessage(tabId, message) {
  await ensureWorkflowContent(tabId);
  return await browserAutomation.sendMessage(tabId, message);
}

async function waitForTabNavigation(tabId, oldUrl, expectedPart, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (wfState.stopRequested) throw new Error("用户停止了工作流。");
    const tab = await getTabById(tabId);
    const currentUrl = tab.url || "";
    if (currentUrl && currentUrl !== oldUrl && (!expectedPart || currentUrl.includes(expectedPart))) {
      if (tab.status !== "complete") {
        const loadStart = Date.now();
        while (Date.now() - loadStart < Math.min(timeoutMs, 30000)) {
          if (wfState.stopRequested) throw new Error("用户停止了工作流。");
          const refreshed = await getTabById(tabId);
          if (refreshed.status === "complete") return refreshed;
          await sleep(200);
        }
      }
      return await getTabById(tabId);
    }
    await sleep(200);
  }
  throw new Error(`等待页面导航超时（${timeoutMs}ms）。`);
}

function collectWorkflowOrigins(steps, output = new Set()) {
  for (const step of steps || []) {
    if (step.pageUrl) {
      try { output.add(`${new URL(step.pageUrl).origin}/*`); } catch (_) {}
    } else if (step.domain) {
      output.add(`https://${step.domain}/*`);
    }
    if (step.action === "if") {
      collectWorkflowOrigins(step.thenSteps, output);
      collectWorkflowOrigins(step.elseSteps, output);
    } else if (step.action === "repeat") {
      collectWorkflowOrigins(step.children, output);
    }
  }
  return [...output];
}

async function assertTargetPage(tabId, step) {
  if (!step.selector || !step.pageUrl) return;
  const tab = await getTabById(tabId);
  const expectedOrigin = new URL(step.pageUrl).origin;
  let currentOrigin = "";
  try { currentOrigin = new URL(tab.url).origin; } catch (_) {}
  if (currentOrigin !== expectedOrigin) {
    throw new Error(`当前页面是 ${currentOrigin || "未知页面"}，但步骤「${step.targetName}」属于 ${expectedOrigin}。请添加“等待页面导航”步骤并确认跳转目标，或检查元素所属网站。`);
  }
}

async function checkWorkflowCondition(tabId, step) {
  await assertTargetPage(tabId, step);
  const mode = step.conditionType === "text" ? "text"
    : step.conditionType === "enabled" ? "enabled" : "visible";
  const result = await workflowMessage(tabId, {
    type: "VE_CHECK_SELECTOR",
    selector: step.selector,
    mode,
    expected: step.value
  });
  if (!result?.ok) throw new Error(result?.error || "IF 条件检查失败。");
  return !!result.passed;
}

async function runLeafAction(tabId, step) {
  if (wfState.stopRequested) throw new Error("用户停止了工作流。");

  if (step.action === "wait") {
    const started = Date.now();
    while (Date.now() - started < step.delayMs) {
      if (wfState.stopRequested) throw new Error("用户停止了工作流。");
      await sleep(Math.min(100, step.delayMs));
    }
    return;
  }

  if (step.action === "checkpoint") {
    const proceed = window.confirm("工作流到达人工确认点。\\n\\n请检查当前网页状态，确认后继续。");
    if (!proceed) {
      wfState.stopRequested = true;
      throw new Error("人工确认点选择停止。");
    }
    return;
  }

  if (step.action === "wait-navigation") {
    const tab = await getTabById(tabId);
    const before = tab.url || "";
    const after = await waitForTabNavigation(tabId, before, step.value || "", step.timeoutMs || 10000);
    wfLog(`页面导航完成：${after.url}`, "success");
    return;
  }

  if (step.action === "wait-element") {
    await assertTargetPage(tabId, step);
    const result = await workflowMessage(tabId, {
      type: "VE_WAIT_FOR_SELECTOR",
      selector: step.selector,
      timeoutMs: step.timeoutMs || 10000,
      visible: true
    });
    if (!result?.ok) throw new Error(result?.error || "等待元素失败。");
    return;
  }

  await assertTargetPage(tabId, step);

  if (["verify-visible", "verify-enabled", "verify-text"].includes(step.action)) {
    const mode = step.action === "verify-text" ? "text"
      : step.action === "verify-enabled" ? "enabled" : "visible";
    const result = await workflowMessage(tabId, {
      type: "VE_CHECK_SELECTOR",
      selector: step.selector,
      mode,
      expected: step.value
    });
    if (!result?.ok || !result?.passed) {
      throw new Error(`验证未通过：${step.targetName || step.selector}`);
    }
    return;
  }

  const restored = await workflowMessage(tabId, {
    type: "VE_RESTORE_SELECTOR",
    selector: step.selector
  });
  if (!restored?.ok) throw new Error(restored?.error || `无法定位元素：${step.targetName}`);

  if (step.action === "highlight") {
    const result = await browserAutomation.sendMessage(tabId, { type: "VE_HIGHLIGHT" });
    if (!result?.ok) throw new Error(result?.error || "高亮失败。");
  } else if (step.action === "fill" || step.action === "append") {
    const result = await browserAutomation.sendMessage(tabId, {
      type: "VE_FILL",
      value: step.value,
      mode: step.action === "append" ? "append" : "replace"
    });
    if (!result?.ok) throw new Error(result?.error || "填入失败。");
  } else if (step.action === "click") {
    const label = step.targetName || step.selector;
    if (!window.confirm(`工作流准备点击目标：${label}\\n\\n每次点击都需要人工确认。请检查当前页面和目标，再允许执行。`)) {
      wfState.stopRequested = true;
      throw new Error("点击步骤被用户取消。");
    }
    const result = await browserAutomation.sendMessage(tabId, { type: "VE_CLICK" });
    if (!result?.ok) throw new Error(result?.error || "点击失败。");
  }
}

async function executeLeafWithRetry(tabId, step, pathLabel) {
  const retries = step.action === "click" || step.action === "checkpoint"
    ? 0 : Math.max(0, Math.min(5, Number(step.retryCount) || 0));
  const timeoutMs = Math.max(500, Math.min(120000, Number(step.timeoutMs) || 10000));

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (wfState.stopRequested) throw new Error("用户停止了工作流。");
    try {
      const operation = runLeafAction(tabId, step);
      // wait / wait-element / wait-navigation have their own bounded timeout.
      if (["wait", "wait-element", "wait-navigation", "checkpoint"].includes(step.action)) {
        await operation;
      } else {
        await withTimeout(operation, timeoutMs, `${pathLabel} 超时（${timeoutMs}ms）`);
      }
      return;
    } catch (error) {
      if (wfState.stopRequested) throw error;
      if (attempt >= retries) throw error;
      wfLog(`${pathLabel} 第 ${attempt + 1} 次失败，${500 * (attempt + 1)}ms 后重试：${error.message}`, "wait");
      await sleep(500 * (attempt + 1));
    }
  }
}

async function executeWorkflowSteps(tabId, steps, depth = 0) {
  if (depth > 6) throw new Error("工作流嵌套超过 6 层，已停止以避免递归失控。");

  for (const step of steps || []) {
    if (wfState.stopRequested) throw new Error("用户停止了工作流。");
    const label = WF_ACTIONS[step.action] || step.action;
    wfState.activeNodeId = step.id;
    wfState.errorNodeId = null;
    renderWfCanvas();

    if (step.action === "if") {
      let condition = false;
      const retries = Math.max(0, Math.min(5, Number(step.retryCount) || 0));
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          condition = await withTimeout(
            checkWorkflowCondition(tabId, step),
            Math.max(500, Math.min(120000, Number(step.timeoutMs) || 10000)),
            `IF 条件检查超时：${step.targetName}`
          );
          break;
        } catch (error) {
          if (attempt >= retries) throw error;
          wfLog(`IF 条件检查失败，准备重试：${error.message}`, "wait");
          await sleep(500 * (attempt + 1));
        }
      }

      wfState.completedUnits += 1;
      const selected = condition ? (step.thenSteps || []) : (step.elseSteps || []);
      const skipped = condition ? (step.elseSteps || []) : (step.thenSteps || []);
      wfState.completedUnits += wfCountUnits(skipped);
      wfLog(`IF ${step.targetName || "条件"}：${condition ? "成立，执行 THEN" : "不成立，执行 ELSE"}`, "info");
      updateWfProgress();
      await persistWfSnapshot("running");
      await executeWorkflowSteps(tabId, selected, depth + 1);
      wfState.activeNodeId = null;
      renderWfCanvas();
      continue;
    }

    if (step.action === "repeat") {
      wfState.completedUnits += 1;
      const count = Math.max(1, Math.min(20, Number(step.repeatCount) || 1));
      wfLog(`开始 LOOP：重复 ${count} 次`, "info");
      updateWfProgress();
      for (let iteration = 1; iteration <= count; iteration++) {
        if (wfState.stopRequested) throw new Error("用户停止了工作流。");
        wfLog(`LOOP 第 ${iteration}/${count} 次`, "info");
        await executeWorkflowSteps(tabId, step.children || [], depth + 1);
      }
      wfState.activeNodeId = null;
      renderWfCanvas();
      continue;
    }

    wfStatus(`正在执行：${label}`);
    wfLog(`开始：${label}${step.targetName ? ` · ${step.targetName}` : ""}`, "info");
    try {
      await executeLeafWithRetry(tabId, step, label);
    } catch (error) {
      wfState.errorNodeId = step.id;
      wfState.activeNodeId = null;
      renderWfCanvas();
      throw error;
    }
    wfState.activeNodeId = null;
    renderWfCanvas();
    wfState.completedUnits += 1;
    updateWfProgress();
    await persistWfSnapshot("running");
    wfLog(`完成：${label}${step.targetName ? ` · ${step.targetName}` : ""}`, "success");
  }
}

async function runWorkflow() {
  if (wfState.running || !wfState.steps.length) return;

  // Request only the exact origins referenced by this workflow. This call
  // occurs directly from the Run button's user gesture.
  const origins = collectWorkflowOrigins(wfState.steps);
  let permissionPromise = Promise.resolve(true);
  if (origins.length && chrome.permissions?.request) {
    permissionPromise = chrome.permissions.request({ origins });
  }

  wfState.running = true;
  wfState.stopRequested = false;
  wfState.runLog = [];
  wfState.completedUnits = 0;
  wfState.totalUnits = wfCountUnits(wfState.steps);
  wfState.runId = `run-${Date.now()}`;
  wfState.activeNodeId = null;
  wfState.errorNodeId = null;
  updateWfControls();
  updateWfProgress();

  try {
    const granted = await permissionPromise;
    if (!granted) throw new Error("未获得工作流所需的网站访问权限。请授权后重新执行。");

    const tab = await getVeActiveTab();
    wfState.runTabId = tab.id;
    const startUrl = tab.url || "";
    wfLog(`开始执行「${$("wfName").value.trim() || "未命名工作流"}」`, "info");
    wfLog(`当前标签页：${startUrl}`, "info");
    await persistWfSnapshot("running");

    await executeWorkflowSteps(tab.id, wfState.steps, 0);

    if (wfState.stopRequested) {
      wfStatus("工作流已停止。已完成的网页操作不会自动回滚。", true);
      wfLog("工作流已停止。", "wait");
      await persistWfSnapshot("stopped");
    } else {
      wfState.completedUnits = wfState.totalUnits;
      updateWfProgress();
      wfStatus("工作流执行完成。请检查网页最终状态。");
      wfLog("工作流执行完成。", "success");
      await persistWfSnapshot("completed");
    }
  } catch (error) {
    const status = wfState.stopRequested ? "stopped" : "failed";
    wfStatus(`工作流${status === "stopped" ? "已停止" : "中断"}：${error.message}。已完成的操作不会自动回滚。`, true);
    wfLog(error.message, "error");
    await persistWfSnapshot(status);
  } finally {
    wfState.running = false;
    wfState.runTabId = null;
    updateWfControls();
  }
}

function stopWorkflow() {
  if (!wfState.running) return;
  wfState.stopRequested = true;
  wfStatus("正在停止工作流…");
  $("wfStop").disabled = true;
}

$("workflowBack").addEventListener("click", showBoard);
$("wfAction").addEventListener("change", updateWfActionFields);
$("wfConditionType").addEventListener("change", updateWfActionFields);
$("wfScope").addEventListener("change", () => {
  try { wfState.scopePath = JSON.parse($("wfScope").value || "[]"); }
  catch (_) { wfState.scopePath = []; }
  wfState.selectedNodeId = null;
  wfState.connectFromId = null;
  renderWfSteps();
});
$("wfAddStep").addEventListener("click", addWfStep);
$("wfSave").addEventListener("click", saveWorkflow);
$("wfLoad").addEventListener("click", loadSelectedWorkflow);
$("wfNew").addEventListener("click", newWorkflow);
$("wfDelete").addEventListener("click", deleteSelectedWorkflow);
$("wfConnectMode").addEventListener("click", toggleWfConnectMode);
$("wfAutoLayout").addEventListener("click", () => wfAutoLayout(true));
$("wfZoomIn").addEventListener("click", () => wfSetZoom(.1));
$("wfZoomOut").addEventListener("click", () => wfSetZoom(-.1));
$("wfZoomReset").addEventListener("click", () => wfSetZoom(0));
$("wfInspectorCondition").addEventListener("change", () => {
  const step = wfFindStepInScope(wfState.scopePath, wfState.selectedNodeId);
  const showText = step?.action === "if" && $("wfInspectorCondition").value === "text";
  $("wfInspectorValueWrap").classList.toggle("hidden",
    !(showText || ["fill", "append", "verify-text", "wait-navigation"].includes(step?.action)));
});
$("wfInspectorSave").addEventListener("click", saveWfInspector);
$("wfInspectorDelete").addEventListener("click", deleteSelectedWfNode);
$("wfInspectorThen").addEventListener("click", () => wfEnterScope(wfState.selectedNodeId, "then"));
$("wfInspectorElse").addEventListener("click", () => wfEnterScope(wfState.selectedNodeId, "else"));
$("wfInspectorBody").addEventListener("click", () => wfEnterScope(wfState.selectedNodeId, "children"));
$("wfExport").addEventListener("click", exportWorkflowJson);
$("wfImport").addEventListener("click", () => $("wfImportFile").click());
$("wfImportFile").addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (file) importWorkflowJson(file);
});
$("wfRun").addEventListener("click", runWorkflow);
$("wfStop").addEventListener("click", stopWorkflow);
updateWfActionFields();

packageState.installed = await packageManager.list();
for (const record of packageState.installed) {
  const manifest = record.current?.manifest;
  const validation = validatePluginManifest(manifest, { reservedIds: PM_RESERVED_PLUGIN_IDS });
  if (!validation.valid || pluginRuntime.getPlugin(manifest?.id)) {
    console.warn("[PluginPackageManager] 已跳过无效或冲突的已安装包：", manifest?.id, validation.errors);
    continue;
  }
  try {
    pluginRuntime.register(createDeclarativePluginDefinition(manifest));
  } catch (error) {
    console.warn("[PluginPackageManager] 恢复插件包失败：", manifest?.id, error);
  }
}
await pluginRuntime.initialize();
setPmRuntimeStatus(`插件运行时已就绪 · 已注册 ${pluginRuntime.list().length} 个插件。`);
pluginRuntime.subscribe(appendPluginRuntimeLog);
pluginRuntime.onChange = () => {
  renderPluginBoard();
  if (!$("pluginManagerView")?.classList.contains("hidden")) renderPluginManager();
};
renderPluginBoard();

// Restore the last parsed safe filename list when reopening the side panel.
chrome.storage.local.get(["linkBatchItems", "linkBatchCategories"]).then((saved) => {
  if (!Array.isArray(saved.linkBatchItems) || !saved.linkBatchItems.length) return;
  state.items = saved.linkBatchItems;
  state.categories = Array.isArray(saved.linkBatchCategories)
    ? saved.linkBatchCategories.map((entry) => ({
        name: entry.name,
        count: entry.count,
        items: state.items.filter((item) => item.category === entry.name)
      }))
    : [];
  $("validCount").textContent = state.items.length.toLocaleString();
  $("categoryCount").textContent = state.categories.length.toLocaleString();
  $("blockedCount").textContent = "—";
  $("resultsSection").classList.remove("hidden");
  renderCategories();
  rebuildFilteredItems(true);
});

$("browserBack").addEventListener("click", showBoard);
$("baRefreshTabs").addEventListener("click", () => refreshBrowserTabs());
$("baNavigate").addEventListener("click", () => baNavigate(false));
$("baOpenTab").addEventListener("click", () => baNavigate(true));
$("baConnectTab").addEventListener("click", baConnectSelectedTab);
$("baPageInfo").addEventListener("click", baReadPageInfo);
$("baFind").addEventListener("click", baFindElements);
$("baReadText").addEventListener("click", baReadElementText);
$("baWait").addEventListener("click", baWaitForElement);
$("baFill").addEventListener("click", () => baFillElement(false));
$("baBatchFill").addEventListener("click", () => baFillElement(true));
$("baClick").addEventListener("click", baClickElement);
$("baResources").addEventListener("click", baReadResources);
$("baClearOutput").addEventListener("click", clearBaOutput);

browserAutomation.onTabsChanged({
  created: () => {
    if (state.activePlugin === "browser-automation") refreshBrowserTabs();
  },
  removed: () => {
    if (state.activePlugin === "browser-automation") refreshBrowserTabs();
  },
  activated: () => {
    if (state.activePlugin === "browser-automation") refreshBrowserTabs();
  },
  updated: (tabId, changeInfo) => {
    if (state.activePlugin === "browser-automation" && (changeInfo.status === "complete" || changeInfo.url)) {
      refreshBrowserTabs(baState.selectedTabId);
    }
  }
});
