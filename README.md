# 百工台 · Baigong

面向 Windows 10/11 的本机桌面工具。侧栏提供概览、插件和设置。外观支持十款 React Bits 背景，其中字符地平线为默认背景。

> **命名**：中文显示名「百工台」，英文短标识 `Baigong`，定位副标题 *Local tool & AI asset hub*。原名「AI 全局工作台 / AI Global Workbench」。
> 技术标识已统一为 `baigong`：npm 包与 Rust crate 名、EXE 均为 `baigong`，`identifier` 为 `local.mytools.baigong`。项目目录名可自定义，当前源码副本位于 `F:\baigong`，不影响运行。

## 运行

> **源码副本**：本目录只含源码与资料，未包含 `node_modules`、`src-tauri/target`、`dist`、`.runtime`。首次使用需先运行 `npm ci`，再按下方命令重新构建发布版 EXE。

> **从旧版升级**：切换技术标识后需重新生成发布版 EXE（`npm run tauri build -- --no-bundle`），`start.bat` 才会找到 `baigong.exe`。首次启动会把旧目录 `%LOCALAPPDATA%\local.mytools.ai-global-workbench` 中的 `settings.json`、`managed-instance.json` 和 `logs/` 里缺失的文件复制到 `%LOCALAPPDATA%\local.mytools.baigong`（已存在的不覆盖），旧目录保留作为回滚；若此前用 NSIS 安装包装过旧版，请先卸载旧版再安装新版（identifier 变化会断开自动升级链）。

双击项目根目录的 `start.bat` 打开百工台。也可以运行 `start.bat -Check` 检查发布版 EXE 和插件源码是否就绪。启动失败时，错误会显示在控制台，并记录到 `%LOCALAPPDATA%\local.mytools.baigong\logs\launcher.log`。

开发环境需要 Node.js、Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2 Runtime。在本目录运行：

```powershell
npm ci
npm run tauri dev
```

执行 `npm run tauri build` 生成 Windows 安装包。使用 `npm run tauri build -- --no-bundle` 可在 `src-tauri/target/release/` 生成独立 EXE。

## 百度网盘工作台

百工台直接管理 [plugins/BaiduPanFilesTransfers](plugins/BaiduPanFilesTransfers/) 中的完整源码。首次启动会显示实际命令，缺失的 Python 依赖经确认后安装到该插件自己的 `venv-workbench` 环境。移动百工台时，启动脚本、发布版 EXE 和 `plugins` 目录应放在同一项目目录结构中。

插件卡片可在百工台内启动 WebUI，也可以在 Windows 默认浏览器中打开。两个入口共用同一个本机服务，服务未启动时会先启动。返回插件页、切换导航或退出主程序时，插件服务继续运行。重新打开百工台可恢复查看和操作。外部启动的实例显示为“外部运行”，需从原入口退出。如果仍有接入前启动的旧版实例，退出旧版后即可启动新版。请求停止时，现有批次可以继续。暂停的批次需恢复后才能完成。重启的后半段（重新启动服务）需要百工台保持打开。

插件的 Git 仓库和 `workbench` 分支在插件目录中单独维护。插件页显示当前分支、提交和改动数，并提供源码目录和终端入口。启动时会显示依赖安装和服务运行日志。外观设置保存在百工台的 Windows 本机应用数据目录中。

## 项目资料

[项目需求与原型](docs/README.md)包括原始 PRD v0.2、HTML 原型、界面参考图和后续实施变更。

## 第三方组件

背景和反光卡片来自 React Bits。许可与版权声明见 [React Bits 许可](public/React-Bits-LICENSE.txt)。
