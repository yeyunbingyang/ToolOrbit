# Link Batch Plugin Board — Plugin SDK V1.7

## What changed

V1.6 adds a lifecycle-managed plugin runtime, an SDK context for each plugin, namespaced storage, a shared event bus, plugin-to-plugin messaging, capability-filtered browser APIs, a generic plugin UI host, cleanup hooks and a Plugin Manager UI.

## Runtime model

A plugin is a locally packaged ES module registered in `plugins/builtin/index.js`. The runtime manages its enabled state and UI lifecycle:

```text
registered → inactive → activating → active → deactivating → inactive
                  └──────────────────────→ disabled
                                      └──→ error
```

Only one plugin view is active in the side panel at a time. Enabled plugins may still receive explicit plugin messages through their registered message handler.

## Create a plugin

1. Copy `plugins/templates/hello-plugin.js` to `plugins/builtin/<plugin-id>.js`.
2. Use a unique lowercase ID (2–64 characters; letters, numbers and hyphens).
3. Declare only the capabilities the plugin needs.
4. Import the module in `plugins/builtin/index.js` and add it to `builtinPlugins`.
5. Add its display metadata to `plugins/registry.js`.
6. If it needs a legacy view, add a view section and call `context.ui.showView(viewId)`. Otherwise use the generic host: `context.ui.setTitle(...)` and `context.ui.mount(element)`.
7. Reload the unpacked extension in `chrome://extensions`.

## Lifecycle hooks

- `onActivate(context, payload)`: start the plugin, mount its UI, subscribe to events and register cleanup.
- `onDeactivate(context, reason)`: stop active work and release plugin-owned resources.
- `onMessage(message, context)`: receive explicit messages from another enabled plugin.

Use `context.lifecycle.onDispose(fn)` for event subscriptions, listeners and other resources that must be released on deactivation. Cleanup callbacks run in reverse registration order.

## SDK context

```js
const {
  plugin,       // immutable plugin metadata
  api,          // capability-filtered BrowserAutomationAPI facade
  storage,      // plugin-scoped local storage
  events,       // cross-plugin event bus
  messaging,    // plugin-to-plugin request/response
  permissions,  // optional website host permission facade
  lifecycle,    // cleanup registration
  logger,       // Plugin Manager log integration
  ui,           // view mounting and notifications
  services      // trusted app-level services for reviewed built-in wrappers only
} = context;
```

### Storage

```js
await storage.set("lastRun", { count: 3 });
const value = await storage.get("lastRun", null);
const keys = await storage.keys();
await storage.remove("lastRun");
await storage.clear();
```

Every plugin is restricted to `lb.plugin.<plugin-id>.*`. Clearing one plugin's storage does not delete other plugins' data or the legacy workflow data.

### Events

```js
// Publish an event visible to other plugins.
events.emit("task-finished", { count: 12 });

// Listen for events from other plugins.
const unsubscribe = events.on("task-finished", (payload, event) => {});
lifecycle.onDispose(unsubscribe);
```

### Plugin messaging

```js
const response = await messaging.send("browser-automation", "ping", { source: "my-plugin" });
```

The target plugin must be registered and enabled and must expose an `onMessage` handler or register `context.messaging.onMessage(handler)` while active.

### Capability-filtered API

Declare capabilities in the plugin definition:

| Capability | SDK access |
|---|---|
| `tabs` | Tab listing, active tab, open, activate and close |
| `navigation` | URL normalization, navigation and load waiting |
| `scripting` | Packaged script injection and tab messaging |
| `browser-automation-api` | Full shared browser automation facade |
| `optional-host-permissions` | Request/check optional website permissions |
| `storage` | Documentation marker; scoped storage is available to all plugins |
| `active-tab`, `clipboard`, `workflow-runtime` | Descriptive markers retained for built-in plugin compatibility; they do not add browser API methods by themselves |

The SDK does not expose browser methods that are outside the plugin's declared capability set.

## UI host

A normal SDK plugin can render its own panel without adding a new hard-coded view to the side panel:

```js
const panel = document.createElement("section");
panel.className = "section-card";
panel.textContent = "Plugin content";
context.ui.setTitle("My Plugin", "A plugin-owned view");
context.ui.mount(panel);
```

- `ui.mount(element)` accepts a DOM `Node` and mounts it in the generic plugin host.
- `ui.setTitle(title, description)` sets the host heading.
- `ui.showPluginHost()` opens the generic host before mounting.
- `ui.clear()` clears the plugin-owned host content during cleanup.
- `ui.showView(viewId)` is reserved for reviewed built-in wrappers.
- App-internal `context.services` are not exposed to ordinary SDK modules.

## Security boundary and limitations

- V1.6 supports trusted local modules packaged with the extension. It does not download, evaluate or hot-load third-party JavaScript.
- Chrome Manifest V3 prohibits remote hosted code and eval-style execution. A new plugin must be added to the extension package and the unpacked extension reloaded.
- Capabilities are an API-surface boundary, not a substitute for code review. Built-in plugin code is trusted extension code.
- Host permissions remain optional and must be requested by a user gesture.
- Plugin messages are in-memory and are not durable across side-panel reloads.
- A plugin's storage namespace is separate from other plugin namespaces, but it still resides in the extension's local storage area.
- The generic UI host mounts DOM nodes created by the plugin. Keep UI construction local and avoid inserting untrusted HTML strings.

## Tests

Run the runtime smoke test with Node.js:

```bash
node --experimental-default-type=module tests/plugin-runtime.smoke.mjs
```


## V1.7 declarative ZIP packages

V1.7 supports a second, restricted plugin type: declarative ZIP packages. They do not contain executable source. A `plugin.json` describes a small UI made from text, input, output and button sections. Buttons can invoke only the host's allowlisted actions.

Supported action types:

- `show-message`
- `list-tabs`
- `page-info`
- `find-elements`
- `read-text`
- `fill-element` (always asks for confirmation)
- `open-url` (HTTP / HTTPS only)

See `PLUGIN_PACKAGE_FORMAT.md` for the schema, capabilities, limits and example.

## V1.8 站点集成模块

侧栏内置模块可以携带页面脚本，把原先独立发布的浏览器扩展并进主扩展：

- 页面脚本放在 `content/`，写成普通脚本，通过 `chrome.runtime.sendMessage` 与后台通信。
- 注入由后台执行：一次性用 `chrome.scripting.executeScript`，常驻用 `registerContentScripts` 加 `persistAcrossSessions`。
- 站点授权必须由侧栏点击事件直接调用 `chrome.permissions.request`，经后台转发会丢失用户手势。
- 本机回环地址（`http://127.0.0.1/*`）是清单里的必需主机权限；其他网站仍为可选授权。

接入步骤与核对项见[子插件接入手册](../docs/子插件接入手册.md#接入站点集成模块)。
