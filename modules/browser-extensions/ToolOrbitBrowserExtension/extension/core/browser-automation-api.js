/**
 * Link Batch Plugin Board — Browser Automation API
 * Shared browser primitives for every plugin running in the extension side panel.
 */
export class BrowserAutomationAPI {
  constructor(chromeApi = chrome) {
    this.chrome = chromeApi;
  }

  onTabsChanged(handlers = {}) {
    const listeners = [];
    const bind = (event, callback) => {
      if (typeof callback !== "function" || !event?.addListener) return;
      event.addListener(callback);
      listeners.push([event, callback]);
    };
    bind(this.chrome.tabs.onCreated, handlers.created);
    bind(this.chrome.tabs.onRemoved, handlers.removed);
    bind(this.chrome.tabs.onActivated, handlers.activated);
    bind(this.chrome.tabs.onUpdated, handlers.updated);
    return () => {
      for (const [event, callback] of listeners) event.removeListener(callback);
    };
  }

  async getTabs() {
    const tabs = await this.chrome.tabs.query({});
    return tabs.map((tab) => ({
      id: tab.id,
      windowId: tab.windowId,
      title: tab.title || "(无标题)",
      url: tab.url || "",
      favIconUrl: tab.favIconUrl || "",
      active: Boolean(tab.active),
      status: tab.status || "unknown",
      discarded: Boolean(tab.discarded),
      pinned: Boolean(tab.pinned)
    }));
  }

  async getActiveTab() {
    const [tab] = await this.chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("无法获取当前活动标签页。");
    return tab;
  }

  async getTab(tabId) {
    if (!Number.isInteger(Number(tabId))) throw new Error("标签页 ID 无效。");
    return await this.chrome.tabs.get(Number(tabId));
  }

  async activateTab(tabId) {
    const tab = await this.getTab(tabId);
    await this.chrome.tabs.update(tab.id, { active: true });
    if (Number.isInteger(tab.windowId)) {
      await this.chrome.windows.update(tab.windowId, { focused: true });
    }
    return await this.getTab(tab.id);
  }

  async openTab(url, active = true) {
    const safeUrl = this.normalizeHttpUrl(url);
    const tab = await this.chrome.tabs.create({ url: safeUrl, active });
    if (!tab?.id) throw new Error("浏览器没有返回新标签页 ID。");
    await this.waitForTabComplete(tab.id, 45000);
    return await this.getTab(tab.id);
  }

  async closeTab(tabId) {
    await this.chrome.tabs.remove(Number(tabId));
    return { ok: true, tabId: Number(tabId) };
  }

  normalizeHttpUrl(input) {
    let raw = String(input || "").trim();
    if (!raw) throw new Error("请输入网页地址。");
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
    let parsed;
    try { parsed = new URL(raw); } catch (_) { throw new Error("网址格式不正确。"); }
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("出于安全限制，只允许打开 HTTP / HTTPS 网页。");
    }
    return parsed.href;
  }

  async navigate(tabId, url, options = {}) {
    const safeUrl = this.normalizeHttpUrl(url);
    const timeoutMs = Math.max(1000, Math.min(120000, Number(options.timeoutMs) || 45000));
    await this.chrome.tabs.update(Number(tabId), { url: safeUrl });
    await this.waitForTabComplete(Number(tabId), timeoutMs);
    return await this.getTab(Number(tabId));
  }

  async waitForTabComplete(tabId, timeoutMs = 30000) {
    const id = Number(tabId);
    const first = await this.getTab(id);
    if (first.status === "complete") return first;

    return await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, tab) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.chrome.tabs.onUpdated.removeListener(onUpdated);
        if (error) reject(error);
        else resolve(tab);
      };
      const onUpdated = (updatedId, changeInfo, tab) => {
        if (updatedId === id && changeInfo.status === "complete") finish(null, tab);
      };
      const timer = setTimeout(() => finish(new Error(`等待页面加载超时（${timeoutMs}ms）。`)), timeoutMs);
      this.chrome.tabs.onUpdated.addListener(onUpdated);
      this.chrome.tabs.get(id).then((tab) => {
        if (tab.status === "complete") finish(null, tab);
      }).catch((error) => finish(error));
    });
  }

  async waitForUrl(tabId, expectedPart = "", timeoutMs = 30000) {
    const id = Number(tabId);
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const tab = await this.getTab(id);
      if (tab.url && (!expectedPart || tab.url.includes(expectedPart))) return tab;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`等待 URL 条件超时：${expectedPart || "任意 URL"}`);
  }

  originPattern(url) {
    let parsed;
    try { parsed = new URL(url); } catch (_) { throw new Error("无法识别当前标签页的网站来源。"); }
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("当前标签页不是可注入脚本的 HTTP / HTTPS 页面。");
    }
    return `${parsed.origin}/*`;
  }

  requestOriginPermission(url) {
    const origin = this.originPattern(url);
    if (!this.chrome.permissions?.request) return Promise.resolve(false);
    // Call this method directly from a click handler to preserve Chrome's
    // transient user activation requirement for optional permission prompts.
    return this.chrome.permissions.request({ origins: [origin] });
  }

  async hasOriginPermission(url) {
    const origin = this.originPattern(url);
    if (!this.chrome.permissions?.contains) return false;
    return await this.chrome.permissions.contains({ origins: [origin] });
  }

  async injectScript(tabId, file) {
    await this.chrome.scripting.executeScript({
      target: { tabId: Number(tabId) },
      files: [file]
    });
    return { ok: true };
  }

  async sendMessage(tabId, message) {
    try {
      return await this.chrome.tabs.sendMessage(Number(tabId), message);
    } catch (error) {
      throw new Error(`无法与网页脚本通信：${error.message || error}`);
    }
  }

  async execute(tabId, action, payload = {}) {
    const id = Number(tabId);
    await this.injectScript(id, "automation-content.js");
    const response = await this.sendMessage(id, {
      type: "LB_AUTOMATION_EXEC",
      action,
      payload
    });
    if (!response?.ok) throw new Error(response?.error || `自动化操作失败：${action}`);
    return response;
  }

  async getPageInfo(tabId) {
    return await this.execute(tabId, "pageInfo");
  }

  async findElements(tabId, locator, limit = 100) {
    return await this.execute(tabId, "find", { locator, limit });
  }

  async readText(tabId, locator) {
    return await this.execute(tabId, "readText", { locator });
  }

  async waitForElement(tabId, locator, timeoutMs = 10000, visible = true) {
    return await this.execute(tabId, "waitFor", { locator, timeoutMs, visible });
  }

  async fillElement(tabId, locator, value, mode = "replace") {
    return await this.execute(tabId, "fill", { locator, value, mode });
  }

  async fillElements(tabId, locator, value, mode = "replace", limit = 100) {
    return await this.execute(tabId, "batchFill", { locator, value, mode, limit });
  }

  async clickElement(tabId, locator, confirmed = false) {
    return await this.execute(tabId, "click", { locator, confirmed });
  }

  async getResourceEntries(tabId, limit = 100) {
    return await this.execute(tabId, "resources", { limit });
  }
}
