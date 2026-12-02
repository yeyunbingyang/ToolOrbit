# ToolOrbit

面向 Windows 10/11 的本机工作台，支持软件、项目、文件夹、运行进程、技能与插件管理。外观支持十款 React Bits 背景，其中字符地平线为默认背景。

项目名称为 ToolOrbit。npm 包和 Rust 程序使用小写标识 `toolorbit`，Windows 应用标识为 `local.mytools.toolorbit`。

## 运行

首次使用时先安装构建环境，再在综合菜单选择 [4] 打包 EXE。需要应用源码改动时重新打包。启动前请退出已运行的 ToolOrbit 实例。

从旧版升级前先退出旧版及其托管任务。首次启动时，如果新数据目录不存在，ToolOrbit 会整体迁移上一版的数据目录，包括数据库和插件数据。如果新目录已经存在，会使用新目录。由于 Windows 应用标识已变更，以前通过 NSIS 安装的版本需手动卸载。

双击 `ToolOrbit.bat` 打开综合菜单。[1] 启动桌面，[5] 启动 WebUI，两者共用最近一次打包的 `.runtime/dist/toolorbit.exe`。操作日志按次写入 `.runtime/logs/`。独立启动命令为 `script/start.bat`（桌面）和 `script/start-webui.bat`（WebUI，原 `script/start.bat -Web` 仍可用）。`script/stop-webui.bat` 或综合菜单 [8] 停止当前仓库的 WebUI，可用 `-Port` 指定本次监听端口。

选择 [5] 后，在服务就绪时用浏览器打开 `http://127.0.0.1:1421/`。桌面端和网页端共用外观设置及插件服务。网页端可启动、停止和重启插件，也可查看运行日志。使用完毕可点击侧栏的「退出服务」。

开发环境需要 Node.js、Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2 Runtime。在本目录运行：

```powershell
cd app/frontend
npm ci
npm run tauri dev
```

执行 `npm run tauri build` 生成 Windows 安装包。使用 `npm run tauri build -- --no-bundle` 可在 `app/backend/target/release/` 生成独立 EXE。
综合菜单的「打包 EXE」在构建成功后将程序复制到 `.runtime/dist/` 并输出路径。

## 本机资源管理

ToolOrbit支持软件和文件夹登记、项目运行、日志、技能版本及备份恢复。桌面与网页共用 `%LOCALAPPDATA%\local.mytools.toolorbit\catalog.sqlite3`。 [现行需求与路线图](docs/现行需求与路线图.md)

应用数据、运行日志和技能快照保存在 `%LOCALAPPDATA%\local.mytools.toolorbit`。在设置页创建工作区备份，恢复前先查看预览；技能库另有专用备份和恢复入口。凭据值由 Windows 凭据管理器保存，不包含在工作区备份中。

仓库内的 `.runtime/` 保存操作日志、WebView 配置、安装锁和打包成品。验收截图、排障脚本及隔离数据放在 `.dev/tasks/`，历史验收资料放在 `.dev/archive/`。Vite 和 Cargo 继续使用各自的构建目录。

随附插件放在 `modules/apps/public/`，随 ToolOrbit 主仓库维护。私有插件放在 `modules/apps/private/`，通过独立私有 Git 仓库维护。ToolOrbit 主程序可独立从源码打包。 [插件 Git 管理](modules/apps/README.md#git-管理)

## 百度网盘工作台

将百度网盘工作台放在本机的 `plugins/drive-BaiduPanFilesTransfers/`。首次启动会显示实际命令，缺失的 Python 依赖经确认后安装到该插件自己的 `venv-workbench` 环境。移动 ToolOrbit 时，应保留启动脚本、源码和 `plugins` 的项目相对结构。

插件卡片可在ToolOrbit内启动 WebUI，也可以在 Windows 默认浏览器中打开。两个入口共用同一个本机服务，服务未启动时会先启动。返回插件页、切换导航或退出主程序时，插件服务继续运行。重新打开ToolOrbit可恢复查看和操作。外部启动的实例显示为“外部运行”，需从原入口退出。如果仍有接入前启动的旧版实例，退出旧版后即可启动新版。请求停止时，现有批次可以继续。暂停的批次需恢复后才能完成。重启的后半段（重新启动服务）需要ToolOrbit保持打开。

插件页提供源码目录和终端入口。启动时会显示依赖安装和服务运行日志。外观设置保存在ToolOrbit的 Windows 本机应用数据目录中。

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

## 第三方组件

背景和反光卡片来自 React Bits。许可与版权声明见 [React Bits 许可](public/React-Bits-LICENSE.txt)。
WebUI 开发时选择综合菜单 [6]，待终端显示网页服务就绪后打开 Vite 输出的 Local 地址，默认端口为 1422，占用时自动顺延。前端修改会热更新，修改 Rust 后退出并重选 [6]。首次编译独立 Rust 后端，后续复用 `.runtime/build/webui-dev`。开发模式使用真实数据，启动前请关闭正式版；首次交付请重打包正式版以启用共享数据锁。


## 浏览器插件

`browser-PluginBoard` 是独立的 Chrome 主扩展，可在 Chrome 扩展管理页直接加载。扩展目录和手册见[浏览器插件专区](modules/browser-extensions/README.md)。

项目布局和根目录 Git 面板用法见 [项目结构整理](docs/项目结构整理.md)。
