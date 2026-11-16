# 插件源码

每个插件使用独立子目录和独立 Git 仓库。百工台从这里读取源码和运行插件。百度网盘工作台位于 `drive-BaiduPanFilesTransfers/`，使用自己的 `workbench` 分支和 Python 虚拟环境。

## 插件目录与日志

本机 Web 项目须在侧栏导航底部或顶部导航尾部提供「退出服务」按钮，用于停止本次运行所属的前后端服务进程。见[退出服务与验收](../.agents/skills/baigong-project-layout/references/stack-layouts.md#退出服务与验收)。

插件目录、根目录综合 BAT 的文件主名和百工台显示名采用 `功能方向-项目名`。例如 `image-VisualAtlas` 和 `audio-IndexTTS`。功能方向使用小写英文，项目名沿用正式写法，改名时保留内部 ID。

项目根目录保存源码、Manifest、依赖清单和综合 BAT，操作入口放在 script/。插件可选择 data/ 保存项目内的数据库、用户文件与备份，或通过 BAIGONG_PLUGIN_DATA_DIR 使用按插件 ID 分配的宿主数据目录。插件应记录选用的位置和备份方式。

- `.runtime/` 保存本地运行时、安装临时文件、锁以及独立操作日志。日志位于 `.runtime/logs/`，按次保存并实时显示。百工台托管运行的标准输出和错误输出由宿主写入 `logs/runs/<实例 ID>/`。
- `.dev/tasks/<任务名>/` 保存 AI 调试截图、页面快照、测试数据和排障记录。设置工具的输出路径，或从该任务目录运行工具。独立日志和调试归档由维护者手动清理。
- 本机打包的中间文件使用 `.runtime/build/`，成品归入 `.runtime/dist/`。随插件交付的便携程序和必要配套文件放在 `bin/`。
- 项目内采用的 `data/`、`.runtime/` 和 `.dev/` 均加入 Git 忽略规则。依赖和框架自带的构建目录按工具约定忽略。

VisualAtlas 采用项目内 data/，同时支持通过 VISUALATLAS_DATA_DIR 显式指定其他数据目录。

目录选择、迁移和验收步骤见[百工台项目目录规范 Skill](../.agents/skills/baigong-project-layout/SKILL.md)。Tauri、Python＋Vite、纯前端、模型插件及 Windows 打包的最小结构见[技术栈模板](../.agents/skills/baigong-project-layout/references/stack-layouts.md)，BAT 和 PowerShell 的模板与适配要求见[插件脚本规范](../.agents/skills/baigong-project-layout/references/plugin-scripts.md)。

## 扫描与配置

把项目放在百工台的 `plugins` 或工作区的 `Plugins` 下。在插件页点击「扫描插件」，选择项目后打开「脚本配置」。扫描读取项目根目录和 `script`、`scripts`、`bin`、`launcher` 下的入口。预览后保存，百工台将 `manifest.json` 写入项目根目录，更新时保留 `manifest.json.bak`。目录不可写时，可从预览下载 JSON。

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
  "web": {"port": 8000, "openPath": "/", "healthPath": "/health"}
}
```

每项操作可配置独立的参数数组、相对工作目录和运行时。同一脚本可对应多个用途。环境检查退出码 `0` 表示通过，`10` 表示待准备，其他退出码显示失败。扫描时自动检查，打开或切到「运行」时按需补装并复检。选择「综合脚本」可在右侧终端操作原始脚本菜单，支持回车、方向键与 Ctrl+C。

后台托管的 Web 服务可在界面关闭后继续运行。交互终端随百工台核心进程结束，切换插件、收起面板或刷新网页时可重新打开当前会话。百度网盘的启动和停止由内置适配器管理，其余脚本用途可在配置页设置。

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
  "web": {"port": 8000, "openPath": "/", "healthPath": "/health"},
  "permissions": ["启动本机 Web 服务"],
  "capabilities": ["打开工具网页"]
}
```

- `id` 使用小写字母、数字、点、连字符或下划线，并在百工台内唯一。入口与工作目录使用项目相对路径。启动类型支持 `exe`、`batch`、`powershell`、`python`、`node` 和 `dotnet`。
- 项目内的运行时可用相对路径指定。Python、Node.js 和 .NET 的 `runtime` 留空时从 PATH 查找对应的 EXE，启动预览会显示实际路径。可选图标使用 `app`、`web`、`drive` 或 `audio`。
- `web` 为可选字段。托管 WebUI 的参数须包含 `{port}`，`{host}` 会解析为 `127.0.0.1`。入口须持续运行，服务须在指定环回地址和端口监听。探测成功且监听者属于该实例时，百工台才提供打开网页的操作。
- 插件可读取 `BAIGONG_PLUGIN_DATA_DIR` 环境变量获取持久数据目录。该目录按插件 ID 保留。

GPT-SoVITS、IndexTTS、Qwen3-TTS 和 VisualAtlas 均提供「打开」与「浏览器打开」。Qwen3-TTS 在启动前选择模式和模型，检测到模型缺失时会询问是否下载。

新版入口使用根目录的 `<功能方向>-<项目名>.bat`、`script/menu.ps1`，以及 `script/` 下的 `start` 或 `start-webui`、`check-env`、`install-env` BAT/PS1 文件对。百工台通过内置配置或 Manifest 绑定这些入口。无 Manifest 的普通项目仍可使用旧版按前缀识别的脚本布局。检查和安装入口应能在无人值守环境运行。网页允许被本机管理页内嵌时，可为 `http://127.0.0.1:1421` 设置对应的 `frame-ancestors`。
