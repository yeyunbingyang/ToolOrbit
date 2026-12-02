# Repository Guidelines

## 项目结构

目录采用 `modules/apps/`、`modules/tools/`、`modules/browser-extensions/`，宿主使用 `app/`。执行目录迁移时按[目标目录规范](docs/项目结构整理.md#目标目录规范)验收。宿主继续兼容旧路径。

- `app/frontend/src/` 存放 React、TypeScript 与样式，桌面端和 WebUI 共用界面。入口为 `app/frontend/src/main.tsx`，背景效果在同目录的 `effects/`，静态资源在 `app/frontend/public/`。
- `app/backend/core/src/` 存放共用 Rust 核心。资源登记见 `catalog.rs`，进程管理见 `runner.rs`，本机网页服务见 `web.rs`。Tauri 和 CLI 入口在 `app/backend/src/`，独立 WebUI 开发后端入口在 `app/backend/core/src/bin/`。单元测试与模块同文件。
- `modules/apps/` 保存应用源码和 Manifest 接入说明。根目录的 `ToolOrbit.bat` 打开综合菜单，启动、检查、安装和打包脚本统一放在 `script/`。需求和验收范围见[现行需求与路线图](docs/现行需求与路线图.md)。
- 规划或整理插件目录、日志、调试产物及 EXE 输出时，使用[ToolOrbit项目目录规范 Skill](.agents/skills/toolorbit-project-layout/SKILL.md)。
- 新建自研插件和正在实施目录迁移的自研插件在插件根目录下使用 `app/` 存放应用源码、静态资源源码、依赖清单、锁文件、构建配置和测试。存量插件在单独的迁移任务中采用该布局，ToolOrbit 宿主使用 `app/frontend/` 与 `app/backend/`。交付时按[应用目录交付验收](.agents/skills/toolorbit-project-layout/references/integration.md#应用目录交付验收)检查。
- `archive/` 保存从外部工具整理来的技能存档，按来源域分组，只做版本留档与溯源，不参与技能加载和构建。`.agents/skills/` 只放作用于本项目的技能。启用存档技能时复制到 `.agents/skills/` 或 `~/.workbuddy/skills/`，规则见[skills 存档](archive/README.md)。

## 插件 Git 管理

- 固定插件统一放在 `modules/apps/public/<项目名>/`，直接使用主仓库 Git。根目录 `.gitignore` 仅放行该固定插件目录。
- 私有插件放在 `modules/apps/private/<项目名>/`，由独立私有 Git 仓库管理。主仓库忽略 `modules/apps/private/`。旧位置 `plugins/<项目名>/` 仍可扫描。
- 私有插件汇总仓库以 `modules/apps/private/` 为仓库根，远端为 `git@github.com:yeyunbingyang/toolorbit-plugins-private.git`（SSH）。在仓库根用 `git -C modules/apps/private pull` / `git -C modules/apps/private push`，不要在主仓库内提交私有插件。
- 私有仓库只提交源码与配置。`data/`、`.runtime/`、`.dev/`、虚拟环境、`node_modules`、构建产物、`*.sqlite3`、日志和凭据按 `modules/apps/private/.gitignore` 排除，新增插件时沿用同一套规则。
- 纳入私有仓库的插件若已有独立 `.git`，先备份该目录再移除，避免 Git 把整个插件记录为无历史的 gitlink。

## 插件必备文档

插件必备文档包括 `AGENTS.md`、`DESIGN.md`、`COMPONENTS.md`、`PRODUCT.md` 和 `PRD.md`。新建、接入或迁移目录时补齐五份文档，已接入的存量插件在下一次涉及产品定位、需求或目录迁移时补齐。按[插件必备文档](modules/apps/README.md#插件必备文档)核对职责、存放位置和引用，DesignForge 的文档路径例外也见该节。

ToolOrbit 宿主的长期产品上下文见根目录 [PRODUCT.md](PRODUCT.md)，具体需求和验收以[现行需求与路线图](docs/现行需求与路线图.md)为准。

## 插件命名

- 采集插件按主要内容选择小写英文前缀，见[采集方向前缀](modules/apps/README.md#采集方向前缀)。

- 插件目录、根目录综合 BAT 的文件主名和ToolOrbit显示名统一采用 `功能方向-项目名`。功能方向用小写英文，如图片 `image`、音频 `audio`、网盘 `drive`。项目名沿用正式大小写和内部连字符，省略 `-Lab-verify` 等实验后缀。
- 例如 `image-VisualAtlas` 的综合入口是 `image-VisualAtlas.bat`。插件改名时沿用已有内部 ID，以保留排序和运行记录。

## 插件进程生命周期

插件独立启动的本机服务必须与终端同生命周期：用作业对象（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`）托管服务进程，关闭终端即结束整棵进程树；启动前按端口和命令行特征清理本插件的残留实例；提供 `script/stop-webui` 与综合菜单停止入口。不要只依赖 `taskkill /T`、`finally` 或按进程名通杀。WebUI 插件默认端口集中登记在 28700–28779，备用池为 28780–28799。窗口打开预检，启动前复检。自动模式避让系统动态范围、排除区间和活动端口，显式端口按指定值绑定。规范与验收见[插件脚本规范](.agents/skills/toolorbit-project-layout/references/plugin-scripts.md#进程生命周期)。

## 构建与开发

在仓库根目录使用 PowerShell。前端与 Tauri 命令从 `app/frontend/` 运行。开发环境需要 Node.js、Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2。

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁文件安装前端依赖 |
| `npm run tauri dev` | 启动 Vite 和桌面开发窗口 |
| `npm run build` | 执行 TypeScript 类型检查并构建前端 |
| `npm run tauri build -- --no-bundle` | 生成发布版 EXE。去掉 `--no-bundle` 可生成安装包 |
| `.\ToolOrbit.bat` | 打开综合菜单 |
| `.\script\start.bat` / `.\script\start.bat -Web` | 从当前源码启动桌面端或 WebUI，网页服务监听 `127.0.0.1:1421` |

## 代码风格

TSX 缩进 2 空格，React 组件用 `PascalCase`，函数和变量用 `camelCase`。Rust 缩进 4 空格，模块和函数用 `snake_case`，按 `rustfmt` 格式编写。变量和函数使用英文标识，新增注释、界面文案和文档使用中文。跨端业务逻辑复用 Rust 核心，尽量沿用现有模块和依赖。

## 前端优化

- 界面审查、问题梳理和方案设计默认使用 `impeccable`。涉及新布局、交互方向或需要比较多种解法时，由 `impeccable` 提供多个有实际差异的方案，默认给出三个，并为每个方案附上效果图。仅请求方案时，以方案和效果图交付。
- 方案确定后，用 `impeccable` 实现并验收，检查实际页面的布局、交互和目标窗口尺寸，提供实测截图。明确的小范围修复可直接使用 `impeccable`。
- 用户明确指定技能或工作范围时，按当次指示执行。
- 默认以桌面端为验收范围，兼顾常规和较窄的桌面窗口。移动端适配按用户明确需求安排。
- 技能本体随仓库维护在 `.agents/skills/impeccable/`，版本与来源见该目录 `SOURCE.txt`。私有插件各自持有一份相同副本，由 `script/sync-impeccable-skill.ps1` 从本项目分发；`-Check` 只报告差异不改文件。升级时先替换本项目副本，再运行脚本分发，不要单独修改插件内的副本。

## 需求、实现与原型同步

每次修改前后都核对需求、实现和原型。遇到用户确认的需求变更，同次更新[现行需求与路线图](docs/现行需求与路线图.md)中的行为、状态和验收条件。已计划、已交付与已验证分别记录。

- 实现逻辑、接口、数据或兼容行为变化时，同次更新[功能实现说明](docs/功能实现说明.md)。
- 界面、导航或操作流程变化时，同次更新[现行交互原型](docs/现行交互原型.md)的相关走查步骤，并用当前源码构建后核对实际界面。
- 提交前检查三处是否与代码一致。无相关变化时确认一致即可。历史 PRD 和原型作为归档保留。

## 测试

运行 `cargo test --manifest-path app/backend/Cargo.toml --workspace --lib --bins`。Rust 测试放在 `#[cfg(test)]` 模块，测试名描述可观察行为，例如 `windows_arguments_preserve_quotes_and_final_backslashes`。改动共用界面或命令时，在 Windows 上走一遍相关桌面和 WebUI 流程。用临时数据目录验证写入及恢复操作。

## 提交与拉取请求

沿用已有提交的简短写法，例如 `feat: 支持按文件名筛选软件`。每次提交聚焦一项改动。PR 描述行为变化、验证命令和结果，有关联问题时附链接。界面改动附截图，涉及 Manifest 或本地数据格式时写明兼容影响。提交前检查差异，排除构建产物、插件虚拟环境、凭据和本地数据库。
