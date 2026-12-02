# 插件源码

ToolOrbit 从各插件子目录读取源码和运行插件。

## 界面验收范围

所有已接入及新增插件面向 Windows 桌面。WebUI 在桌面浏览器和 ToolOrbit 内嵌工作区验收。按插件声明的最小工作区检查桌面缩窗和分屏，移动设备不列入验收。

## Git 管理

固定插件的项目目录统一放在 `modules/apps/public/`，源码、Manifest 和启动脚本随 ToolOrbit 提交到同一个 Git 仓库。本地数据和运行环境按主仓库的忽略规则排除。

主仓库忽略整个 `modules/apps/private/`。现行做法是把私有插件汇总成一个仓库：`modules/apps/private/` 即仓库根，远端为 `git@github.com:yeyunbingyang/toolorbit-plugins-private.git`，各插件放在其直属子目录。也可以将单个插件仓库克隆到 `modules/apps/private/<项目名>/`。旧位置 `plugins/<项目名>/` 仍可扫描。

私有仓库只提交源码与配置，`data/`、`.runtime/`、`.dev/`、虚拟环境、`node_modules`、构建产物、`*.sqlite3`、日志和凭据由 `modules/apps/private/.gitignore` 排除。

公开插件以普通文件随主仓库提交。插件项目已有独立 `.git` 时，纳入主仓库或私有汇总仓库前需归档完整 Git 元数据，并在原工作目录核对仓库归属。

## 插件必备文档

每个插件须保留以下五份 Markdown 文件，默认放在插件根目录。此要求适用于公开、私有和旧布局中的插件，也适用于仅提供终端操作的插件。五份文件随插件源码纳入对应的 Git 仓库。

| 文件 | 回答的问题 | 最低内容要求 |
| --- | --- | --- |
| `AGENTS.md` | AI 应该怎么工作？ | 技术栈、目录与入口、编码规则、开发和验证流程。 |
| `DESIGN.md` | 产品应该呈现什么视觉效果？ | 设计理念、配色、字体、布局、组件外观与动效。 |
| `COMPONENTS.md` | 具体组件应该怎么设计和复用？ | 组件清单、属性或输入、状态、交互及复用规则。 |
| `PRODUCT.md` | 产品服务谁、解决什么长期问题？ | 目标用户、产品定位、核心任务和长期约束。 |
| `PRD.md` | 产品究竟需要实现什么功能？ | 产品目标、功能范围、用户流程与可复现的验收标准。 |

DesignForge（`design-yeyunby-designforge`）的 `AGENTS.md` 和 `PRODUCT.md` 放在插件根目录，`PRD.md` 沿用 `docs/product/`，`DESIGN.md` 和 `COMPONENTS.md` 沿用 `docs/design/`。通过插件的 `AGENTS.md` 查找正文。

各文件可引用插件现有文档与源码，文档应说明用途和适用范围。`PRODUCT.md` 与 `PRD.md` 分别保留，可以互相引用。仅提供终端操作的插件可在设计与组件文档中记录终端菜单、输出反馈和适用的交互规则。计划中的功能、当前实现和实际验收结果应明确标记。

新建、接入或迁移插件目录时补齐五份文件，并核对内容和引用。已接入的存量插件在下一次涉及产品定位、需求或目录迁移时补齐。日常维护时，将产品定位、需求、视觉、组件或开发流程的变化同步到对应文档。

## 插件目录与日志

新建自研插件和正在实施目录迁移的自研插件在根目录下使用 `app/` 存放应用源码、静态资源源码、依赖清单、锁文件、构建配置和测试。前后端分离时使用 `app/frontend/` 和 `app/backend/`。根目录保留 `manifest.json`、综合 BAT、卡片图标及插件文档入口，其他操作入口放在 `script/`。数据、日志和打包产物按插件根目录或宿主分配路径独立定位。存量插件在单独的迁移任务中采用该布局，ToolOrbit 宿主使用 `app/frontend/` 和 `app/backend/`。见[技术栈目录模板](../../.agents/skills/toolorbit-project-layout/references/stack-layouts.md)。

新建和迁移自研插件交付时，检查源码归属及启动、构建脚本的实际工作目录，核对 Manifest、综合 BAT 和卡片图标仍从插件根目录定位。按[应用目录交付验收](../../.agents/skills/toolorbit-project-layout/references/integration.md#应用目录交付验收)和适用的[源码目录迁移验收](../../.agents/skills/toolorbit-project-layout/references/integration.md#源码目录迁移验收)记录结果。

本机 Web 项目须在侧栏导航底部或顶部导航尾部提供「退出服务」按钮，用于停止本次运行所属的前后端服务进程。见[退出服务与验收](../../.agents/skills/toolorbit-project-layout/references/stack-layouts.md#退出服务与验收)。

插件目录、根目录综合 BAT 的文件主名和ToolOrbit显示名采用 `功能方向-项目名`。例如 `image-VisualAtlas` 和 `audio-IndexTTS`。功能方向使用小写英文，项目名沿用正式写法，改名时保留内部 ID。

### 采集方向前缀

采集插件按主要内容选择小写前缀。

| 前缀 | 采集方向 | 示例 |
| --- | --- | --- |
| `hv` | H 视频，含动画 | `hv-Hanime1`、`hv-SupJav`、`hv-GalgameDev` |
| `dj` | 短剧 | `dj-Hongguo` |
| `hgame` | H 游戏 | `hgame-ACGYXJ-VIP` |
| `hcomic` | H 漫画 | `hcomic-WNACG` |

引用插件文件的外部快捷方式应使用当前目录名。已有插件布局和运行记录继续按 Manifest ID 匹配。

| 原目录 | 当前目录 |
| --- | --- |
| `acgyxj_vip`、`archive-ACGYXJ-VIP` | `hgame-ACGYXJ-VIP` |
| `artcraft-3d-studio` | `model-Artcraft-3D-Studio` |
| `galgame_shortdrama`、`video-Galgame-ShortDrama` | `hv-GalgameDev` |
| `gallery-dl` | `archive-ArchiveStudio` |
| `hanime1`、`archive-Hanime1` | `hv-Hanime1` |
| `hongguo-merged`、`video-Hongguo-Merged` | `dj-Hongguo` |
| `media-workbench` | `media-MediaWorkbench` |
| `software-manager-verify` | `system-SoftwareManager` |
| `supjav`、`video-SupJav` | `hv-SupJav` |
| `windows-scripting-verify` | `system-WindowsScripting` |
| `wnacg`、`archive-WNACG` | `hcomic-WNACG` |
| `bundled/Dev-Environment-Restore-verify` | `bundled/system-DevEnvironmentRestore` |
| `bundled/resume-studio` | `bundled/document-ResumeStudio` |

开发环境恢复工具的 WebUI 展示备份和恢复操作指引，执行操作从插件综合终端打开。Windows 脚本能力包的入口是 `guide.html` 和 `demo/`，用于阅读和演练。

项目根目录保存源码、Manifest、依赖清单和综合 BAT，操作入口放在 script/。插件可选择 data/ 保存项目内的数据库、用户文件与备份，或通过 TOOLORBIT_PLUGIN_DATA_DIR 使用按插件 ID 分配的宿主数据目录。插件应记录选用的位置和备份方式。

- `.runtime/` 保存本地运行时、安装临时文件、锁以及独立操作日志。日志位于 `.runtime/logs/`，按次保存并实时显示。ToolOrbit托管运行的标准输出和错误输出由宿主写入 `logs/runs/<实例 ID>/`。
- `.dev/tasks/<任务名>/` 保存 AI 调试截图、页面快照、测试数据和排障记录。设置工具的输出路径，或从该任务目录运行工具。独立日志和调试归档由维护者手动清理。
- 历史本机调试产物可在各插件的 `.dev/archive/2026-11-20-plugin-layout/` 下查找。Hanime1 以前纳入版本控制的排障截图和记录已移至其 `docs/archive/2026-11-20-plugin-layout/`。
- 本机打包的中间文件使用 `.runtime/build/`，成品归入 `.runtime/dist/`。随插件交付的便携程序和必要配套文件放在 `bin/`。
- 项目内采用的 `data/`、`.runtime/` 和 `.dev/` 均加入 Git 忽略规则。依赖和框架自带的构建目录按工具约定忽略。

VisualAtlas 采用项目内 data/，同时支持通过 VISUALATLAS_DATA_DIR 显式指定其他数据目录。

目录选择、迁移和验收步骤见[ToolOrbit项目目录规范 Skill](../../.agents/skills/toolorbit-project-layout/SKILL.md)。Tauri、Python＋Vite、纯前端、模型插件及 Windows 打包的最小结构见[技术栈模板](../../.agents/skills/toolorbit-project-layout/references/stack-layouts.md)，BAT 和 PowerShell 的模板与适配要求见[插件脚本规范](../../.agents/skills/toolorbit-project-layout/references/plugin-scripts.md)。

## 进程生命周期

独立启动与 ToolOrbit 托管必须行为一致：关掉终端就停服务，下次启动不被上次的残留实例占住端口。

- 本机服务用作业对象（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`）托管，外壳进程被强制结束时整棵进程树随之结束。ToolOrbit 托管已按此管理实例，插件的独立启动脚本要对齐，不能只依赖 `taskkill /T` 或 PowerShell 的 `finally`。
- 启动前按进程归属识别本插件的运行实例及残留。自动模式发现候选端口被占用或排除时记录原因并换用备用端口。显式指定端口冲突时返回失败，保留该端口的占用进程。
- 提供 `script/stop-webui.bat` 与同名 PS1，带 `-Port` 时只处理该端口，省略时按归属识别正在监听的实例；已有优雅退出入口的插件优先沿用退出流程。标准独立停止入口按插件作业对象结束进程树。综合菜单同时提供「停止服务」入口。
- 公共实现放在 `script/PluginProcess.ps1` 之类的单一模块里复用。写法和验收步骤见[插件脚本规范](../../.agents/skills/toolorbit-project-layout/references/plugin-scripts.md#进程生命周期)。

## 扫描与配置

扫描识别 `modules/apps/public/`、`modules/apps/private/`、旧 `plugins/`（包括公共和私有分组）和工作区 `Plugins/` 下的直属项目。在插件页点击「扫描插件」，选择项目后打开「脚本配置」。扫描读取项目根目录和 `script`、`scripts`、`bin`、`launcher` 下的入口。预览后保存，ToolOrbit 将 `manifest.json` 写入项目根目录，更新时保留 `manifest.json.bak`。目录不可写时，可从预览下载 JSON。新旧扫描位置同 ID 时优先使用新目录。同一代目录中的重复 ID 会提示冲突。

### 插件卡片图标

将插件自己的 Logo 放在项目根目录（与 `manifest.json` 同级），文件名统一使用 `icon.svg`、`icon.png` 或 `icon.ico`。ToolOrbit 按这个顺序查找，建议只提供一个文件，大小不超过 256 KiB。扫描插件时自动识别，即使插件服务处于离线状态也能显示。缺少图片、文件不可读或图片加载失败时，使用 Manifest 的 `icon` 内置图标。

### Manifest v2

```json
{
  "schemaVersion": 2,
  "id": "local-web-tool",
  "name": "本机网页工具",
  "version": "1.0.0",
  "icon": "web",
  "actions": {
    "start": {"kind": "node", "path": "server.js", "args": ["--host", "{host}", "--port", "{port}"], "execution": "managed"},
    "prepare": {"kind": "powershell", "path": "scripts/tool.ps1", "args": ["-Action", "install"], "execution": "managed"},
    "check": {"kind": "powershell", "path": "scripts/tool.ps1", "args": ["-Action", "check"], "execution": "managed"},
    "menu": {"kind": "powershell", "path": "scripts/tool.ps1", "args": ["-Action", "menu"], "execution": "terminal"}
  },
  "requirements": ["frontend/node_modules"],
  "web": {"openPath": "/", "healthPath": "/health"}
}
```

每项操作可配置独立的参数数组、相对工作目录和运行时。同一脚本可对应多个用途。环境检查退出码 `0` 表示通过，`10` 表示待准备，其他退出码显示失败。扫描时自动检查，打开或切到「运行」时按需补装并复检。选中插件后，在详情的「综合脚本」视图打开原始脚本菜单，支持回车、方向键与 Ctrl+C。

后台托管的 Web 服务可在界面关闭后继续运行。交互终端随ToolOrbit核心进程结束，切换插件、收起面板或刷新网页时可重新打开当前会话。百度网盘的启动和停止由内置适配器管理，其余脚本用途可在配置页设置。

标准 WebUI 启动脚本缺少托管设置时，可在脚本配置选择「填入建议配置」，核对打开路径和探测路径后预览保存。项目可通过 Manifest 声明经过验证的设置，扫描时直接生效。

### 可选启动参数

托管 WebUI 可以在 `actions.start` 中声明 `parameters`。省略字段或写空数组会直接启动。单候选默认传入。任一字段有多个候选时，首次启动会弹出选择器。以下字段可加入现有启动操作，脚本需要接收 `-Model`。

```json
"parameters": [
  {
    "id": "model",
    "label": "模型",
    "flag": "-Model",
    "choices": [
      {"value": "base", "label": "基础模型"},
      {"value": "large", "label": "大型模型"}
    ],
    "default": "base",
    "advanced": false
  }
]
```

标识与开关各自唯一。开关应使用脚本接受的 `-Name` 或 `--name`，每个候选值唯一，默认值必须是候选之一。固定参数保留在 `args`，开关不可重复，ToolOrbit独立分配主机与端口。参数值按独立命令行参数传入。重启沿用实例的选值。

### Manifest v1 兼容

既有文件可直接扫描。打开脚本配置并保存时，会将旧版的 `entry` 转换为 `actions.start`。

```json
{
  "schemaVersion": 1,
  "id": "local-web-tool",
  "name": "本机网页工具",
  "version": "1.0.0",
  "description": "示例",
  "icon": "web",
  "entry": {
    "kind": "node",
    "path": "server.js",
    "workingDirectory": ".",
    "runtime": "",
    "args": ["--host", "{host}", "--port", "{port}"]
  },
  "web": {"openPath": "/", "healthPath": "/health"},
  "permissions": ["启动本机 Web 服务"],
  "capabilities": ["打开工具网页"]
}
```

- `id` 使用小写字母、数字、点、连字符或下划线，并在ToolOrbit内唯一。入口与工作目录使用项目相对路径。启动类型支持 `exe`、`batch`、`powershell`、`python`、`node` 和 `dotnet`。
- 项目内的运行时可用相对路径指定。Python、Node.js 和 .NET 的 `runtime` 留空时从 PATH 查找对应的 EXE，启动预览会显示实际路径。可选图标使用 `app`、`web`、`drive` 或 `audio`。
- `web` 为可选字段。托管 WebUI 的参数须包含 `{port}`，`{host}` 会解析为 `127.0.0.1`。入口须持续运行，服务须在指定环回地址和端口监听。探测成功且监听者属于该实例时，ToolOrbit才提供打开网页的操作。
- 插件可读取 `TOOLORBIT_PLUGIN_DATA_DIR` 环境变量获取持久数据目录。该目录按插件 ID 保留。

GPT-SoVITS、IndexTTS、Qwen3-TTS 和 VisualAtlas 均提供「打开」与「浏览器打开」。Qwen3-TTS 离线启动时在弹窗中选择模型，检测到选定模型缺失时会询问是否下载。IndexTTS 按声明的单个模型直接启动。

新版入口使用根目录的 `<功能方向>-<项目名>.bat`、`script/menu.ps1`，以及 `script/` 下的 `start` 或 `start-webui`、`check-env`、`install-env` BAT/PS1 文件对。ToolOrbit通过内置配置或 Manifest 绑定这些入口。无 Manifest 的普通项目仍可使用旧版按前缀识别的脚本布局。检查和安装入口应能在无人值守环境运行。

ToolOrbit 插件必须提供可在工作区内打开的本机 WebUI。入口页必须支持桌面端子 WebView 和网页端 iframe。网页端需兼容正式版的 1421 端口和开发版从 1422 起自动选用的端口。响应头配置及验收步骤见[内嵌打开验收](../../.agents/skills/toolorbit-project-layout/references/integration.md#内嵌打开验收)。

在 28700–28779 登记唯一的项目默认端口，28780–28799 是共用备用池。打开窗口时预检，真正启动时复检。托管入口按收到的 `{host}` 和 `{port}` 绑定，页面、API 来源校验及停止入口统一使用实际地址。已有 Manifest 可省略 `web.port`，旧区间声明按自动分配处理。带辅助端口的插件登记完整端口组。 [托管端口验收](../../.agents/skills/toolorbit-project-layout/references/integration.md#托管端口验收)

| 端口 | 插件 |
| --- | --- |
| 28700–28705 | ResumeStudio、Artcraft、RINGS、SoftwareManager、ARCHIVE STUDIO、Sehuatang，按顺序对应 |
| 28706–28709 | IndexTTS、Qwen3-TTS、红果、WNACG，按顺序对应 |
| 28710–28713 | GPT-SoVITS，28713 为主端口 |
| 28714 | ACGYXJ VIP |
| 28715 | DevEnvironmentRestore |
| 28716 | yeyunby-designforge |
| 28717 | archive-WebsiteCapture |
| 28718 | automation-WebRecorderDemo |
| 28754 | GalgameDev |
| 28765–28769 | Hanime1、VisualAtlas、FrameReview、百度网盘、SupJav，按顺序对应 |

端口迁移后请更新旧书签。浏览器按来源隔离本地状态，依赖此类数据的插件可沿用各自的备份和导入流程。
