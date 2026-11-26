# Infra 软件环境目录规范

固定根目录：

```text
D:\Workspace\infra
```

该目录由用户提前创建。恢复脚本不得创建根目录；若根目录不存在，应直接停止并提示。

## 分类原则

`infra` 是长期维护的软件基础设施仓库，按软件类型分类，而不是按某个脚本的临时需求分类。

当前分类基于现有目录规划：

```text
android/
app/
browser/
build/
cache/
db/
devtools/
git/
ide/
java/
maven/
node/
other/
python/
runtime/
server/
shell/
vcs/
vm/
```

后续可以继续增加分类，但已有软件尽量保持在稳定分类中，避免频繁移动。

## 当前开发环境映射

```text
Git      -> git/
Java     -> java/
Maven    -> maven/
Python   -> python/
Node.js  -> node/
npm      -> node/npm-global/
pnpm     -> node/pnpm/
下载缓存 -> cache/downloads/
npm缓存  -> cache/npm/
pnpm缓存 -> cache/pnpm/
pip缓存  -> cache/pip/
Maven缓存-> cache/maven/
```

## 版本目录

支持多个版本并存，不建议覆盖同名目录。

示例：

```text
D:\Workspace\infra
├─ java
│  ├─ oracle-17.0.10
│  └─ temurin-21.0.x
│
├─ maven
│  ├─ apache-maven-3.9.7
│  └─ apache-maven-3.9.16
│
├─ python
│  ├─ 3.12.6
│  └─ 3.13.9
│
├─ node
│  ├─ 24.16.0
│  ├─ npm-global
│  └─ pnpm
│
└─ cache
   ├─ downloads
   ├─ npm
   ├─ pnpm
   ├─ pip
   └─ maven
```

## 恢复原则

恢复脚本应遵守：

1. 先读取 `infra-config.json`。
2. 验证 `D:\Workspace\infra` 已存在。
3. 只按需要创建分类下的子目录。
4. 软件从安装/解压开始就直接进入对应 `infra` 分类目录。
5. 不允许先安装到 `Program Files` / `AppData` 后再移动到 `infra`。
6. 多版本并存时，通过 `JAVA_HOME`、`MAVEN_HOME`、PATH 等选择当前激活版本。
7. PATH 只加入当前激活版本，不把所有版本同时塞入 PATH。
8. `manifest.json` 负责记录原机版本；精确恢复优先恢复同版本。
9. 下载缓存与软件安装目录分离。
10. 项目自己的依赖仍由 `pom.xml`、`requirements.txt`、`pyproject.toml`、`pnpm-lock.yaml` 等负责。

## 与 V4 备份清单的关系

例如备份中检测到：

```text
Oracle JDK 17.0.10
Maven 3.9.7
Python 3.13.9
Python 3.12.6
Node.js 24.16.0
npm 11.13.0
pnpm 11.22.0
```

新的目录原生恢复目标应为：

```text
D:\Workspace\infra\java\oracle-17.0.10
D:\Workspace\infra\maven\apache-maven-3.9.7
D:\Workspace\infra\python\3.13.9
D:\Workspace\infra\python\3.12.6
D:\Workspace\infra\node\24.16.0
D:\Workspace\infra\node\npm-global
D:\Workspace\infra\node\pnpm
```

这里恢复的是“指定版本的软件 + 对应环境配置”，而不是把旧机器的绝对安装路径原样复制回来。
