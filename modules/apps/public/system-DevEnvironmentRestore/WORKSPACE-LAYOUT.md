# Windows Workspace 目录职责与优化规范

> 适用根目录：`D:\Workspace`
>
> 本文依据当前导出的 `tree D:\Workspace /A` 目录结构整理，用于约束后续环境恢复、软件资源归档、源码项目、AI 工作区与知识库的边界。

---

## 1. 结论

当前目录规划 **整体合理，不建议推翻重建**。

现有顶层已经自然形成了几类不同职责：

```text
D:\Workspace
├─ ai
├─ code
│  └─ projects
├─ infra
├─ Infra-Resources
│  ├─ 01-dev
│  ├─ 02-test
│  ├─ 03-ops
│  ├─ 04-ai
│  ├─ 05-tools
│  ├─ 06-backup
│  └─ weekly-updates
└─ knowledge
```

真正需要优化的是 **职责边界**，而不是目录数量。

建议固定为：

```text
code            = 源码
infra           = 当前机器真正安装并运行的软件环境
Infra-Resources = 软件资源、安装包、配置、模板、参考资料
ai              = AI 运行数据 / 实验工作区
knowledge       = 长期知识库
```

核心原则：

> 一个目录只承担一种生命周期职责。

---

# 2. 顶层目录职责

## 2.1 `code/` —— 源码项目区

当前：

```text
code/
└─ projects/
```

### 职责

用于存放需要进行版本管理、开发、构建和维护的正式源码项目。

包括：

- Git 仓库
- 自己开发的应用
- fork 后需要修改的开源项目
- 实验性源码项目
- CLI / Web / Desktop / Mobile 工程

### 应该放

```text
code/projects/my-app
code/projects/my-tools
code/projects/open-source-forks
```

### 不应该放

- JDK / Python / Node 安装目录
- 软件安装包
- 下载缓存
- 文档知识库
- 模型权重
- 临时构建产物归档

### 原则

> 只要它的核心身份是“源码工程”，优先进入 `code`。

---

## 2.2 `infra/` —— 当前机器运行环境区

当前该目录已经存在，适合作为未来统一的软件运行环境根目录。

固定路径：

```text
D:\Workspace\infra
```

### 职责

存放 **真正正在被当前 Windows 使用的软件运行时和工具本体**。

例如：

```text
infra/
├─ 01-dev
│  ├─ front
│  │  └─ nodejs
│  ├─ java
│  │  ├─ jdk
│  │  └─ maven
│  └─ python
├─ 02-test
├─ 03-ops
├─ 04-ai
├─ 05-tools
└─ 06-backup
```

推荐与 `Infra-Resources` 使用相同的大分类，使两边能够一一对应。

### 例子

```text
D:\Workspace\infra\01-dev\java\jdk\oracle-17.0.10
D:\Workspace\infra\01-dev\java\maven\apache-maven-3.9.7
D:\Workspace\infra\01-dev\python\3.13.9
D:\Workspace\infra\01-dev\python\3.12.6
D:\Workspace\infra\01-dev\front\nodejs\24.16.0
```

### 核心规则

- 软件本体直接安装或解压到 `infra`。
- 不建议先安装到 `Program Files` / `AppData` 再移动。
- 支持多个版本并存。
- PATH 只激活当前使用版本。
- `JAVA_HOME` / `MAVEN_HOME` 等只指向当前激活版本。
- 旧版本可以保留，但不同时塞入 PATH。

### 原则

> `infra` 是“机器现在靠什么运行”。

---

## 2.3 `Infra-Resources/` —— 基础设施资源库

这是当前 Workspace 中结构最完整的一部分。

现有主分类：

```text
Infra-Resources/
├─ 01-dev
├─ 02-test
├─ 03-ops
├─ 04-ai
├─ 05-tools
├─ 06-backup
└─ weekly-updates
```

### 职责

用于保存与软件环境有关、但 **不是当前运行时本体** 的资源。

例如：

- 安装包
- 离线压缩包
- 配置模板
- 脚本
- 使用说明
- Docker Compose 示例
- Maven settings 模板
- JDK 下载资源
- 软件资产
- 参考项目
- 部署笔记
- 软件清单
- 环境恢复资料

### 与 `infra` 的关系

推荐形成镜像关系：

```text
Infra-Resources\01-dev\java\jdk
        ↓
保存安装包 / 下载说明 / 配置 / 文档

infra\01-dev\java\jdk
        ↓
保存真正运行中的 JDK
```

### 原则

> `Infra-Resources` 是“如何获得、配置、理解和重建环境”。

---

## 2.4 `knowledge/` —— 长期知识库

当前顶层已经存在 `knowledge`。

### 职责

用于沉淀长期可复用知识，而不是保存软件本体。

适合：

- 技术笔记
- 原理总结
- 学习笔记
- SOP
- 设计文档
- 调研
- Wiki
- 最佳实践
- 故障排查经验

### 与 `Infra-Resources` 区别

例如 Maven：

```text
Infra-Resources
→ Maven 3.9.7 ZIP / settings 模板 / 安装脚本

knowledge
→ Maven 生命周期、插件机制、依赖解析原理等知识
```

### 原则

> 能脱离某个具体安装包长期复用的内容，优先进入 `knowledge`。

---

## 2.5 `ai/` —— AI 工作数据区

当前树中仅能确认顶层存在 `ai`，尚未展示其内部结构。

建议把它定义为 AI 的 **运行数据和实验工作区**，而不是 AI 知识或 AI 软件安装区。

可以承担：

- 模型权重
- Hugging Face Cache
- Ollama Models
- 数据集
- 向量数据库数据
- 生成素材
- 临时推理输出
- checkpoints
- AI 实验输出

例如：

```text
ai/
├─ models
├─ datasets
├─ cache
├─ outputs
├─ checkpoints
└─ workspace
```

对应关系：

```text
infra\04-ai
→ AI 软件运行时

Infra-Resources\04-ai
→ AI 软件、配置、脚本、项目资源

knowledge\...
→ AI 知识

ai\...
→ 模型、数据、运行结果
```

### 原则

> AI 软件、AI 知识、AI 数据不要全部混进同一个目录。

---

# 3. `Infra-Resources` 当前分类评价

## 3.1 `01-dev` —— 合理

当前包含：

```text
01-dev
├─ automation
├─ front
│  └─ nodejs
├─ java
│  ├─ cloud
│  ├─ jdk
│  │  ├─ linux
│  │  └─ windows
│  ├─ maven
│  └─ settings
└─ python
```

结构总体清晰。

建议继续保持：

```text
领域 → 技术栈 → 软件/资源
```

例如：

```text
01-dev/front/nodejs
01-dev/java/jdk
01-dev/java/maven
01-dev/python
```

---

## 3.2 `02-test` —— 合理

当前：

```text
02-test
├─ api
│  ├─ apifox
│  └─ postman
├─ mock
└─ performance
   └─ jmeter
```

职责清晰，不需要大改。

未来可以扩展：

```text
02-test
├─ api
├─ automation
├─ e2e
├─ mock
├─ performance
├─ security
└─ mobile
```

按实际使用增长即可，不需要提前创建空目录。

---

## 3.3 `03-ops` —— 结构成熟

当前已经覆盖：

```text
automation
cicd
container
databases
logging
monitoring
network
os
security
web
```

这是当前最接近成熟基础设施分类的一层。

建议继续坚持：

```text
03-ops/container/docker
03-ops/container/kubernetes
03-ops/databases/mysql
03-ops/monitoring/prometheus
03-ops/web/nginx
```

不要把这些运行环境重新塞回 `05-tools`。

---

## 3.4 `04-ai` —— 方向合理，但需要控制源码侵入

当前包含：

```text
04-ai
├─ agents
├─ LLM Wiki
├─ models
├─ prompts
├─ rag
└─ workflows
```

一级分类合理。

但当前 `LLM Wiki` 下面直接存在完整源码工程，其内部进一步出现：

```text
.github
assets
extension
mcp-server
plans
src
src-tauri
...
```

这会造成一个问题：

> “基础设施资源树”开始被“源码工程内部树”淹没。

### 推荐优化

如果 `LLM Wiki` 是你需要修改开发的项目：

```text
code/projects/llm-wiki
```

而 `Infra-Resources/04-ai/LLM Wiki` 只保留：

```text
README.md
来源链接
部署说明
配置
资源说明
项目索引
```

如果它只是冻结的参考源码，可以继续留在资源库，但建议明确：

```text
04-ai/reference-projects/llm-wiki
```

以区分正式开发项目。

---

## 3.5 `05-tools` —— 基本合理

当前：

```text
05-tools
├─ automation
├─ backup
├─ cms
│  └─ wordpress
├─ git
├─ ide
│  ├─ idea
│  └─ vscode
├─ mindmap
└─ notes
```

建议定义为：

> 横跨多个技术领域、无法自然归入 dev/test/ops/ai 的通用生产力工具。

例如 IDE、笔记、脑图、通用备份工具属于这里是合理的。

### 注意重复分类

当前 `01-dev/automation` 与 `05-tools/automation` 都存在 automation 概念。

建议规定：

```text
01-dev/automation
→ 开发流程自动化、PowerShell、任务执行、RPA

03-ops/automation
→ 运维自动化、Ansible、服务器脚本

05-tools/automation
→ 独立通用自动化产品 / GUI 工具
```

只要边界明确，重复名称本身不是问题。

---

## 3.6 `06-backup` —— 合理，但不要成为真正的唯一备份

当前：

```text
06-backup
├─ knowledge
├─ my
└─ projects
```

适合作为：

- 备份规则
- 备份脚本
- 清单
- 快照
- 小型配置备份

如果这里存放真正的重要数据备份，应确保另外还有独立磁盘 / NAS / 云端副本。

目录名叫 `backup` 不等于真正形成备份策略。

---

# 4. 当前最值得优化的 6 个问题

## 4.1 明确 `infra` 与 `Infra-Resources`

这是当前最高优先级。

定义：

```text
infra
= 运行中的软件

Infra-Resources
= 软件相关资源
```

以后任何文件先问：

> “Windows 现在是否直接从这个目录运行它？”

是：

```text
infra
```

不是，只是安装包、配置、资料：

```text
Infra-Resources
```

---

## 4.2 源码统一进入 `code`

不要让大型 Git 项目长期散落在：

```text
Infra-Resources
knowledge
infra
```

推荐：

```text
code/projects
```

保持源码生命周期统一。

---

## 4.3 `Infra-Resources` 不要无限递归到项目内部

资源库的目录树最好能在 3～5 层内理解其结构。

例如：

```text
04-ai/agents/hermes-agent/依赖
```

是正常的资源分类。

但进入：

```text
src/components/settings/sections/...
```

已经变成源码结构，不再是资源分类。

---

## 4.4 不要提前创建大量空分类

目前已有分类已经足够。

建议：

> 需要时再增加目录，而不是为了“完整分类体系”提前制造几十个空目录。

否则维护成本会越来越大。

---

## 4.5 使用稳定的命名规则

建议统一：

### 大分类

```text
01-dev
02-test
03-ops
04-ai
05-tools
06-backup
```

保留数字前缀非常合理，可以稳定资源管理器排序。

### 技术目录

推荐全小写：

```text
nodejs
python
java
maven
docker
kubernetes
```

### 软件版本

推荐：

```text
软件名-版本
```

例如：

```text
oracle-17.0.10
apache-maven-3.9.7
node-24.16.0
```

如果目录上下文已经说明软件名，也可以只使用版本：

```text
python/3.13.9
python/3.12.6
```

---

## 4.6 `weekly-updates` 建议重新确认职责

当前 `weekly-updates` 位于 `Infra-Resources` 根目录，与 `01-dev ~ 06-backup` 同级。

如果它是：

- 基础设施软件更新记录 → 可以保留。
- 个人周报 / 学习更新 → 更适合 `knowledge`。
- 项目更新 → 更适合具体项目或 `code`。

建议根据实际内容决定，不必为了整理而立即移动。

---

# 5. 推荐目标结构

无需一次性重构，长期逐步演进到：

```text
D:\Workspace
│
├─ code
│  └─ projects
│     ├─ own
│     ├─ forks
│     └─ experiments
│
├─ infra
│  ├─ 01-dev
│  ├─ 02-test
│  ├─ 03-ops
│  ├─ 04-ai
│  └─ 05-tools
│
├─ Infra-Resources
│  ├─ 01-dev
│  ├─ 02-test
│  ├─ 03-ops
│  ├─ 04-ai
│  ├─ 05-tools
│  └─ 06-backup
│
├─ ai
│  ├─ models
│  ├─ datasets
│  ├─ cache
│  ├─ checkpoints
│  └─ outputs
│
└─ knowledge
   ├─ development
   ├─ testing
   ├─ operations
   ├─ ai
   └─ tools
```

注意：这是职责模型，不要求马上创建所有子目录。

---

# 6. 同一个技术应该如何分布

以 Java 为例：

```text
code/projects/xxx
→ Java 项目源码

infra/01-dev/java/jdk/oracle-17.0.10
→ 当前运行 JDK

infra/01-dev/java/maven/apache-maven-3.9.7
→ 当前运行 Maven

Infra-Resources/01-dev/java/jdk
→ JDK 安装包 / 下载地址 / 离线资源

Infra-Resources/01-dev/java/settings
→ Maven settings 模板等配置资源

knowledge/.../java
→ JVM / GC / 并发 / Maven 原理知识
```

Python：

```text
code/projects/python-project
→ 项目源码

infra/01-dev/python/3.13.9
→ Python Runtime

Infra-Resources/01-dev/python
→ 安装包 / 脚本 / 模板

knowledge/.../python
→ Python 知识
```

AI：

```text
code/projects/ai-project
→ AI 项目源码

infra/04-ai
→ Ollama / FFmpeg / AI Runtime

Infra-Resources/04-ai
→ Agents / MCP / Prompt / RAG / Workflow 资源

ai/models
→ 模型权重

ai/datasets
→ 数据集

knowledge/.../ai
→ AI 学习与研究知识
```

---

# 7. Dev-Environment-Restore 应遵循的规则

环境恢复项目以后必须遵循 Workspace 规范，而不是自己创造新目录体系。

恢复流程：

```text
读取 manifest.json
        ↓
确定需要恢复的软件和版本
        ↓
读取 Workspace / infra 路径规范
        ↓
安装到对应 infra 分类
        ↓
设置环境变量
        ↓
验证实际运行路径
```

例如：

```text
Oracle JDK 17.0.10
→ D:\Workspace\infra\01-dev\java\jdk\oracle-17.0.10

Maven 3.9.7
→ D:\Workspace\infra\01-dev\java\maven\apache-maven-3.9.7

Python 3.13.9
→ D:\Workspace\infra\01-dev\python\3.13.9

Node 24.16.0
→ D:\Workspace\infra\01-dev\front\nodejs\24.16.0
```

恢复完成后必须检查：

```text
where java
where mvn
where python
where node
```

确保 Windows 真正运行的是 `D:\Workspace\infra` 中的版本。

---

# 8. 文件判断规则

以后不知道一个东西放哪里，可以使用以下判断：

```text
它是源码吗？
├─ 是 → code
└─ 否
   │
   ├─ Windows 会直接运行它吗？
   │  ├─ 是 → infra
   │  └─ 否
   │
   ├─ 它是安装包、配置、脚本、模板、软件资源吗？
   │  ├─ 是 → Infra-Resources
   │  └─ 否
   │
   ├─ 它是长期知识吗？
   │  ├─ 是 → knowledge
   │  └─ 否
   │
   └─ 它是 AI 模型、数据集、缓存或生成结果吗？
      └─ 是 → ai
```

---

# 9. 最终职责表

| 目录 | 核心职责 | 生命周期 |
|---|---|---|
| `code` | 源码项目 | 高频修改、Git 管理 |
| `infra` | 当前运行软件环境 | 安装、切换版本、升级 |
| `Infra-Resources` | 软件相关资源库 | 长期积累、低频修改 |
| `ai` | AI 模型 / 数据 / 输出 | 大容量、高变化 |
| `knowledge` | 知识与文档 | 长期沉淀 |

最重要的边界：

```text
源码 ≠ 软件运行时 ≠ 软件资源 ≠ 知识 ≠ 数据
```

只要保持这五类生命周期分离，`D:\Workspace` 即使以后扩展到数 TB，目录仍然能保持可理解和可维护。
