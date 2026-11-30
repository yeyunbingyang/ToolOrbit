# Plugin API — V1.6

The canonical plugin development contract now lives in [`PLUGIN_SDK.md`](./PLUGIN_SDK.md).

The shared browser API is still exposed to legacy side-panel code as:

```js
window.LinkBatchAutomation
```

New plugin modules should use the SDK context passed to `onActivate(context)` rather than reaching into global extension APIs:

```js
const { api, storage, events, messaging, permissions, lifecycle, logger, ui } = context;
```

Key API groups:

- `api`: capability-filtered `BrowserAutomationAPI` facade.
- `storage`: `get`, `set`, `remove`, `keys`, `clear`; isolated to `lb.plugin.<plugin-id>.*`.
- `events`: `emit`, `on`, `onAny`.
- `messaging`: `send`, `onMessage`.
- `permissions`: `requestHost`, `hasHost` (requires `optional-host-permissions`).
- `lifecycle`: `onDispose`.
- `logger`: `info`, `warn`, `error`.
- `ui`: `showView`, `showPluginHost`, `mount`, `setTitle`, `clear`, `notify`.

See `plugins/templates/hello-plugin.js` for a starter module and `tests/plugin-runtime.smoke.mjs` for a runtime example.
