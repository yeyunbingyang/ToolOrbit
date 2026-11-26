# 技术栈最小目录模板

先按项目的主要入口选择一个模板。有 EXE 发布需求时，叠加 Windows 打包规则。接入ToolOrbit时，在项目根目录登记 Manifest，使用插件脚本规范规定的综合 BAT 和 `script/` 入口。按实际用途创建数据、运行和调试目录。

## 退出服务与验收

- 本机 Web 项目必须提供「退出服务」按钮。优先放在侧栏导航底部，只有顶部导航时放在导航尾部。
- 复用已有的停止入口或进程管理器。前后端独立运行时，停止本次实例启动的前端和后端进程及其所属子进程。后端直接托管 Vite 静态产物时，停止对应的服务进程。纯前端项目使用本机开发或预览服务时，停止该实例的服务进程。
- 仅按运行实例或进程归属定位停止目标。退出操作应覆盖独立启动和ToolOrbit托管模式中项目所支持的入口。停止前给页面显示退出状态，停止失败时提供可见反馈。
- 关闭启动终端或托管外壳时，本次实例的服务进程必须一并结束，不留占用端口的孤儿进程。服务用作业对象托管，验收时在页面退出之外再强制结束外壳进程，核对进程已退出、端口已释放。见[进程生命周期](plugin-scripts.md#进程生命周期)。
- 验收时从页面点击按钮，核对本次实例的前后端进程已退出，监听端口已释放，其他实例和共用服务仍可访问。重启项目并检查页面与数据读取。

## Tauri＋React／TypeScript

```text
项目根目录/
├── package.json、前端锁文件、Vite 配置
├── src/
└── src-tauri/
    ├── Cargo.toml、Cargo.lock、tauri.conf.json
    └── src/
```

按前端构建配置输出静态文件，并用 Tauri 的 `frontendDist` 指向实际产物。按 Cargo 配置管理构建目录。验证锁文件安装、前端构建和桌面启动。可参照ToolOrbit与 Personal Hub 的布局。 [Tauri 官方通用模板](https://raw.githubusercontent.com/tauri-apps/create-tauri-app/c6f5cf68942f187ba7bb738a49ee505c28e6ca5a/templates/_base_/src-tauri/Cargo.toml.lte) · [React TypeScript 模板](https://github.com/tauri-apps/create-tauri-app/tree/c6f5cf68942f187ba7bb738a49ee505c28e6ca5a/templates/template-react-ts)

Tauri 进程内的 Rust 命令与业务逻辑放在 `src-tauri/src/`。项目另有独立启动的后端服务时，才增设 `backend/`。

## Python＋Vite 本机 WebUI

新建前后端分离项目时，使用根目录下的 `backend/` 和 `frontend/`。

```text
项目根目录/
├── backend/
│   ├── app.py                         # 组装并启动 Python 服务
│   ├── requirements.txt 或 pyproject.toml
│   └── <业务包>/                      # API、业务逻辑和数据库访问，按需拆分
├── frontend/
│   ├── package.json、前端锁文件、Vite 配置
│   └── src/
├── script/                            # ToolOrbit启动、检查和安装入口
└── data/                              # 选用项目内持久化时创建
```

- Python 服务入口负责组装和启动应用，业务规模小时可以只用 `backend/app.py`。Hanime1 的入口为 `backend/dev_server.py`，业务模块放在 `backend/app/`。VisualAtlas 的根目录 `app.py` 和百度网盘插件的 `src/` 都是可沿用的布局。 [Flask 项目布局](https://github.com/pallets/flask/blob/49943b5a94413a530761350f04e896f76e8d620e/docs/tutorial/layout.rst)
- Node.js、Go 和独立 Rust 服务也默认放在 `backend/`，入口、依赖清单和锁文件按各自工具约定组织。已有项目可以沿用 `server/`，例如 Artcraft 的 `server/index.mjs`。
- `script/` 下的 PowerShell 脚本从自身位置确定项目根目录，再定位解释器、服务入口及其所需工作目录。Vite 的 `build.outDir` 和服务的静态入口必须指向同一实际目录，现有项目可继续使用 `web/` 下的产物，例如 VisualAtlas 的 `web/react-dist/`。持久数据独立解析，沿用项目声明的 `data/`、宿主数据路径或显式覆盖。 [Vite 构建选项](https://github.com/vitejs/vite/blob/9a8d1a98922c5e445e8a618b8c27f84c63b9fbff/docs/config/build-options.md)
- 应用此模板或迁移已有项目时，验证前端构建、服务首页和静态资源加载。接入ToolOrbit时分别走查独立和托管启动。测试使用隔离数据，迁移完成后核对原数据读取。

## 纯 Vite 前端

```text
项目根目录/
├── package.json、前端锁文件、Vite 配置
├── index.html
└── src/
```

按需添加 `public/`，使用 Vite 默认的 `dist/` 或项目配置的输出路径。忽略 `node_modules/` 和实际生成目录。验证锁文件安装、生产构建和构建后的静态资源加载。纯前端可参照 `ui-fx-library-verify`。`artcraft-3d-studio` 的前端部分也符合该布局，启动仍由本项目的 Node 服务负责。 [Vite 构建选项](https://github.com/vitejs/vite/blob/9a8d1a98922c5e445e8a618b8c27f84c63b9fbff/docs/config/build-options.md)

## 模型插件

```text
项目根目录/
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
├── 现有 .spec 或 Tauri 打包配置
├── script/build-exe.bat、script/build-exe.ps1
├── .runtime/
│   ├── build/
│   └── dist/
└── bin/   （仅随插件交付便携入口时）
```

- PyInstaller 复用项目已有 `.spec`。打包参数可配置时，通过 `--workpath` 和 `--distpath` 分别指定 `.runtime/build/` 和 `.runtime/dist/`。保留已有图标、前端静态资源和运行库的收集规则。 [PyInstaller 用法](https://github.com/pyinstaller/pyinstaller/blob/7e66014fea8c7412071f0eec1e82fd3fc3fe5d37/doc/usage.rst)
- Tauri 仍由 Tauri 和 Cargo 生成程序或安装包。入口依赖既有构建路径时，使用原输出目录，成功后收集本次交付文件到 `.runtime/dist/`。 [Tauri 官方构建示例](https://github.com/tauri-apps/tauri-action/blob/4092d6e7f198b7cb01ea63025c21e5c9159168c3/examples/test-build-only.yml)
- 整目录便携包连同 DLL、静态资源等一起核对。由插件直接调用的交付版本放入 `bin/`，入口使用项目相对路径。验收时检查本次产物、打印绝对路径，验证失败仍传回真实退出码，并在适用时验证 EXE 启动或安装包安装。
