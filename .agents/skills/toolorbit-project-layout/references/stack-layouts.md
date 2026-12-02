# 技术栈最小目录模板

以下模板适用于新建自研 ToolOrbit 插件。先按技术栈选择应用结构，有 EXE 发布需求时叠加 Windows 打包规则。现有插件在单独迁移时采用这些模板。ToolOrbit 宿主使用 `app/frontend/` 和 `app/backend/`。独立 myTools 项目沿用各自的源码布局。

```text
插件根目录/
├── app/                       # 应用源码、静态资源源码、依赖清单、锁文件、构建配置和测试
├── script/                    # 启停、检查、安装和打包入口
├── data/                      # 数据库、用户文件和下载
├── .runtime/                  # 本机环境、日志和打包产物
├── .dev/                      # 调试截图、测试数据和排障记录
├── manifest.json
├── <插件名>.bat
├── icon.png                   # 可选，也可使用 icon.svg 或 icon.ico
└── AGENTS.md、DESIGN.md、COMPONENTS.md、PRODUCT.md、PRD.md
```

数据、运行和调试目录按需创建。文档路径按[插件必备文档](../../../../modules/apps/README.md#插件必备文档)执行。

## 小型单体工具或服务

入口、少量业务文件和所需的依赖清单直接放在 `app/`，例如 `app/app.py`。业务职责变多时再拆模块。测试放在应用或所属子项目内，沿用技术栈的测试约定。

## 退出服务与验收

- 本机 Web 项目必须提供「退出服务」按钮。优先放在侧栏导航底部，只有顶部导航时放在导航尾部。
- 复用已有的停止入口或进程管理器。前后端独立运行时，停止本次实例启动的前端和后端进程及其所属子进程。后端直接托管 Vite 静态产物时，停止对应的服务进程。纯前端项目使用本机开发或预览服务时，停止该实例的服务进程。
- 仅按运行实例或进程归属定位停止目标。退出操作应覆盖独立启动和ToolOrbit托管模式中项目所支持的入口。停止前给页面显示退出状态，停止失败时提供可见反馈。
- 关闭启动终端或托管外壳时，本次实例的服务进程必须一并结束，不留占用端口的孤儿进程。服务用作业对象托管，验收时在页面退出之外再强制结束外壳进程，核对进程已退出、端口已释放。见[进程生命周期](plugin-scripts.md#进程生命周期)。
- 验收时从页面点击按钮，核对本次实例的前后端进程已退出，监听端口已释放，其他实例和共用服务仍可访问。重启项目并检查页面与数据读取。

## Tauri＋React／TypeScript

```text
app/
├── package.json、前端锁文件、Vite 配置
├── src/
└── src-tauri/
    ├── Cargo.toml、Cargo.lock、tauri.conf.json
    └── src/
```

从 `app/` 执行锁文件安装、前端构建和 Tauri 命令。按前端构建配置输出静态文件，并用 Tauri 的 `frontendDist` 指向实际产物。按 Cargo 配置管理构建目录。验证前端构建和桌面启动。 [Tauri 官方通用模板](https://raw.githubusercontent.com/tauri-apps/create-tauri-app/c6f5cf68942f187ba7bb738a49ee505c28e6ca5a/templates/_base_/src-tauri/Cargo.toml.lte) · [React TypeScript 模板](https://github.com/tauri-apps/create-tauri-app/tree/c6f5cf68942f187ba7bb738a49ee505c28e6ca5a/templates/template-react-ts)

Tauri 进程内的 Rust 命令与业务逻辑放在 `app/src-tauri/src/`。项目另有独立启动的后端服务时，增设 `app/backend/`。

## Python＋Vite 本机 WebUI

新建前后端分离项目时，使用 `app/backend/` 和 `app/frontend/`。

```text
app/
├── backend/
│   ├── app.py                         # 组装并启动 Python 服务
│   ├── requirements.txt 或 pyproject.toml
│   └── <业务包>/                      # API、业务逻辑和数据库访问，按需拆分
└── frontend/
    ├── package.json、前端锁文件、Vite 配置、index.html
    └── src/
```

- 后端入口负责组装和启动服务。业务规模增加后，在后端业务包内按 API、业务逻辑和存储访问拆模块。Node.js、Go 和独立 Rust 服务同样放在 `app/backend/`，入口、依赖清单和锁文件按各自工具约定组织。 [Flask 项目布局](https://github.com/pallets/flask/blob/49943b5a94413a530761350f04e896f76e8d620e/docs/tutorial/layout.rst)
- 前端源码按页面或功能组织，将跨页面复用的组件提取到 `components/`。页面、组件、样式和 API 调用都由前端子项目管理。这条约定也适用于纯前端和 Tauri 的前端源码。
- 前端依赖安装和构建从 `app/frontend/` 执行，后端按自身依赖清单从 `app/backend/` 执行对应命令。Vite 的 `build.outDir` 和后端的静态资源入口必须解析到同一实际目录。持久数据按插件根目录的 `data/`、宿主分配路径或显式覆盖独立解析。 [Vite 构建选项](https://github.com/vitejs/vite/blob/9a8d1a98922c5e445e8a618b8c27f84c63b9fbff/docs/config/build-options.md)
- 应用此模板或迁移已有项目时，验证前端构建、服务首页和静态资源加载。接入ToolOrbit时分别走查独立和托管启动。测试使用隔离数据，迁移完成后核对原数据读取。
- 旧布局示例包括 Hanime1 的根目录 `backend/`、VisualAtlas 的根目录 `app.py` 和 Artcraft 的根目录 `server/`。

## 纯 Vite 前端

```text
app/
├── package.json、前端锁文件、Vite 配置
├── index.html
└── src/
```

按需添加 `app/public/`。从 `app/` 安装依赖并构建，使用 Vite 默认的 `app/dist/` 或项目配置的输出路径。忽略 `node_modules/` 和实际生成目录。验证锁文件安装、生产构建和构建后的静态资源加载。 [Vite 构建选项](https://github.com/vitejs/vite/blob/9a8d1a98922c5e445e8a618b8c27f84c63b9fbff/docs/config/build-options.md)

## 模型插件

```text
项目根目录/
├── app/           # 自研界面和适配代码，按需创建
├── 项目名.bat
├── script/
└── .runtime/
    ├── 本地环境及可重建模型缓存/
    └── 上游源码/   （安装时拉取源码的项目）
```

用插件入口管理上游运行方式。保留上游源码、配置和权重之间的相对路径，例如 GPT-SoVITS 的 `GPT_SoVITS/pretrained_models/`、IndexTTS 的 `checkpoints/`。支持为模型缓存指定外部路径时沿用项目已声明的路径，Qwen3-TTS 插件现有本地默认值为 `.runtime/model-cache/`。自训练权重和用户素材按持久数据对待。核对启动检查读取的解释器、模型目录和缓存路径。实际加载过的模型与仅核对过路径的模型分别记录。 [GPT-SoVITS](https://github.com/RVC-Boss/GPT-SoVITS/blob/6d51ffceafbf240145619af4c92408a6e54b7924/README.md) · [IndexTTS](https://github.com/index-tts/index-tts/blob/d9e41aac89fd00b3d71497fddb287b7f24613712/README.md) · [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS/blob/022e286b98fbec7e1e916cb940cdf532cd9f488e/README.md)

## Windows 打包与交付

```text
项目根目录/
├── app/           # 内含 .spec 或按技术栈组织的 Tauri 打包配置
├── script/build-exe.bat、script/build-exe.ps1
├── .runtime/
│   ├── build/
│   └── dist/
└── bin/   （仅随插件交付便携入口时）
```

- PyInstaller 复用项目已有 `.spec`。打包参数可配置时，通过 `--workpath` 和 `--distpath` 分别指定 `.runtime/build/` 和 `.runtime/dist/`。保留已有图标、前端静态资源和运行库的收集规则。 [PyInstaller 用法](https://github.com/pyinstaller/pyinstaller/blob/7e66014fea8c7412071f0eec1e82fd3fc3fe5d37/doc/usage.rst)
- Tauri 仍由 Tauri 和 Cargo 生成程序或安装包。入口依赖既有构建路径时，使用原输出目录，成功后收集本次交付文件到 `.runtime/dist/`。 [Tauri 官方构建示例](https://github.com/tauri-apps/tauri-action/blob/4092d6e7f198b7cb01ea63025c21e5c9159168c3/examples/test-build-only.yml)
- 整目录便携包连同 DLL、静态资源等一起核对。由插件直接调用的交付版本放入 `bin/`，入口使用项目相对路径。验收时检查本次产物、打印绝对路径，验证失败仍传回真实退出码，并在适用时验证 EXE 启动或安装包安装。
