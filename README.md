# ToolOrbit

面向 Windows 10/11 的本机工作台，可登记软件、项目和文件夹，管理浏览器书签、运行进程、技能及本机应用。提供 Tauri 桌面端和本机 WebUI。

项目名称为 ToolOrbit。npm 包和 Rust 程序使用小写标识 `toolorbit`，Windows 应用标识为 `local.mytools.toolorbit`。

## 运行

首次使用时先安装构建环境，再在综合菜单选择 [4] 打包 EXE。需要应用源码改动时重新打包。启动前请退出已运行的 ToolOrbit 实例。

从旧版升级前先退出旧版及其托管任务。首次启动时，如果新数据目录不存在，ToolOrbit 会整体迁移上一版的数据目录，包括数据库和插件数据。如果新目录已经存在，会使用新目录。由于 Windows 应用标识已变更，以前通过 NSIS 安装的版本需手动卸载。

双击 `ToolOrbit.bat` 打开综合菜单。[1] 启动桌面，[5] 启动 WebUI，两者共用最近一次打包的 `.runtime/dist/toolorbit.exe`。操作日志按次写入 `.runtime/logs/`。独立启动命令为 `script/start.bat`（桌面）和 `script/start-webui.bat`（WebUI，原 `script/start.bat -Web` 仍可用）。`script/stop-webui.bat` 或综合菜单 [8] 停止当前仓库的 WebUI，可用 `-Port` 指定本次监听端口。

选择 [5] 后，在服务就绪时用浏览器打开 `http://127.0.0.1:1421/`。桌面端和网页端共用外观设置及插件服务。网页端可启动、停止和重启插件，也可查看运行日志。使用完毕可点击侧栏的「退出服务」。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `app/frontend/` | 桌面端与 WebUI 共用的 React、TypeScript 和 Vite 前端 |
| `app/backend/` | Tauri 桌面端、CLI 和共享 Rust 核心 |
| `modules/apps/public/` | 随仓库交付的简历制作、3D 工作室、RINGS、开发环境恢复与软件管理 |
| `modules/apps/private/` | 本机私有应用，使用独立 Git 仓库 |
| `modules/tools/` | 独立工具，包括 PikPak 云下载助手 |
| `modules/browser-extensions/` | ToolOrbit Chrome 扩展与内置子插件 |
| `script/` | 宿主启动、环境检查、安装和打包脚本 |

根目录的 `Git管理.bat` 可查看各应用归属的仓库，并提供状态、差异、暂存、提交、快进拉取和推送。宿主继续扫描旧 `plugins/` 位置，已有私有应用可从原路径使用。 [项目结构与迁移规范](docs/项目结构整理.md) · [应用接入与 Git 管理](modules/apps/README.md)

## 开发与构建

开发环境需要 Node.js、Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2 Runtime。从仓库根目录运行：

```powershell
cd app/frontend
npm ci
npm run tauri dev
```

执行 `npm run tauri build` 生成 Windows 安装包。使用 `npm run tauri build -- --no-bundle` 可在 `app/backend/target/release/` 生成独立 EXE。
综合菜单的「打包 EXE」在构建成功后将程序复制到 `.runtime/dist/` 并输出路径。

开发 WebUI 时，在综合菜单选择 [6]，待 Rust 后端就绪后打开 Vite 输出的 Local 地址。默认从 1422 开始，端口占用时顺延。前端支持热更新，修改 Rust 后需重新启动 [6]。首次编译后复用 `.runtime/build/webui-dev`。开发模式使用实际应用数据，启动前请关闭正式版。

## 本机资源管理

ToolOrbit 支持软件和文件夹登记、项目运行、日志、技能版本及备份恢复。桌面与网页共用 `%LOCALAPPDATA%\local.mytools.toolorbit\catalog.sqlite3`。 [现行需求与路线图](docs/现行需求与路线图.md)

应用数据、运行日志和技能快照保存在 `%LOCALAPPDATA%\local.mytools.toolorbit`。在设置页创建工作区备份，恢复前先查看预览；技能库另有专用备份和恢复入口。凭据值由 Windows 凭据管理器保存，不包含在工作区备份中。

仓库内的 `.runtime/` 保存操作日志、WebView 配置、安装锁和打包成品。验收截图、排障脚本及隔离数据放在 `.dev/tasks/`，历史验收资料放在 `.dev/archive/`。Vite 和 Cargo 继续使用各自的构建目录。

## 百度网盘工作台

新接入可放在 `modules/apps/private/drive-BaiduPanFilesTransfers/`。旧位置 `plugins/drive-BaiduPanFilesTransfers/` 继续兼容。首次启动会显示实际命令，缺失的 Python 依赖经确认后安装到应用自己的 `venv-workbench` 环境。

插件卡片可在 ToolOrbit 内启动 WebUI，也可以在 Windows 默认浏览器中打开。两个入口共用同一个本机服务，服务未启动时会先启动。返回插件页、切换导航或退出主程序时，插件服务继续运行。重新打开 ToolOrbit可恢复查看和操作。外部启动的实例显示为“外部运行”，需从原入口退出。如果仍有接入前启动的旧版实例，退出旧版后即可启动新版。请求停止时，现有批次可以继续。暂停的批次需恢复后才能完成。重启的后半段（重新启动服务）需要 ToolOrbit保持打开。

插件页提供源码目录和终端入口。启动时会显示依赖安装和服务运行日志。外观设置保存在 ToolOrbit的 Windows 本机应用数据目录中。

## 命令行

发布目录中的 `toolorbit-cli.exe` 与 `toolorbit.exe` 放在一起。将此目录加入当前 PowerShell 的 PATH，即可从其他目录运行。

```powershell
$env:Path = "$(Join-Path $PWD 'app\backend\target\release');$env:Path"
toolorbit-cli --json doctor
toolorbit-cli --json resources --query 编辑器
toolorbit-cli --json status
```

用 `inspect <登记或配置ID>` 查看启动命令，确认后执行 `start <ID> --yes`。用 `logs <实例ID>` 查看日志，`stop <实例ID>` 请求停止。JSON 成功响应有 `ok` 和 `data`，失败响应有 `ok` 和 `error`。退出码 0 为成功，1 为核心或操作失败，2 为参数错误。 [配套 Skill](.agents/skills/toolorbit-cli/SKILL.md)

## 项目资料

[现行需求与路线图](docs/现行需求与路线图.md) · [功能实现说明](docs/功能实现说明.md) · [现行交互原型](docs/现行交互原型.md) · [历史资料](docs/README.md)

## 独立工具与浏览器扩展

- PikPak 云下载助手通过 `modules/tools/start-pikpak.bat` 启动。 [工具说明](modules/tools/README.md)
- 在 Chrome 扩展管理页开启开发者模式，加载 `modules/browser-extensions/ToolOrbitBrowserExtension/extension/`。旧检出迁移后，在原扩展条目中重新选择加载目录。 [浏览器扩展说明](modules/browser-extensions/README.md)

## 第三方组件

背景和反光卡片来自 React Bits。 [许可与版权声明](app/frontend/public/React-Bits-LICENSE.txt)
