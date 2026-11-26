# 3D 分镜工作台

这是一个独立实现的 Windows 本地网页项目。它用于在同一房间内规划多个镜头、摆放带骨骼演员、调整姿势，以及把图片生成的 GLB 当作道具放进场景。它不包含 ArtCraft 源码或品牌素材。

## 快速启动

需要 Node.js 20.19+ 或 22.12+。首次使用，在项目目录运行：

```powershell
.\script/start.bat check
.\script/start.bat setup
.\script/start.bat
```

`setup` 会要求输入 `INSTALL`，只在此时安装依赖。日常双击 `script/start.bat` 不会安装或更新依赖。页面默认是 `http://127.0.0.1:28701`。正式 WebUI 脚本会检查端口并在必要时输出实际备用地址。可用 `PORT` 环境变量指定别的端口，例如 `$env:PORT=43211; .\script/start.bat`。

不使用批处理时也可运行 `npm run dev`。`npm run build` 构建生产页面，`npm run start` 启动构建后的页面。没有生成器密钥时，场景编辑、保存、重开和 PNG 导出均可使用。

## 日常操作

1. 左侧添加镜头。新镜头复制当前相机与演员状态，之后的机位、演员位置和姿势分别保存；房间和道具始终共享。
2. 在视口拖动环绕相机，滚轮缩放。选中演员或道具，使用顶部移动、旋转工具或右侧数值框精确调整。演员在“角色”面板中选择造型、颜色和姿势，再对骨骼 X/Y/Z 旋转微调。
3. 点击“保存项目”。项目写入 `projects/<项目 ID>/scene.json`，生成道具写入同目录的 `assets/`。顶部“打开项目”可重新加载。点击“导出 PNG”保存当前画幅的 1920 像素级参考图。
4. 图转 3D：在右侧选择生成器、图片，再明确点击“生成 3D 道具”。结果下载到本地并自动加入共享场景。生成网格是静态道具，不会自动成为可摆姿势的人物。

角色面板提供十种独立的本地带骨骼人物模型，包括女性和儿童角色。模型首次选用时才加载；每个演员都可整体染色、定位、旋转、添加头顶标记、应用十五种姿势预设并微调骨骼。染色会作用于角色整体贴图。添加的新演员默认使用女性造型。

## 图转 3D 配置

将 `.env.example` 复制为 `.env.local`，只填写需要的生成器。此文件被 Git 忽略，密钥仅由本机 Node 服务读取。修改配置后重启工作台。

| 生成器 | 配置 | 说明 |
| --- | --- | --- |
| Meshy | `MESHY_API_KEY` | 使用 [Meshy Image-to-3D API](https://docs.meshy.ai/en/api/image-to-3d)。提交图片会消耗 API 额度。 |
| Hunyuan3D-2.1 本机 | `HUNYUAN3D_URL=http://localhost:8081` | 先按[官方项目](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1)单独部署并启动 `api_server.py`；工作台连接其 `/send`、`/status/{uid}`。模型权重和 GPU 环境不由本项目安装。 |
| 腾讯云混元生 3D 专业版 | `TENCENTCLOUD_SECRET_ID`、`TENCENTCLOUD_SECRET_KEY`，可选 `TENCENTCLOUD_REGION` | 使用[腾讯云专业版任务 API](https://cloud.tencent.com/document/product/1804/120757)。界面可选 3.0/3.1 模型。提交图片会消耗云端额度。 |

图片只在点击“生成 3D 道具”后提交。支持 PNG、JPEG、WebP。本机服务和云端服务均需各自账号、授权或算力。云端任务的 GLB 一旦返回，会立即下载到本地，避免临时下载链接过期。

## 项目结构与验证

- `src/model.ts`：`SceneProject`、`Shot`、演员和道具数据契约。
- `src/characters.ts`：本地角色模型目录和工作台语义骨骼到 GLB 骨骼的映射。
- `public/models/characters/`：按需加载的十个独立人物 GLB 及各自的许可和来源记录。
- `src/SceneViewport.tsx`：Three.js 房间、GLB 人物、头顶标记、骨骼姿势、相机、对象操作和 PNG 导出。
- `src/App.tsx`：面板、镜头与项目操作、生成任务状态。
- `server/index.mjs`：本地页面、项目和任务 API。
- `server/meshy.mjs`、`server/hunyuan.mjs`、`server/tencent.mjs`：生成器适配层。
- `.agents/skills/artcraft-3d-studio/SKILL.md`：Codex 在此项目内改功能时的操作指引。

运行 `npm test` 验证项目数据和模拟生成任务，运行 `npm run build` 验证类型与生产构建。测试不会调用真实生成服务或消耗额度。

## 模型与许可

十个可选角色来自 [Grab3D Characters & People](https://grab3d.com/models/characters/) 的独立带骨骼 GLB，并按各模型目录中的 `LICENSE.txt`、`manifest.json` 和 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 随项目分发。来源、模型页、许可和骨骼映射见 [`public/models/characters/LICENSES.md`](public/models/characters/LICENSES.md)。来源方将这组模型标注为 stylized（游戏化具象风格）及 AI-assisted；它们有完整人物网格、服装贴图和骨骼，非照片级扫描模型。现有 `public/models/avery-human-base.glb` 是未在角色目录中使用的旧素材。生成器各自的条款及模型输出使用条件由其服务提供方决定。

Windows 综合入口为 [`model-Artcraft-3D-Studio.bat`](./model-Artcraft-3D-Studio.bat)。独立操作位于 `script/`。
