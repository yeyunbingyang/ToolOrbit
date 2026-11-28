# Dev Environment Restore

Windows 开发环境快速备份 / 一键恢复工具。

WebUI 在 `web/index.html` 内嵌开发环境恢复图标，不依赖额外静态文件，独立浏览器和 ToolOrbit 内嵌页都可直接显示。

项目现在分为两层：

```text
基础开发环境
Git / Java / Maven / 多版本 Python / Node / npm / pnpm

AI / 视频环境
Python 3.11 / FFmpeg / Ollama / NVIDIA 检测 / Git LFS / 模型磁盘规划
```

V4 的核心变化是：**不再把恢复环境写死成某一组固定版本，而是先备份原机版本清单，再允许按原机环境尽量精确还原。**

---

## 1. 推荐入口

### 完整备份：开发 + AI

```text
script/backup-full-env.bat
```

### 只备份基础开发环境

```text
script/backup-dev-env.bat
```

### 完整恢复：开发 + AI

```text
script/restore-full-env.bat
```

### 只恢复基础开发环境

```text
script/restore-dev-env.bat
```

### 只恢复 AI / 视频环境

```text
script/restore-ai-env.bat
```

---

## 2. V4：原机版本清单

运行：

```text
script/backup-dev-env.bat
```

会生成：

```text
dev-env-backup/
├─ manifest.json
├─ versions.txt
├─ path-snapshot.txt
├─ maven-notes.txt
├─ backup-dev-env.log
│
├─ java/
│  └─ environment.txt
│
├─ maven/
│  ├─ environment.txt
│  └─ notes.txt
│
├─ python/
│  ├─ python-installations.txt
│  ├─ installations.json
│  ├─ requirements-3.13.9.txt
│  ├─ requirements-3.12.6.txt
│  └─ ...
│
└─ node/
   ├─ npm-global-packages.txt
   └─ pnpm-global-packages.txt
```

同时保留旧版兼容文件：

```text
pip-requirements.txt
npm-global-packages.txt
pnpm-global-packages.txt
```

但 V4 恢复优先读取 `manifest.json` 和结构化子目录。

---

## 3. manifest.json 记录什么

V4 会记录：

- Git 版本
- Java 版本
- Java Vendor
- `JAVA_HOME`
- Maven 版本
- `MAVEN_HOME`
- `python` 命令当前指向的 Python
- Python Launcher 检测到的所有 Python 安装
- 每个 Python 的实际路径
- 每个 Python 对应的 requirements 文件
- Node.js 版本
- npm 版本
- pnpm 版本
- npm / pnpm 全局包清单位置
- Windows / CPU 架构基础信息

示意：

```json
{
  "schemaVersion": 4,
  "java": {
    "version": "17.0.10",
    "vendor": "Oracle Corporation"
  },
  "maven": {
    "version": "3.9.7"
  },
  "python": {
    "command": {
      "version": "3.13.9"
    },
    "launcherDefault": "3.12.6",
    "installations": [
      { "version": "3.13.9" },
      { "version": "3.12.6" }
    ]
  },
  "node": {
    "version": "24.16.0",
    "npmVersion": "11.13.0",
    "pnpmVersion": "11.22.0"
  }
}
```

这解决了旧版脚本的一个重要问题：

```text
python --version -> Python A
py --version     -> Python B
```

旧版如果只执行 `py -m pip freeze`，可能备份到错误的 Python 环境。

V4 会通过 `py -0p` 找到所有安装，并分别执行各自的：

```text
python.exe -m pip freeze
```

因此不同 Python 版本的包不会再混成一个清单。

---

## 4. V4 恢复菜单

双击：

```text
script/restore-dev-env.bat
```

如果检测到 `manifest.json`，会先显示原机环境，然后提供：

```text
[1] 按原机器环境尽量精确恢复（推荐）
[2] 安装当前预设的最新稳定开发环境
[3] 只恢复 Python（按备份版本）
[4] 只恢复 Java / Maven（按备份版本）
[5] 只恢复 Node / npm / pnpm（按备份版本）
[0] 退出
```

也可以直接运行 PS1 并指定模式：

```powershell
.\script/restore-dev-env.ps1 -Mode Original
.\script/restore-dev-env.ps1 -Mode Latest
.\script/restore-dev-env.ps1 -Mode Python
.\script/restore-dev-env.ps1 -Mode JavaMaven
.\script/restore-dev-env.ps1 -Mode Node
```

---

## 5. “精确恢复”是什么意思

V4 的策略是：

```text
读取 manifest.json
        ↓
优先查找原版本
        ↓
WinGet 仍有原版本
        → 安装原版本
        ↓
原补丁版本已不可用
        → 给出明确警告
        → 再退到该软件包当前可用版本
```

不会再悄悄把：

```text
JDK 17  -> JDK 21
Python 3.13 / 3.12 -> 只装 Python 3.14
```

当成“原机还原”。

对于 Java，脚本会根据备份中的 Vendor 和 Major Version 选择对应系列；目前对 Oracle / Microsoft / Eclipse Adoptium Temurin 有直接映射，其他 Vendor 会明确提示并回退到同 Major 的 Temurin。

对于 Maven，V4 直接按备份版本从 Apache 下载；旧版本会自动尝试 Apache Archive，并执行 SHA-512 校验。

---

## 6. 最新稳定模式

选择：

```text
[2] 安装当前预设的最新稳定开发环境
```

当前预设层包括：

- Git：WinGet 当前版本
- Java：Temurin JDK 21 当前版本
- Maven：脚本中的稳定版本变量
- Python：Python 3.14 当前补丁版本
- Node.js：Node.js LTS
- pnpm：npm 安装当前版本

这个模式用于“我要一台新的现代开发机”，而不是“我要复刻旧机器”。

为了避免跨大版本污染，最新稳定模式**不会自动把旧 Python requirements 强行装进新的 Python 大版本**。

---

## 7. Java / Maven

V4 会记录：

```text
Java version
Java vendor
JAVA_HOME
Maven version
MAVEN_HOME
```

恢复时会重新发现实际 JDK 路径并配置新的 `JAVA_HOME`，不会把旧机器类似：

```text
E:\software\back\jdk\jdk17
```

这样的绝对路径直接硬写到新机器。

Maven 默认安装到：

```text
%LOCALAPPDATA%\Programs\Apache\apache-maven-<version>
```

`.m2/settings.xml` 默认仍然**不自动备份**，因为这里可能包含私服账号、密码和 Token。

---

## 8. Python 多版本原则

系统允许同时存在：

```text
Python 3.13
Python 3.12
Python 3.11
...
```

V4 使用 Python Launcher 管理版本，并分别备份：

```text
python/requirements-<完整版本>.txt
```

恢复时按版本逐个执行：

```powershell
py -3.13 -m pip install -r ...
py -3.12 -m pip install -r ...
```

项目本身仍建议使用独立虚拟环境：

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -U pip
```

不要把所有项目的 PyTorch、CUDA 扩展和业务依赖长期混装进全局 Python。

---

## 9. Node / npm / pnpm

V4 记录：

```text
Node.js 精确版本
npm 精确版本
pnpm 精确版本
npm 全局包
pnpm 全局包
```

原机恢复模式会先恢复 Node，再恢复 npm / pnpm 版本，最后恢复全局工具。

项目依赖仍由各项目自己的锁文件恢复：

```text
package-lock.json
pnpm-lock.yaml
```

---

## 10. 编码与 Git 行尾策略

BAT 继续保持：

```text
ASCII
只负责启动 PS1
```

PS1：

```text
UTF-8 BOM
中文界面与业务逻辑
```

当前 `.gitattributes` 对 Windows 脚本采用：

```gitattributes
*.bat -text
*.cmd -text
*.ps1 -text
```

原因是这些脚本会通过 GitHub API 直接写入，并且是 Windows 专用文件。按字节保存可以避免 Git 文本归一化把一个刚 checkout 的脚本立即判成“本地已修改”。

---

## 11. AI / 视频开发环境

`script/restore-ai-env.ps1` 独立负责：

- Python 3.11 AI 兼容运行时
- FFmpeg / ffprobe / ffplay
- Ollama
- Git LFS 检测与初始化
- NVIDIA GPU / VRAM / `nvidia-smi` 检测
- RAM 与磁盘空间检测
- 模型缓存路径提示
- AirLLM 相关项目入口检测

AI 恢复脚本不会自动安装完整 CUDA Toolkit，也不会自动下载几十 GB / 几百 GB 的模型权重。

原则：

```text
驱动 / nvidia-smi 检查
        ↓
每个 AI 项目自己的 .venv
        ↓
按项目要求安装对应 PyTorch / CUDA Python runtime
```

---

## 12. AI 环境备份

运行：

```text
script/backup-ai-env.bat
```

生成：

```text
dev-env-backup/
├─ ai-environment.txt
├─ pip-requirements-py311.txt
├─ ollama-models.txt
├─ ai-disk-snapshot.txt
└─ backup-ai-env.log
```

`ollama-models.txt` 只记录模型名称，不复制模型权重。

---

## 13. 文件结构

```text
Dev-Environment-Restore/
├─ .gitattributes
├─ .gitignore
│
├─ script/backup-full-env.bat
├─ script/backup-dev-env.bat
├─ script/backup-dev-env.ps1
├─ script/backup-ai-env.bat
├─ script/backup-ai-env.ps1
│
├─ script/restore-full-env.bat
├─ script/restore-dev-env.bat
├─ script/restore-dev-env.ps1
├─ script/restore-ai-env.bat
├─ script/restore-ai-env.ps1
│
└─ README.md
```

本地生成的：

```text
dev-env-backup/
*.log
```

应保持在 Git 之外。

---

## 14. 项目级依赖原则

这个工具负责：

```text
开发机运行时
+
全局 CLI
+
AI / 视频基础运行时
+
硬件环境记录
```

真正项目仍优先从自己的锁文件恢复：

```text
Java / Maven -> pom.xml
Python       -> requirements.txt / pyproject.toml / uv.lock
npm          -> package-lock.json
pnpm         -> pnpm-lock.yaml
```

“系统环境尽量复刻 + 项目依赖由项目锁文件复现”是 V4 的目标。

Windows 综合入口为 [`system-DevEnvironmentRestore.bat`](./system-DevEnvironmentRestore.bat)。独立操作位于 `script/`。

## ToolOrbit WebUI

运行 `script/start-webui.bat` 或在插件卡片点击「打开」。工作台展示综合菜单按键和确认流程，备份与系统恢复由现有交互终端执行。WebUI 使用 Python 3.8+ 标准库，首选监听 28715，实际端口以启动日志为准。「退出服务」或 `script/stop-webui.bat` 可关闭本次服务。
