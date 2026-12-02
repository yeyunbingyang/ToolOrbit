---
name: artcraft-3d-studio
description: 在本地 3D 分镜工作台中实现或修改房间、多镜头、演员姿势、GLB 道具和图转 3D 生成器功能时使用。
---

# 本地 3D 分镜工作台开发指引

收到项目功能需求后，先把需求映射到数据、视口、界面和本地服务中的最小修改点；说明可选方案及取舍，再实施。优先延续现有 React、Three.js 和 Node 内置 HTTP 架构。

## 数据约定

先读 `src/model.ts`。`SceneProject.environment` 是所有镜头共用的房间和道具；`Shot.camera` 与 `Shot.actors` 是每个镜头独立的状态。演员造型、染色和头顶标记存在 `ActorState`，`pose` 使用工作台语义骨骼名映射三个角度（度）；`src/characters.ts` 将这些语义名映射到各 GLB 共用的骨骼名称。所有角色都是 `public/models/characters/` 中的独立 CC0 GLB，并在选用时按需载入。模型来源和许可见该目录的 `LICENSES.md`。复制镜头时需深拷贝相机、演员变换和姿势。图转 3D 的 GLB 是 `Prop`，不能按人物骨骼处理。

## 修改路径

1. 数据字段或镜头规则：改 `src/model.ts`，注意既有 `scene.json` 兼容性；测试在 `src/model.test.ts`。
2. 房间、人物模型、头顶标记、相机、选中/移动/旋转、姿势、PNG：改 `src/SceneViewport.tsx`；角色清单和 GLB 骨骼映射在 `src/characters.ts`，模型许可和来源在 `public/models/characters/LICENSES.md`，姿势预设在 `src/poses.ts`。
3. 控件和状态：改 `src/App.tsx`、`src/App.css`。调整控件后实际打开浏览器检查。
4. 生成器：改 `server/<provider>.mjs` 和 `server/index.mjs`，测试在 `server/mesh-jobs.test.mjs`。密钥只从 `.env.local` 的服务端环境变量读取。上传、扣费必须由用户点击生成触发；测试仅用模拟 `fetch`。
5. 启动或配置变化：更新 `README.md`、`.env.example`、必要时更新 `Start.ps1`。`start.bat run` 不安装依赖。

## 验证命令

```powershell
npm test
npm run build
.\start.bat check
.\start.bat
```

在浏览器检查至少一个受影响操作，确认控制台无错误。新增镜头功能需检查保存、重开；生成器功能需检查 `PENDING`、`IN_PROGRESS`、`SUCCEEDED`、`FAILED` 和本地 GLB 路径。没有用户明确要求时，不调用真实付费生成服务。
