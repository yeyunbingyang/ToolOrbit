import assert from "node:assert/strict";
import { PluginRuntime } from "../core/plugin-runtime.js";

const data = new Map();
const storage = {
  async get(key) {
    if (key === null || key === undefined) return Object.fromEntries(data.entries());
    if (Array.isArray(key)) return Object.fromEntries(key.filter((item) => data.has(item)).map((item) => [item, data.get(item)]));
    if (typeof key === "string") return data.has(key) ? { [key]: data.get(key) } : {};
    if (typeof key === "object") {
      const result = {};
      for (const [name, fallback] of Object.entries(key)) result[name] = data.has(name) ? data.get(name) : fallback;
      return result;
    }
    return {};
  },
  async set(values) { for (const [key, value] of Object.entries(values)) data.set(key, value); },
  async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) data.delete(key); }
};

// Seed legacy application keys to verify the new runtime never clears them.
await storage.set({ linkBatchItems: ["legacy-item"], veWorkflows: [{ id: "legacy-workflow" }] });
const chromeApi = { storage: { local: storage } };
const browserApi = {
  async getTabs() { return [{ id: 1 }]; },
  async execute() { return { ok: true }; },
  async requestOriginPermission() { return true; },
  async hasOriginPermission() { return true; }
};

let cleanupCount = 0;
let receivedEvent = null;
let mountedPlugin = null;
let releaseSlowActivation;
const slowActivationGate = new Promise((resolve) => { releaseSlowActivation = resolve; });
const runtime = new PluginRuntime({
  chromeApi,
  browserApi,
  services: {
    showPluginHost(pluginId) { mountedPlugin = pluginId; },
    setPluginViewTitle(pluginId) { mountedPlugin = pluginId; },
    mountPluginView(pluginId, element) { mountedPlugin = pluginId; return Boolean(element); },
    clearPluginView(pluginId) { if (mountedPlugin === pluginId) mountedPlugin = null; }
  }
});
runtime.register({
  id: "plugin-alpha",
  name: "Plugin Alpha",
  version: "1.0.0",
  capabilities: ["storage"],
  async onActivate(context) {
    await context.storage.set("token", "alpha-only");
    context.lifecycle.onDispose(() => { cleanupCount += 1; });
    context.events.emit("task-ready", { count: 7 });
  },
  async onDeactivate() {},
  async onMessage(message) { return { ok: true, action: message.action }; }
});
runtime.register({
  id: "plugin-bravo",
  name: "Plugin Bravo",
  version: "1.0.0",
  capabilities: ["tabs", "optional-host-permissions"],
  async onActivate() {},
  async onDeactivate() {},
  async onMessage(message) {
    if (message.action === "ping") return { pong: true, from: message.from };
    return { action: message.action };
  }
});
runtime.register({
  id: "plugin-generic",
  name: "Plugin Generic UI",
  capabilities: ["storage"],
  async onActivate(context) {
    assert.deepEqual(context.services, {}, "untrusted SDK modules do not receive internal app services");
    context.ui.setTitle("Generic UI", "Mounted by SDK");
    context.ui.mount({ nodeType: 1 });
  }
});
runtime.register({
  id: "plugin-slow",
  name: "Plugin Slow Activation",
  capabilities: [],
  async onActivate() { await slowActivationGate; }
});
runtime.register({
  id: "plugin-fast",
  name: "Plugin Fast Activation",
  capabilities: [],
  async onActivate() {}
});
runtime.register({
  id: "plugin-failure",
  name: "Plugin Failure",
  capabilities: [],
  async onActivate() { throw new Error("expected activation failure"); }
});

await runtime.initialize();
assert.equal(runtime.list().length, 6, "all plugins registered");
assert.equal(runtime.getPlugin("plugin-alpha").status, "inactive", "plugins start inactive");

const bravoContext = runtime.createContext("plugin-bravo");
const unsubscribe = bravoContext.events.on("task-ready", (payload) => { receivedEvent = payload; });
const alphaContext = runtime.createContext("plugin-alpha");
assert.equal(alphaContext.api.getTabs, undefined, "API facade is capability filtered");
assert.equal(typeof bravoContext.api.getTabs, "function", "tabs capability exposes tab API");
assert.throws(() => alphaContext.permissions.requestHost("https://example.com"), /未声明/);

await runtime.activate("plugin-alpha");
assert.equal(runtime.getPlugin("plugin-alpha").status, "active", "plugin activates");
assert.deepEqual(receivedEvent, { count: 7 }, "event bus delivers cross-plugin events");
assert.equal(await alphaContext.storage.get("token"), "alpha-only", "plugin reads its own storage");
assert.equal(await bravoContext.storage.get("token", "isolated"), "isolated", "plugin storage namespaces are isolated");
assert.deepEqual(await alphaContext.storage.keys(), ["token"], "plugin keys are scoped");
assert.equal(await alphaContext.storage.clear(), 1, "plugin clear removes only its own namespaced key");
assert.deepEqual((await storage.get("linkBatchItems")).linkBatchItems, ["legacy-item"], "legacy parsed links remain untouched");
assert.deepEqual((await storage.get("veWorkflows")).veWorkflows, [{ id: "legacy-workflow" }], "legacy workflows remain untouched");

const response = await alphaContext.messaging.send("plugin-bravo", "ping", { test: true });
assert.deepEqual(response, { pong: true, from: "plugin-alpha" }, "plugin messaging request/response works");

await runtime.deactivate("plugin-alpha", "test");
assert.equal(runtime.getPlugin("plugin-alpha").status, "inactive", "plugin deactivates");
assert.equal(cleanupCount, 1, "cleanup hooks run on deactivation");
unsubscribe();

await runtime.disable("plugin-bravo");
assert.equal(runtime.getPlugin("plugin-bravo").status, "disabled", "plugin can be disabled");
await assert.rejects(() => alphaContext.messaging.send("plugin-bravo", "ping"), /已停用/);

await runtime.activate("plugin-generic");
assert.equal(mountedPlugin, "plugin-generic", "generic SDK plugin can mount its UI through the safe host facade");
await runtime.deactivate("plugin-generic", "test");
assert.equal(mountedPlugin, null, "generic plugin host is cleared on deactivation");

const slowStart = runtime.activate("plugin-slow");
await new Promise((resolve) => setTimeout(resolve, 0));
const queuedStop = runtime.deactivate(undefined, "queued-back");
releaseSlowActivation();
await Promise.all([slowStart, queuedStop]);
assert.equal(runtime.getPlugin("plugin-slow").status, "inactive", "queued Back action stops the plugin after activation completes");
const fastStart = runtime.activate("plugin-fast");
await fastStart;
assert.equal(runtime.getPlugin("plugin-fast").status, "active", "the next plugin activates after the transition queue clears");
await runtime.deactivate("plugin-fast", "test");

await assert.rejects(() => runtime.activate("plugin-failure"), /expected activation failure/);
assert.equal(runtime.getPlugin("plugin-failure").status, "error", "activation errors are recorded");

const reloaded = new PluginRuntime({ chromeApi, browserApi });
reloaded.register({ id: "plugin-alpha", name: "Plugin Alpha" });
reloaded.register({ id: "plugin-bravo", name: "Plugin Bravo" });
await reloaded.initialize();
assert.equal(reloaded.getPlugin("plugin-bravo").enabled, false, "enabled state persists across runtime restart");
assert.equal(reloaded.getPlugin("plugin-alpha").enabled, true, "other plugin remains enabled");

console.log("Plugin Runtime V1.6 smoke test: PASS");
console.log("registered=6 · lifecycle=PASS · transition-queue=PASS · queued-back=PASS · storage-isolation=PASS · event-bus=PASS · messaging=PASS · capability-gating=PASS · generic-ui=PASS · persistence=PASS · error-state=PASS");
