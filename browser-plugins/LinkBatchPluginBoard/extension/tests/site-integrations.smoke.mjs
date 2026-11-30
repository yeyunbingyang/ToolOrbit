import assert from "node:assert/strict";
import { probeCaptureService, collectSelection, CAPTURE_PRIMARY_PORT } from "../core/capture-service.js";
import { createReadingService, readingThreadId } from "../core/reading-service.js";
import { isSupjavCastPage, enableSupjavAuto, disableSupjavAuto, applySupjavFilter, supjavState } from "../core/supjav-service.js";

/* ---------- 网页采集：端口探测与提交 ---------- */

let probedPorts = [];
const captureFetch = ({ healthyPorts = [], requestId = null } = {}) => async (url, init = {}) => {
  const parsed = new URL(url);
  if (parsed.pathname === "/api/health") {
    probedPorts.push(Number(parsed.port));
    if (!healthyPorts.includes(Number(parsed.port))) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => ({ id: "archive-website-capture", extension: true, navigationDirectory: true }) };
  }
  if (parsed.pathname === "/api/extension/collect") {
    const body = JSON.parse(init.body);
    return { ok: true, json: async () => ({ id: requestId ?? body.requestId }) };
  }
  throw new Error("未预期的地址：" + url);
};

// 首选端口不可用时并行探测备用池。
probedPorts = [];
const fallbackBase = await probeCaptureService({ fetchImpl: captureFetch({ healthyPorts: [28792] }) });
assert.equal(fallbackBase, "http://127.0.0.1:28792", "备用端口应被识别");
assert.equal(probedPorts[0], CAPTURE_PRIMARY_PORT, "应先探测首选端口");

// 首选端口命中时不应继续探测备用池。
probedPorts = [];
const primaryBase = await probeCaptureService({ fetchImpl: captureFetch({ healthyPorts: [CAPTURE_PRIMARY_PORT] }) });
assert.equal(primaryBase, "http://127.0.0.1:" + CAPTURE_PRIMARY_PORT);
assert.equal(probedPorts.length, 1, "首选端口可用时只探测一次");

const requestId = "11111111-2222-4333-8444-555555555555";
const collected = await collectSelection(
  { requestId, urls: ["https://example.com/a"], navigation: { primary: [] } },
  { tab: { id: 3 }, frameId: 0, url: "https://example.com/list" },
  { fetchImpl: captureFetch({ healthyPorts: [CAPTURE_PRIMARY_PORT] }) }
);
assert.equal(collected.task, "http://127.0.0.1:28717/?job=" + requestId, "任务地址应指向采集工作台");

// 子框架与特殊协议都应被拒绝。
await assert.rejects(
  collectSelection({ requestId, urls: ["https://example.com/a"] }, { tab: { id: 3 }, frameId: 4, url: "https://example.com/" }),
  /请从普通 HTTP\(S\) 网页发起采集/
);
await assert.rejects(
  collectSelection({ requestId, urls: ["chrome://extensions"] }, { tab: { id: 3 }, frameId: 0, url: "chrome://extensions" }),
  /请从普通 HTTP\(S\) 网页发起采集/
);

// 服务返回的编号不一致时视为未受理。
await assert.rejects(
  collectSelection({ requestId, urls: ["https://example.com/a"] }, { tab: { id: 3 }, frameId: 0, url: "https://example.com/" },
    { fetchImpl: captureFetch({ healthyPorts: [CAPTURE_PRIMARY_PORT], requestId: "ffffffff-2222-4333-8444-555555555555" }) }),
  /本机服务未接受采集请求/
);

// 找不到服务时给出可操作的提示。
await assert.rejects(
  collectSelection({ requestId, urls: ["https://example.com/a"] }, { tab: { id: 3 }, frameId: 0, url: "https://example.com/" },
    { fetchImpl: captureFetch({ healthyPorts: [] }) }),
  /找不到支持扩展的本机服务/
);

/* ---------- 原帖连看：消息与队列推进 ---------- */

const store = new Map();
const storage = {
  async get(key) {
    if (typeof key === "string") return store.has(key) ? { [key]: store.get(key) } : {};
    return {};
  },
  async set(values) { for (const [name, value] of Object.entries(values)) store.set(name, value); },
  async remove(key) { for (const name of Array.isArray(key) ? key : [key]) store.delete(name); }
};
const tabUpdates = [];
const chromeApi = {
  storage: { local: storage },
  tabs: {
    async update(tabId, info) { tabUpdates.push({ tabId, url: info.url }); },
    async query() { return [{ id: 1 }]; },
    async create() { return { id: 9 }; }
  },
  scripting: {
    scripts: [],
    async getRegisteredContentScripts() { return this.scripts.map((script) => ({ id: script.id })); },
    async registerContentScripts(list) { this.scripts.push(...list); },
    async unregisterContentScripts({ ids }) { this.scripts = this.scripts.filter((script) => !ids.includes(script.id)); }
  },
  permissions: { async contains() { return true; } }
};

const queue = {
  items: [
    { title: "第一篇", subject: "post:1", tids: ["11", "12"] },
    { title: "第二篇", subject: "post:2", tids: ["21"] }
  ]
};
const readingFetch = async (url, init = {}) => {
  if (url.endsWith("/api/reading-session")) return { ok: true, json: async () => queue };
  if (url.includes("/api/reading-session/mark") && init.method === "POST") {
    const body = JSON.parse(init.body);
    return { ok: true, json: async () => ({ marked: body.marked, reaction: body.reaction }) };
  }
  if (url.includes("/api/reading-session/mark")) return { ok: true, json: async () => ({ marked: false, reaction: "" }) };
  throw new Error("未预期的地址：" + url);
};

const reading = createReadingService({ chromeApi, fetchImpl: readingFetch });

assert.equal(readingThreadId(new URL("https://sehuatang.net/thread-11-1-1.html")), "11", "应识别 thread 形式");
assert.equal(readingThreadId(new URL("https://sehuatang.net/forum.php?mod=viewthread&tid=12")), "12", "应识别 forum 形式");
assert.equal(readingThreadId(new URL("https://sehuatang.net/forum.php?mod=forumdisplay")), null, "非帖子页不应识别");

const openResult = await reading.handle(
  { action: "open", token: "a".repeat(43) },
  { tab: { id: 1 }, frameId: 0, url: "http://127.0.0.1:28716/reading-connect" }
);
assert.deepEqual(openResult, { ok: true });
assert.match(tabUpdates.at(-1).url, /tid=11$/, "应跳到队列第一篇");

const view = await reading.handle({ action: "view" }, { tab: { id: 1 }, frameId: 0, url: "https://sehuatang.net/thread-11-1-1.html" });
assert.equal(view.item.title, "第一篇");
assert.equal(view.total, 2);

// 页面与队列不同步时要求重试，而不是误推进。
const stale = await reading.handle(
  { action: "move", delta: 1, index: 5, source: 0 },
  { tab: { id: 1 }, frameId: 0, url: "https://sehuatang.net/thread-11-1-1.html" }
);
assert.deepEqual(stale, { error: "页面已切换，请再试一次。" });

const moved = await reading.handle(
  { action: "move", delta: 1, index: 0, source: 0 },
  { tab: { id: 1 }, frameId: 0, url: "https://sehuatang.net/thread-11-1-1.html" }
);
assert.deepEqual(moved, { ok: true });
assert.match(tabUpdates.at(-1).url, /tid=21$/, "应推进到第二篇");

// 队列末尾继续下一条时保持不动。
const atEnd = await reading.handle(
  { action: "move", delta: 1, index: 1, source: 0 },
  { tab: { id: 1 }, frameId: 0, url: "https://sehuatang.net/thread-21-1-1.html" }
);
assert.deepEqual(atEnd, { ok: true });
assert.match(tabUpdates.at(-1).url, /tid=21$/, "末条不应越界");

const saved = await reading.handle(
  { action: "save", index: 1, source: 0, marked: true, reaction: "like" },
  { tab: { id: 1 }, frameId: 0, url: "https://sehuatang.net/thread-21-1-1.html" }
);
assert.deepEqual(saved, { marked: true, reaction: "like" });

const status = await reading.status();
assert.equal(status.paired, true);
assert.equal(status.index, 1);
assert.equal(status.title, "第二篇");

await reading.forgetTab(1);
assert.equal(store.has("reading-tab-1"), false, "关闭标签页后应清理该标签页队列");

// 站点脚本按需注册与停用。
assert.deepEqual(await reading.panelState(), { registered: false, permitted: true });
await reading.enablePanel();
assert.deepEqual(await reading.panelState(), { registered: true, permitted: true });
await reading.disablePanel();
assert.deepEqual(await reading.panelState(), { registered: false, permitted: true });

await reading.ensureConnectScript();
await reading.ensureConnectScript();
assert.equal(chromeApi.scripting.scripts.filter((script) => script.id === "reading-connect").length, 1, "重复注册应幂等");

/* ---------- SupJav：页面判定与注入 ---------- */

assert.equal(isSupjavCastPage("https://supjav.com/ja/category/cast/abc/page/2"), true);
assert.equal(isSupjavCastPage("https://supjav.com/ja/category/cast/abc"), true);
assert.equal(isSupjavCastPage("https://supjav.com/ja/video/123"), false, "非演员分页不应启用");
assert.equal(isSupjavCastPage("chrome://newtab"), false);

const supjavCalls = [];
const supjavChrome = {
  scripting: {
    scripts: [],
    async getRegisteredContentScripts() { return this.scripts.map((script) => ({ id: script.id })); },
    async registerContentScripts(list) { this.scripts.push(...list); },
    async unregisterContentScripts({ ids }) { this.scripts = this.scripts.filter((script) => !ids.includes(script.id)); },
    async removeCSS(detail) { supjavCalls.push("removeCSS:" + detail.target.tabId); throw new Error("尚未注入"); },
    async insertCSS(detail) { supjavCalls.push("insertCSS:" + detail.target.tabId); },
    async executeScript(detail) { supjavCalls.push("executeScript:" + detail.files.join(",")); }
  },
  permissions: { async contains({ origins }) { return origins.length === 2; } }
};

assert.deepEqual(await supjavState(supjavChrome), { auto: false, permitted: true });
await enableSupjavAuto(supjavChrome);
assert.deepEqual(await supjavState(supjavChrome), { auto: true, permitted: true });
await disableSupjavAuto(supjavChrome);
assert.deepEqual(await supjavState(supjavChrome), { auto: false, permitted: true });

await applySupjavFilter(supjavChrome, "42");
assert.deepEqual(supjavCalls, ["removeCSS:42", "insertCSS:42", "executeScript:content/supjav-filter.js"]);

console.log("Site Integration V1.8 smoke test: PASS");
console.log("capture=probe/collect · reading=queue/status/scripts · supjav=page/auto/apply: PASS");
