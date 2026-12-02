# ToolOrbit 浏览器扩展 V1.9.1

这是基于 Chrome Manifest V3 的本地浏览器扩展。ToolOrbit 侧栏将插件工作台、插件包管理、开发接口、浏览器自动化和站点集成统一到一个入口。

## V1.9.1 — 按钮交互精修

- 按参考 HTML 拆分像素花朵纹理与两层 ripple，不再共用单一伪元素。
- 修复按钮溢出裁切；按下状态与涟漪动画分离，松开后涟漪继续完成。
- 支持鼠标、触屏、Space / Enter、取消手势、焦点丢失和减少动态效果偏好。
- 花朵纹理只用于首页主 CTA，其他主按钮保留双层涟漪与蓝色反馈。

## V1.9.0 — Ice Blue 视觉替换

- 全站改为 Revaprasetya 风格的白色、海军蓝、亮蓝与冰蓝视觉体系。
- 主按钮加入像素花朵纹理、双层涟漪、蓝色悬停光晕。
- 所有功能页共享新的卡片、表单、导航、状态与工作流表面规范；不改变原有功能逻辑。

## V1.8.4 — 模块快速查找

- 首页支持按名称、功能描述、插件 ID、分类、版本、状态和能力关键词实时搜索。
- 提供分类快捷过滤、结果数量、无结果状态和一键重置。
- 快捷键：Ctrl + K 或 / 聚焦搜索；Esc 清空搜索，搜索为空时再次按 Esc 退出焦点。
- 搜索只筛选当前模块目录，不修改插件注册、运行时或权限。

## V1.8.3 — 首页排版优化（Impeccable Layout）

- 扩展首页内容宽度至 1120px，插件功能页仍保留原有内容宽度。
- 宽屏模块目录采用两列布局，插件管理器作为系统入口跨列展示；窄侧栏与 820px 以下容器保持单列。
- 调整 Hero 标题行数、说明文案宽度、模块目录层级、卡片间距和元信息排列。
- 通过容器查询适配侧栏实际可用宽度，覆盖 320–480px 窄侧栏与桌面宽屏。
- 仅调整展示结构，不改变插件运行时、站点授权、Manifest 权限、扩展 ID 或本地数据。

## V1.8.2 — 中文界面与可读性优化

- 将插件管理器、插件名称、模块分类、状态、权限说明和首页主要入口统一为中文显示。
- 提高插件管理器标题、插件名称、描述、状态、统计数字和按钮的字号与对比度。
- 将插件编号、版本、分类和权限拆分为独立信息标签，避免技术元数据挤成一行。
- 保留原有交互结构与功能逻辑；V1.9.0 起由 Ice Blue 视觉体系取代 HUXLEY 红黑主题。
- 扩展版本更新为 1.8.2；插件 ID、扩展 ID、权限、数据存储与运行接口保持不变。

## V1.8.1 — HUXLEY Interface

- Rebranded the side panel from Link Batch Plugin Board to ToolOrbit Browser Extension without changing the extension ID or plugin IDs.
- Added a vertical ToolOrbit brand rail, HUXLEY-inspired industrial hero, bundled local reference artwork, HUD targeting marks and module directory metadata.
- Applied the cool blue-black / signal-red visual system across the plugin board, manager, batch processor, visual interaction engine, browser console, workflow canvas and site-integration views.
- Added responsive compact-side-panel rules and reduced-motion support.
- Preserved existing plugin runtime, package validation, optional host permissions, local services, content scripts and browser API message contracts.
- Bumped the extension version to 1.8.1.

## V1.8 — Site Integrations

- 网页采集: launch the page picker from the side panel, submit the confirmed links to the local ToolOrbit capture queue and open the job directly.
- 原帖连看: resume the last reading queue, enable or disable the forum page panel per site.
- SupJav 标签过滤: apply the tag filter to the current cast page, or keep it registered for every cast page.
- Page scripts live in `content/` and keep the original in-page UI, shortcuts and rules; the side panel only adds the entry point and status.
- The background service worker is an ES module and owns capture, reading and SupJav routing.
- The extension ID is pinned by a manifest `key`, so `archive-WebsiteCapture` verifies submissions without extra setup. Other load targets can be added with `WEBSITE_CAPTURE_EXTENSION_IDS`.
- New required permission: `http://127.0.0.1/*` for the capture and reading local services. Website access remains optional and is requested from the side panel on a user gesture.

## V1.7 — Plugin Ecosystem & Package Manager

- Import local ZIP plugin packages from the side-panel Plugin Manager.
- Parse ZIP central directory, support Store / Deflate, verify CRC32 and SHA-256 package fingerprint.
- Validate `plugin.json`, app compatibility, capabilities, UI schema and dependencies.
- Install / update / rollback / uninstall declarative plugins.
- Preserve up to five previous package versions for rollback.
- Restore installed declarative packages when the side panel starts.
- Add a safe declarative plugin host: text blocks, inputs, outputs and allowlisted buttons.
- Package-specific settings are stored in the plugin's isolated SDK namespace.
- Package import rejects executable JavaScript, HTML, nested files, remote code and unsupported archive entries.
- ZIP packages are not publisher-signed; the displayed hash is an integrity fingerprint, not proof of publisher identity.

See [`PLUGIN_PACKAGE_FORMAT.md`](PLUGIN_PACKAGE_FORMAT.md).

## V1.6 — Plugin SDK & Runtime

- **Plugin lifecycle:** registered, inactive, activating, active, deactivating, disabled and error states.
- **Plugin Manager:** inspect plugins, open, enable or disable them; enabled state persists across side-panel / browser restarts.
- **Plugin SDK:** each plugin receives an immutable metadata object, capability-filtered browser API, scoped storage, event bus, plugin messaging, optional host permission facade, lifecycle cleanup hooks, logger and UI helpers.
- **Scoped storage:** `lb.plugin.<plugin-id>.*`; plugin data is isolated from other plugins and legacy application keys.
- **Event bus:** publish and subscribe to cross-plugin events.
- **Plugin messaging:** request/response messages by target plugin ID.
- **Capability filtering:** only declared browser API groups are exposed to a plugin.
- **Generic plugin UI host:** SDK plugins can mount a DOM node without adding a bespoke main application view.
- **Cleanup hooks:** resources registered through `lifecycle.onDispose()` are disposed in reverse order when a plugin stops.
- **Local-only module policy:** plugin entry points are statically packaged ES modules; no remote script loading or `eval`.

See [`PLUGIN_SDK.md`](PLUGIN_SDK.md) and [`PLUGIN_API.md`](PLUGIN_API.md).

## Plugin SDK quick example

```js
export default {
  id: "hello-plugin",
  name: "Hello Plugin",
  version: "1.0.0",
  capabilities: ["storage"],
  async onActivate(context) {
    const count = (await context.storage.get("count", 0)) + 1;
    await context.storage.set("count", count);
    const panel = document.createElement("section");
    panel.textContent = `Opened ${count} times`;
    context.ui.setTitle("Hello Plugin", "A simple SDK plugin");
    context.ui.mount(panel);
  },
  async onDeactivate(context, reason) {
    context.logger.info("Plugin stopped", { reason });
  }
};
```

To add a module, copy `plugins/templates/hello-plugin.js`, import it from `plugins/builtin/index.js`, add its metadata to `plugins/registry.js`, then reload the unpacked extension.

## V1.5 — Browser Automation Engine

- Shared `BrowserAutomationAPI` in `core/browser-automation-api.js`, exposed to the legacy side panel as `window.LinkBatchAutomation`.
- Tab listing, selection, activation, opening and closing.
- HTTP / HTTPS navigation and page load waiting.
- Optional per-origin host permission requests.
- Page information, CSS locator search, fallback locator attributes, text read, dynamic element waiting, single and batch fill, explicitly confirmed click.
- Performance API resource timing list (not a full Network panel).

## V1.4 — Visual Workflow Designer

- Visual node canvas, drag-and-drop positioning, connection mode, auto layout and zoom.
- IF / ELSE and LOOP child scopes.
- Node inspector, workflow JSON import/export.
- Execution status and error node highlighting.
- The connection model is a structured sequential lane, not an arbitrary DAG.

## V1.3 — Automation Runtime

- IF / ELSE conditions: element visible, enabled, or text contains.
- LOOP blocks: repeat a nested sequence 1–20 times.
- Wait for element and wait for same-tab navigation.
- Per-step timeout and retry settings (0–5). Click/checkpoint actions are not automatically retried.
- Optional host permissions requested for origins referenced by a workflow.
- Persistent execution snapshot and recent log; interrupted workflows are not automatically resumed.
- Stop control; completed actions are not rolled back.

## V1.2 — Action Workflow

Create, save, load, delete and reorder workflows. Supports fill / append / click / highlight / verify / wait / manual checkpoint.

## V1.1 — Visual Interaction Engine

Hover highlight and click-to-lock element selection, DOM inspection, CSS locator generation, local locator templates, fill and explicitly confirmed click.

## V1.0 — Link Batch Processor

Retained as an independent plugin: parse links, group filenames, paginate, copy batches and paste into a selected webpage input.

## 安装与更新

### 正式版本

- 当前版本：**V1.9.1**
- 最低浏览器版本：Chrome 116
- [GitHub Releases](https://github.com/yeyunbingyang/ToolOrbit/releases)
- [GitHub Actions 构建记录](https://github.com/yeyunbingyang/ToolOrbit/actions/workflows/browser-extension-qa.yml)
- [中文使用手册](../docs/使用手册.md)
- [V1.9.1 发布说明](../docs/发布说明-V1.9.1.md)

### 首次安装

1. 下载 Release Assets 中的 ToolOrbit-Browser-Extension-V1.9.1.zip 并解压。
2. 确认解压目录的第一层直接包含 manifest.json、sidepanel.html、background.js。
3. 在 Chrome 地址栏打开 chrome://extensions。
4. 开启「开发者模式」，点击「加载已解压的扩展程序」。
5. 选择上一步的扩展目录。
6. 在 Chrome 工具栏固定 ToolOrbit 浏览器扩展，点击图标打开侧栏。

### 从旧版本升级

1. 备份旧扩展目录和自建子插件 ZIP。
2. 下载并解压新版本 ZIP 到临时目录。
3. 关闭 ToolOrbit 侧栏，将新版本文件复制覆盖到原先已加载的扩展目录。
4. 打开 chrome://extensions，找到 ToolOrbit，点击「重新加载」。
5. 打开侧栏，检查版本号、插件列表和原有设置。

不要先卸载旧扩展。Manifest 固定密钥用于保持扩展 ID；使用原加载目录覆盖更新可以减少本地数据和子插件设置迁移风险。

### 从 GitHub Actions 下载构建产物

Actions Artifact 下载后会有一层 GitHub ZIP 包装：先解压 Artifact ZIP，取得内部的 ToolOrbit_Browser_Extension.zip，再解压内部 ZIP。最终应选择直接包含 manifest.json 的目录。

ToolOrbit_Browser_Extension.zip 本身是扩展安装目录的 ZIP，不是 CRX，也不是 Chrome Web Store 安装包。

## Security and limitations

- V1.7 third-party ZIP import supports declarative JSON packages only. It does not install or execute arbitrary JavaScript. Trusted source-code plugins must still be reviewed, packaged into the extension source tree and reloaded.
- Chrome Manifest V3 does not allow remote hosted code or `eval`-style dynamic execution.
- Plugin capabilities filter the SDK browser API facade; they are not a substitute for reviewing trusted plugin source code.
- Optional website access must be requested by a user gesture.
- Plugin messages and the event bus are in-memory; they are not durable across a side-panel reload.
- Plugin storage namespaces are separate, but all data still resides in Chrome extension local storage.
- Only one plugin view is active in the side panel at a time.
- Element fill uses DOM setters and dispatches input/change events; it is not guaranteed to reproduce trusted physical keyboard input.
- Element click uses the page's `.click()` method. Sites requiring a trusted user gesture may reject it.
- The resource viewer reads Performance API entries only; it does not capture request/response bodies, cookies, authorization headers, WebSocket frames or full network traffic.
- No payment, purchase, deletion, account security or other consequential action should be run unattended.

## V1.7 package format

A package ZIP contains `plugin.json` and optional `README.md` at the root (a single enclosing folder is also accepted). See `examples/hello-declarative-plugin.zip` and `PLUGIN_PACKAGE_FORMAT.md`.

## Tests

```bash
node --experimental-default-type=module tests/plugin-runtime.smoke.mjs
node --experimental-default-type=module tests/browser-api.smoke.mjs
node --experimental-default-type=module tests/plugin-package-manager.smoke.mjs
node --experimental-default-type=module tests/site-integrations.smoke.mjs
```

## Automated QA and Chrome regression

The repository runs a pull-request check for Manifest V3 metadata, local resource references, side-panel element bindings, bundled artwork, JavaScript syntax and the four existing smoke-test suites (Browser Automation API, Plugin Package Manager, Plugin Runtime and Site Integrations). A distributable ZIP is uploaded as a GitHub Actions artifact after successful validation.

For real-browser interaction and visual checks, follow the Chrome QA checklist in `modules/browser-extensions/ToolOrbitBrowserExtension/docs/`. Automated checks do not replace loading the unpacked extension in Chrome.
