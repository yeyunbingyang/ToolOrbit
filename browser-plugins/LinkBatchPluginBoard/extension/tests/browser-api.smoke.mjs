import assert from "node:assert/strict";
import { BrowserAutomationAPI } from "../core/browser-automation-api.js";

const makeEvent = () => {
  const listeners = new Set();
  return {
    addListener(fn) { listeners.add(fn); },
    removeListener(fn) { listeners.delete(fn); },
    get size() { return listeners.size; }
  };
};
const events = { onUpdated: makeEvent(), onCreated: makeEvent(), onRemoved: makeEvent(), onActivated: makeEvent() };
const tabs = new Map([
  [1, { id: 1, windowId: 1, title: "Example", url: "https://example.com/", status: "complete", active: true }],
  [2, { id: 2, windowId: 1, title: "Docs", url: "https://docs.example.com/", status: "complete", active: false }]
]);
const fakeChrome = {
  tabs: {
    ...events,
    async query() { return [...tabs.values()]; },
    async get(id) { if (!tabs.has(id)) throw new Error("missing tab"); return tabs.get(id); },
    async update(id, changes) { const tab = tabs.get(id); Object.assign(tab, changes, { status: "complete" }); return tab; },
    async create({ url, active }) { const id = Math.max(...tabs.keys()) + 1; const tab = { id, windowId: 1, title: "New", url, status: "complete", active }; tabs.set(id, tab); return tab; },
    async remove(id) { tabs.delete(id); },
    async sendMessage(id, message) { return { ok: true, id, action: message.action, type: message.type }; }
  },
  windows: { async update() { return {}; } },
  scripting: { async executeScript() { return [{}]; } },
  permissions: { async request() { return true; }, async contains() { return true; } }
};

const api = new BrowserAutomationAPI(fakeChrome);
assert.equal((await api.getTabs()).length, 2);
assert.equal(api.normalizeHttpUrl("example.org"), "https://example.org/");
assert.throws(() => api.normalizeHttpUrl("javascript://alert(1)"), /HTTP \/ HTTPS/);
assert.equal((await api.getActiveTab()).id, 1);
assert.equal((await api.execute(1, "pageInfo")).action, "pageInfo");
const opened = await api.openTab("https://new.example/");
assert.equal(opened.url, "https://new.example/");
const navigated = await api.navigate(2, "https://next.example/");
assert.equal(navigated.url, "https://next.example/");
let created = false;
const unsubscribe = api.onTabsChanged({ created: () => { created = true; } });
assert.equal(events.onCreated.size, 1);
unsubscribe();
assert.equal(events.onCreated.size, 0);
console.log("Browser Automation API smoke test: PASS");
