# Repository Guidelines

## 项目结构

- `src/` 存放 React、TypeScript 与样式，桌面端和 WebUI 共用界面。入口为 `src/main.tsx`，背景效果在 `src/effects/`，静态资源在 `public/`。
- `src-tauri/src/` 存放 Rust 核心。资源登记见 `catalog.rs`，进程管理见 `runner.rs`，本机网页服务见 `web.rs`，CLI 入口在 `src-tauri/src/bin/`。单元测试与模块同文件。
- `plugins/` 保存插件源码和 Manifest 接入说明，`scripts/Start.ps1` 负责 Windows 启动。需求和验收范围见[现行需求与路线图](docs/现行需求与路线图.md)。
- 规划或整理插件目录、日志、调试产物及 EXE 输出时，使用[百工台项目目录规范 Skill](.agents/skills/baigong-project-layout/SKILL.md)。

## 插件命名

- 插件目录、根目录综合 BAT 的文件主名和百工台显示名统一采用 `功能方向-项目名`。功能方向用小写英文，如图片 `image`、音频 `audio`、网盘 `drive`。项目名沿用正式大小写和内部连字符，省略 `-Lab-verify` 等实验后缀。
- 例如 `image-VisualAtlas` 的综合入口是 `image-VisualAtlas.bat`。插件改名时沿用已有内部 ID，以保留排序和运行记录。

## 构建与开发

在仓库根目录使用 PowerShell。开发环境需要 Node.js、Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2。

| 命令 | 用途 |
| --- | --- |
| `npm ci` | 按锁文件安装前端依赖 |
| `npm run tauri dev` | 启动 Vite 和桌面开发窗口 |
| `npm run build` | 执行 TypeScript 类型检查并构建前端 |
| `npm run tauri build -- --no-bundle` | 生成发布版 EXE。去掉 `--no-bundle` 可生成安装包 |
| `.\start.bat` / `.\start-web.bat` | 打开发布版桌面端或 WebUI，网页服务监听 `127.0.0.1:1421` |

## 代码风格

TSX 缩进 2 空格，React 组件用 `PascalCase`，函数和变量用 `camelCase`。Rust 缩进 4 空格，模块和函数用 `snake_case`，按 `rustfmt` 格式编写。变量和函数使用英文标识，新增注释、界面文案和文档使用中文。跨端业务逻辑复用 Rust 核心，尽量沿用现有模块和依赖。

## 需求、实现与原型同步

每次修改前后都核对需求、实现和原型。遇到用户确认的需求变更，同次更新[现行需求与路线图](docs/现行需求与路线图.md)中的行为、状态和验收条件。已计划、已交付与已验证分别记录。

- 实现逻辑、接口、数据或兼容行为变化时，同次更新[功能实现说明](docs/功能实现说明.md)。
- 界面、导航或操作流程变化时，同次更新[现行交互原型](docs/现行交互原型.md)的相关走查步骤，并用当前源码构建后核对实际界面。
- 提交前检查三处是否与代码一致。无相关变化时确认一致即可。历史 PRD 和原型作为归档保留。

## 测试

运行 `cargo test --manifest-path src-tauri/Cargo.toml --bins`。Rust 测试放在 `#[cfg(test)]` 模块，测试名描述可观察行为，例如 `windows_arguments_preserve_quotes_and_final_backslashes`。改动共用界面或命令时，在 Windows 上走一遍相关桌面和 WebUI 流程。用临时数据目录验证写入及恢复操作。

## 提交与拉取请求

沿用已有提交的简短写法，例如 `feat: 支持按文件名筛选软件`。每次提交聚焦一项改动。PR 描述行为变化、验证命令和结果，有关联问题时附链接。界面改动附截图，涉及 Manifest 或本地数据格式时写明兼容影响。提交前检查差异，排除构建产物、插件虚拟环境、凭据和本地数据库。
