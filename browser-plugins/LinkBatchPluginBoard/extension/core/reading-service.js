/**
 * 原帖连看的后台服务。
 * 从 archive-Sehuatang 的独立扩展迁移而来：按标签页保存连看队列，逐条切换原帖并同步阅读标记。
 */
export const READING_FORUM = "https://sehuatang.net";
export const READING_CONNECT_SCRIPT_ID = "reading-connect";
export const READING_PANEL_SCRIPT_ID = "reading-panel";
export const READING_CONNECT_MATCHES = ["http://127.0.0.1/reading-connect*"];
export const READING_PANEL_MATCHES = ["https://sehuatang.net/forum.php*", "https://sehuatang.net/thread-*.html"];
export const READING_HOST_PATTERN = "https://sehuatang.net/*";

const LAST_KEY = "reading-last";
const keyFor = (tabId) => "reading-tab-" + tabId;

/** 论坛帖子地址的主键：兼容 forum.php?mod=viewthread 与 thread-<id>-1-1.html 两种形式。 */
export function readingThreadId(url, forum = READING_FORUM) {
  if (url.origin !== forum) return null;
  if (url.pathname === "/forum.php" && url.searchParams.get("mod") === "viewthread") return url.searchParams.get("tid");
  return url.pathname.match(/^\/thread-(\d+)-\d+-\d+\.html$/)?.[1] ?? null;
}

export function createReadingService({ chromeApi, fetchImpl = fetch, forum = READING_FORUM } = {}) {
  const lock = new Map();
  const threadUrl = (tid) => forum + "/forum.php?mod=viewthread&tid=" + encodeURIComponent(tid);

  const threadId = (url) => readingThreadId(url, forum);

  async function request(state, suffix = "", body) {
    const response = await fetchImpl(state.origin + "/api/reading-session" + suffix, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + state.token, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error("本机档案同步失败（" + response.status + "），请重试。");
    return response.json();
  }

  async function navigate(tabId, key, state, tid) {
    await chromeApi.storage.local.set({ [key]: state, [LAST_KEY]: state });
    await chromeApi.tabs.update(tabId, { url: threadUrl(tid) });
  }

  /** 处理页面脚本发来的连看操作。页面已离开队列时返回 null，由脚本保持静默。 */
  async function handle(message, sender) {
    if (!sender?.tab || sender.frameId !== 0 || !sender.url) return null;
    const tabId = sender.tab.id;
    const key = keyFor(tabId);
    const url = new URL(sender.url);

    if (message.action === "open") {
      if (url.hostname !== "127.0.0.1" || url.protocol !== "http:" || url.pathname !== "/reading-connect" ||
          !/^[A-Za-z0-9_-]{43}$/.test(message.token)) return null;
      const state = { origin: url.origin, token: message.token, index: 0, source: 0 };
      const queue = await request(state);
      state.items = queue.items;
      if (!state.items?.length) return { error: "本次连看没有可打开的条目。" };
      await navigate(tabId, key, state, state.items[0].tids[0]);
      return { ok: true };
    }

    const state = (await chromeApi.storage.local.get(key))[key];
    if (!state || !state.items?.length || url.origin !== forum) return null;
    const item = state.items[state.index];
    if (!item || threadId(url) !== item.tids[state.source]) return null;
    if (message.action === "view") {
      return { item, index: state.index, total: state.items.length, source: state.source };
    }
    if (message.index !== state.index || message.source !== state.source) return { error: "页面已切换，请再试一次。" };
    if (message.action === "move") {
      if (message.delta !== 1 && message.delta !== -1) return null;
      const index = state.index + message.delta;
      if (index < 0 || index >= state.items.length) return { ok: true };
      state.index = index;
      state.source = 0;
      await navigate(tabId, key, state, state.items[index].tids[0]);
      return { ok: true };
    }
    if (message.action === "source" && item.tids.length > 1) {
      state.source = (state.source + 1) % item.tids.length;
      await navigate(tabId, key, state, item.tids[state.source]);
      return { ok: true };
    }
    if (message.action === "mark-state") return request(state, "/mark?index=" + state.index);
    if (message.action === "save" && typeof message.marked === "boolean" && ["", "like", "dislike"].includes(message.reaction)) {
      return request(state, "/mark", { index: state.index, marked: message.marked, reaction: message.reaction });
    }
    return null;
  }

  /** 工具栏入口迁到侧栏后，恢复动作由模块按钮触发。 */
  async function restoreLast() {
    const state = (await chromeApi.storage.local.get(LAST_KEY))[LAST_KEY];
    if (!state?.items?.length) throw new Error("还没有可恢复的连看记录，请先在本机档案中发起连看。");
    const [tab] = await chromeApi.tabs.query({ active: true, currentWindow: true });
    const target = tab?.id;
    const tid = state.items[state.index]?.tids?.[state.source] ?? state.items[0].tids[0];
    if (target != null && (await chromeApi.storage.local.get(keyFor(target)))[keyFor(target)]) {
      await navigate(target, keyFor(target), state, tid);
      return { ok: true, reused: true };
    }
    const next = await chromeApi.tabs.create({ url: "about:blank" });
    await navigate(next.id, keyFor(next.id), state, tid);
    return { ok: true, reused: false };
  }

  /** 侧栏状态：最近一次连看的条目与进度。 */
  async function status() {
    const state = (await chromeApi.storage.local.get(LAST_KEY))[LAST_KEY];
    if (!state?.items?.length) return { paired: false };
    const item = state.items[state.index] ?? state.items[0];
    return {
      paired: true,
      index: state.index,
      total: state.items.length,
      title: item?.title || "帖子 " + item?.tids?.[0],
      source: state.source,
      origins: item?.tids?.length || 1
    };
  }

  async function forgetTab(tabId) {
    const settled = lock.get(tabId) || Promise.resolve();
    await settled;
    await chromeApi.storage.local.remove(keyFor(tabId));
    lock.delete(tabId);
  }

  /** 按标签页串行执行，避免连点导致同一条目重复推进。 */
  function serial(message, sender) {
    const tabId = sender.tab?.id;
    const operation = (lock.get(tabId) || Promise.resolve()).then(() => handle(message, sender)).catch((error) => ({
      error: error.message.startsWith("本机档案") ? error.message : "无法连接本机档案，请确认服务已启动后重试。"
    }));
    lock.set(tabId, operation);
    return operation.finally(() => {
      if (lock.get(tabId) === operation) lock.delete(tabId);
    });
  }

  function registeredScripts() {
    if (!chromeApi.scripting?.getRegisteredContentScripts) return Promise.resolve([]);
    return chromeApi.scripting.getRegisteredContentScripts();
  }

  /** connect 脚本只访问本机回环地址，随安装常驻注册。 */
  async function ensureConnectScript() {
    if (!chromeApi.scripting?.registerContentScripts) return { registered: false, reason: "unsupported" };
    const existing = await registeredScripts();
    if (existing.some((script) => script.id === READING_CONNECT_SCRIPT_ID)) return { registered: true };
    await chromeApi.scripting.registerContentScripts([{
      id: READING_CONNECT_SCRIPT_ID,
      matches: READING_CONNECT_MATCHES,
      js: ["content/reading-connect.js"],
      runAt: "document_start",
      persistAcrossSessions: true
    }]);
    return { registered: true };
  }

  /** 论坛页面板需要站点授权；未授权时注册会失败，由调用方提示先授权。 */
  async function panelState() {
    const existing = await registeredScripts();
    const registered = existing.some((script) => script.id === READING_PANEL_SCRIPT_ID);
    const permitted = chromeApi.permissions?.contains
      ? await chromeApi.permissions.contains({ origins: [READING_HOST_PATTERN] })
      : false;
    return { registered, permitted };
  }

  async function enablePanel() {
    const existing = await registeredScripts();
    if (!existing.some((script) => script.id === READING_PANEL_SCRIPT_ID)) {
      await chromeApi.scripting.registerContentScripts([{
        id: READING_PANEL_SCRIPT_ID,
        matches: READING_PANEL_MATCHES,
        js: ["content/reading-panel.js"],
        runAt: "document_idle",
        persistAcrossSessions: true
      }]);
    }
    return panelState();
  }

  async function disablePanel() {
    const existing = await registeredScripts();
    if (existing.some((script) => script.id === READING_PANEL_SCRIPT_ID)) {
      await chromeApi.scripting.unregisterContentScripts({ ids: [READING_PANEL_SCRIPT_ID] });
    }
    return panelState();
  }

  return { threadId, handle, serial, restoreLast, status, forgetTab, ensureConnectScript, panelState, enablePanel, disablePanel };
}
