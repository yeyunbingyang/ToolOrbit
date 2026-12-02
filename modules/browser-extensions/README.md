# 浏览器插件专区

## ToolOrbit 浏览器扩展

独立 Chrome 主扩展，在浏览器中显示为 ToolOrbit 浏览器扩展 V1.8.2。打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择 `modules/browser-extensions/ToolOrbitBrowserExtension/extension/`。已加载该目录的用户可直接从工具栏打开侧栏。

V1.8 把项目原有的三组浏览器扩展并进主扩展的侧栏，工具栏不再需要安装多个扩展：

| 侧栏模块 | 原扩展 | 作用 |
| --- | --- | --- |
| 网页采集 | `archive-WebsiteCapture` 的 `browser-extension` | 在原网页标记相似链接，确认后交给本机采集队列 |
| 原帖连看 | `archive-Sehuatang` 的 `chrome-reading` | 恢复连看队列，帖子页显示上下条与阅读标记 |
| SupJav 标签过滤 | `hv-SupJav` 的 `supjav-mosaic-filter` | 演员分页隐藏标题不含指定标签的作品 |

- [使用手册](ToolOrbitBrowserExtension/docs/使用手册.md)
- [子插件接入手册](ToolOrbitBrowserExtension/docs/子插件接入手册.md)
- [版本变更](ToolOrbitBrowserExtension/extension/CHANGELOG.md)

扩展源码随仓库管理，`ToolOrbitBrowserExtension/extension/` 就是 Chrome 加载目录。目录迁移后，请在 `chrome://extensions` 中为现有开发扩展重新选择新目录并点击重新加载；Manifest 固定密钥保持不变，扩展 ID 不变。Chrome 配置文件保存网站授权、子插件包和设置。
