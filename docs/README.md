# 百工台 · Baigong 项目资料

> 本目录保存 v0.2 阶段的历史需求稿与原型。其中的「工作台」通称、示例路径 `D:\AI-Workbench` 和 `Workbench` 字样均为当时写法；现行产品名为「百工台 · Baigong」。

## 原始需求与原型

- [需求文档 v0.2（Markdown）](prd-v0.2/PRD_v0.2.md)
- [需求文档 v0.2（Word）](prd-v0.2/PRD_v0.2.docx)
- [交互原型 v0.2](prd-v0.2/prototype/index.html)，可直接在浏览器中打开。
- [界面参考图](prd-v0.2/assets/ui_reference.png)和[原型说明](prd-v0.2/README.md)。

v0.2 原型用于讨论布局和交互，软件启动和停止是模拟操作。以下实施决定在 v0.2 提出后确认。

## 已实施的需求变更

| 主题 | 当前实现 |
|---|---|
| Windows 桌面主程序 | Tauri 2、React/TypeScript 和 Rust，项目根目录提供 `start.bat`。 |
| 插件源码 | 百度网盘工作台的源码在项目的 `plugins/BaiduPanFilesTransfers/`，由独立 Git 仓库及 `workbench` 分支维护。主程序从该目录启动，插件页提供 Git 状态、源码目录和终端入口。 |
| 启动和界面 | 插件卡片提供百工台内打开 WebUI、在 Windows 默认浏览器打开、运行日志和源码入口。两个 WebUI 入口共用同一个本机服务。首次安装依赖在卡片内确认，安装到该插件的 Python 虚拟环境。 |
| 进程和日志 | 支持查看依赖安装和服务日志、启动、停止和重启。关闭百工台后服务可继续运行，停止会等待现有批次处理完成。 |
| 界面 | 中文导航。设置提供十款可切换背景，默认 Gradient ASCII。插件管理面板使用 ReflectiveCard。 |

软件资源库、文件夹管理、Skills、MCP 与 AI 对接保留为 v0.2 的后续需求。
