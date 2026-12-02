## V1.9.1 — Button interaction repair (Impeccable Animate / Polish / Harden)

- 按原始 `reva-button-lab.html` 拆分真实图层：像素花朵纹理独立于两层涟漪，不再把纹理与 ripple 混用同一个伪元素。
- 修复上一版 `overflow:hidden` 裁切涟漪的问题；双层扩散环现在从按钮边界向外扩张。
- 恢复参考交互节奏：鼠标悬停亮蓝与双层光环；按下触发独立的两层涟漪；释放立即结束按压底色，但涟漪继续播放至完成。
- 补齐触屏、键盘 Space / Enter、pointercancel、pointerleave、lostpointercapture、窗口失焦和 disabled 状态。
- 尊重 `prefers-reduced-motion`：保留颜色状态反馈，关闭扩散动画。
- 花朵纹理只放在首页主 CTA，其他主按钮保持更克制的双层反馈，避免所有按钮重复装饰。
- 不引入 WebGL、第三方动效库或远程资源；保留 Manifest V3、扩展 ID、权限、插件 ID、消息协议和数据结构。

## V1.9.0 — Ice Blue / Revaprasetya-inspired visual replacement

- 将浏览器扩展从 HUXLEY 红黑工业 HUD 完整切换为白底、海军蓝、亮蓝与冰蓝面板的清爽视觉体系。
- 采用 Bricolage Grotesque / IBM Plex Mono 字体栈；扩展页不加载远程字体脚本，使用系统回退以符合 Manifest V3 CSP。
- 首页改为横向品牌栏、留白 Hero、细分隔线、轻量卡片和清晰的模块目录。
- 主按钮复现参考 HTML 中的像素抖动花朵纹理、深蓝到亮蓝悬停、双层蓝色涟漪和轻微光晕。
- 表单、插件管理器、浏览器自动化、可视化交互和工作流界面统一切换为白色/冰蓝表面。
- 以轻量 CSS 动效代替参考页的整页 WebGL 水波模拟，保留 reduced-motion 降级，不增加运行时依赖。
- 保留 Manifest V3、扩展 ID、权限、插件 ID、消息协议、本地数据结构和所有既有功能逻辑。

## V1.8.4 — 模块快速查找

- 首页新增模块搜索，可按插件中文名称、原始名称、ID、功能描述、分类、版本、运行状态及能力关键词实时筛选。
- 新增系统工具、浏览器、自动化、内容工具、通用工具分类快捷过滤。
- 支持 Ctrl + K 与 / 快速聚焦搜索框；Esc 清空搜索，搜索为空时再次按 Esc 退出焦点。
- 提供实时结果数量、无匹配提示和一键清除搜索/分类筛选。
- 保留插件卡片原有点击行为、模块排序、插件运行时和现有权限。

## V1.8.3 — 首页排版优化（Impeccable Layout）

- 将首页内容区最大宽度扩展至 1120px，仅作用于插件板首页，不改变插件功能页的阅读宽度。
- 宽屏使用两列模块目录；插件管理器作为系统入口跨列展示，奇数尾项在宽屏下跨列收束。
- 820px 以下回退为单列；320–480px 侧栏保持单列、可读字号与无横向溢出。
- Hero 改为两行标题，移除标题上方的装饰性眉题，调整标题、说明与主操作的间距。
- 优化模块卡片的图标尺寸、说明行距、状态标签位置与卡片间距。
- 扩展版本更新为 1.8.3；保留 HUXLEY 冷蓝黑、信号红、原图素材、插件 ID、权限和数据结构。

## V1.8.2 — 中文界面与可读性优化

- Chrome 扩展列表、插件管理器与首页主要信息统一使用中文命名，英文技术标识仅作为必要的次级信息保留。
- 将七个内置插件的显示名称调整为中文，不修改内部插件 ID、文件名或调用接口。
- 将插件编号、版本、分类和权限拆分为独立标签，并提供中文能力名称。
- 提高管理器标题、插件名称、描述、状态、统计数字、按钮和插件包说明的字号与对比度。
- 优化窄侧栏下的统计布局和插件操作按钮排列。
- 扩展版本更新为 1.8.2，不更改 Manifest V3 权限和本地数据结构。

# Changelog

## V1.8.1 — HUXLEY Interface

- Rebranded the Chrome side panel as ToolOrbit Browser Extension while preserving the existing extension key, ID, plugin IDs and runtime interfaces.
- Added the vertical ToolOrbit brand rail, HUXLEY-inspired hero artwork, HUD reticle, technical labels and module directory codes.
- Reworked shared surfaces, typography, buttons, form controls, plugin cards, package review, browser console and workflow canvas into the cool industrial HUXLEY design system.
- Bundled the supplied visual reference as a compressed local WebP asset; no remote image request is required.
- Added compact-width responsive styling and reduced-motion support.
- Kept all existing V1.8 site integrations, local service routing and user-approved host permissions unchanged.

## V1.8.0 — Site Integrations

- Added three site-integration modules to the shared side panel: 网页采集, 原帖连看 and SupJav 标签过滤.
- Moved the page scripts of the three former standalone extensions into `content/` and keeps their in-page UI, shortcuts and filtering rules unchanged.
- Added `core/capture-service.js`: local service discovery (28717, then 28780–28799), sender validation and collect submission.
- Added `core/reading-service.js`: per-tab reading queue, navigation, mark sync and on-demand content-script registration.
- Added `core/supjav-service.js`: cast-page detection, optional auto-registration and manual apply to the active tab.
- Background service worker is now an ES module and routes side-panel and content-script messages in one place.
- Pinned the extension ID with a manifest `key` so the local capture service can verify submissions without extra configuration.
- Added `http://127.0.0.1/*` as a required host permission for the two local services; website access stays optional and user-approved.
- Added `tests/site-integrations.smoke.mjs`.
- Restyled the whole side panel with a red-black mechanical theme: near-black red-tinted canvas, signal red kept for structure and state, HUD corner brackets, scanlines and mono technical labels, red primary buttons with a soft glow.

## V1.7.0 — Plugin Ecosystem & Package Manager

- Added local ZIP package import and central-directory parsing.
- Added CRC32 validation, package fingerprinting and archive size limits.
- Added strict `plugin.json` schema, capability and app-version validation.
- Added dependency resolution, exact / minimum version ranges and cycle detection.
- Added declarative plugin runtime with safe text, input, output and button components.
- Added allowlisted actions: list tabs, page info, find elements, read text, fill with confirmation, open HTTP(S) URL and show message.
- Added package installation, upgrade, five-version history, rollback and uninstall.
- Added isolated declarative plugin settings using Plugin SDK scoped storage.
- Added package preview, compatibility diagnostics and package-manager log integration.
- Added sample `hello-declarative-plugin.zip`.
- Explicitly rejects executable JavaScript, HTML, nested assets, remote code, encrypted ZIPs and ZIP64.
- Added package-manager smoke tests, including path traversal and executable archive rejection.
