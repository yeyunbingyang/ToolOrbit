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
