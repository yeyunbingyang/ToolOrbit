# 百工台 · Baigong

面向 Windows 10/11 的本机工作台，支持软件、项目、文件夹、运行进程、技能与插件管理。外观支持十款 React Bits 背景，其中字符地平线为默认背景。

> **命名**：中文显示名「百工台」，英文短标识 `Baigong`，定位副标题 *Local tool & AI asset hub*。原名「AI 全局工作台 / AI Global Workbench」。
> 技术标识已统一为 `baigong`：npm 包与 Rust crate 名、EXE 均为 `baigong`，`identifier` 为 `local.mytools.baigong`。项目目录名可自定义，当前源码副本位于 `F:\baigong`，不影响运行。

## 运行

> **源码副本**：本目录只含源码与资料，未包含 `node_modules`、`src-tauri/target`、`dist`、`.runtime`。首次使用需先运行 `npm ci`，再按下方命令重新构建发布版 EXE。

> **从旧版升级**：切换技术标识后需重新生成发布版 EXE（`npm run tauri build -- --no-bundle`），`start.bat` 才会找到 `baigong.exe`。首次启动会把旧目录 `%LOCALAPPDATA%\local.mytools.ai-global-workbench` 中的 `settings.json`、`managed-instance.json` 和 `logs/` 里缺失的文件复制到 `%LOCALAPPDATA%\local.mytools.baigong`（已存在的不覆盖），旧目录保留作为回滚；若此前用 NSIS 安装包装过旧版，请先卸载旧版再安装新版（identifier 变化会断开自动升级链）。

双击项目根目录的 `start.bat` 打开百工台。也可以运行 `start.bat -Check` 检查发布版 EXE 和插件源码是否就绪。启动失败时，错误会显示在控制台，并记录到 `%LOCALAPPDATA%\local.mytools.baigong\logs\launcher.log`。

双击根目录的 `start-web.bat` 可在默认浏览器打开百工台 Web UI，地址为 `http://127.0.0.1:1421/`。网页端和桌面端共用发布版 EXE、外观设置以及插件服务。网页端可启动、停止和重启插件，也可查看运行日志。插件页面通过浏览器标签页打开。使用完毕可点击侧栏的「关闭网页服务」。

开发环境需要 Node.js、Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2 Runtime。在本目录运行：

```powershell
npm ci
npm run tauri dev
```

执行 `npm run tauri build` 生成 Windows 安装包。使用 `npm run tauri build -- --no-bundle` 可在 `src-tauri/target/release/` 生成独立 EXE。

## 本机资源管理

百工台支持软件和文件夹登记、项目运行、日志、技能版本及备份恢复。桌面与网页共用 `%LOCALAPPDATA%\local.mytools.baigong\catalog.sqlite3`。 [现行需求与路线图](docs/现行需求与路线图.md)

## 百度网盘工作台

百工台直接管理 [plugins/drive-BaiduPanFilesTransfers](plugins/drive-BaiduPanFilesTransfers/) 中的完整源码。首次启动会显示实际命令，缺失的 Python 依赖经确认后安装到该插件自己的 `venv-workbench` 环境。移动百工台时，启动脚本、发布版 EXE 和 `plugins` 目录应放在同一项目目录结构中。

插件卡片可在百工台内启动 WebUI，也可以在 Windows 默认浏览器中打开。两个入口共用同一个本机服务，服务未启动时会先启动。返回插件页、切换导航或退出主程序时，插件服务继续运行。重新打开百工台可恢复查看和操作。外部启动的实例显示为“外部运行”，需从原入口退出。如果仍有接入前启动的旧版实例，退出旧版后即可启动新版。请求停止时，现有批次可以继续。暂停的批次需恢复后才能完成。重启的后半段（重新启动服务）需要百工台保持打开。

插件的 Git 仓库和 `workbench` 分支在插件目录中单独维护。插件页显示当前分支、提交和改动数，并提供源码目录和终端入口。启动时会显示依赖安装和服务运行日志。外观设置保存在百工台的 Windows 本机应用数据目录中。

## 命令行

发布目录中的 `baigong-cli.exe` 与 `baigong.exe` 放在一起。将此目录加入当前 PowerShell 的 PATH，即可从其他目录运行。

```powershell
$env:Path = "$(Join-Path $PWD 'src-tauri\target\release');$env:Path"
baigong-cli --json doctor
baigong-cli --json resources --query 编辑器
baigong-cli --json status
```

用 `inspect <登记或配置ID>` 查看启动命令，确认后执行 `start <ID> --yes`。用 `logs <实例ID>` 查看日志，`stop <实例ID>` 请求停止。JSON 成功响应有 `ok` 和 `data`，失败响应有 `ok` 和 `error`。退出码 0 为成功，1 为核心或操作失败，2 为参数错误。 [配套 Skill](.agents/skills/baigong-cli/SKILL.md)

## 项目资料

[现行需求与路线图](docs/现行需求与路线图.md) · [功能实现说明](docs/功能实现说明.md) · [现行交互原型](docs/现行交互原型.md) · [历史资料](docs/README.md)

## 第三方组件

背景和反光卡片来自 React Bits。许可与版权声明见 [React Bits 许可](public/React-Bits-LICENSE.txt)。
