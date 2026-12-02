# 本项目的 Codex 指引

请用中文回复、编写文档和代码注释；变量与函数名使用英文。修改前先说明需求对应的数据层、3D 视口、UI 或本地服务，再做最小范围修改。

## 快速定位

- 场景与镜头数据：`src/model.ts`。`SceneProject.environment` 保存共享房间与道具；`Shot.camera`、`Shot.actors` 保存镜头独有机位、演员变换与姿势。新增镜头需深拷贝这些独有状态。
- 姿势：`src/poses.ts` 用工作台语义骨骼名保存相对绑定姿势的欧拉角（度）；`src/characters.ts` 映射到本地 GLB 骨骼名，`src/SceneViewport.tsx` 将其应用到骨骼。
- 角色模型：`public/models/characters/` 内每个独立 GLB 按需加载，许可和来源记录在该目录 `LICENSES.md`。不要恢复程序化几何体角色路径。
- 页面与操作：`src/App.tsx`、`src/App.css`。视口：`src/SceneViewport.tsx`。
- 项目文件和图转 3D：`server/index.mjs`。提供方适配分别在 `server/meshy.mjs`、`server/hunyuan.mjs`、`server/tencent.mjs`。
- 密钥只在 `.env.local`，前端与 `scene.json` 不得保存密钥。任何云端生成仅在用户主动点击生成时提交。

## 修改与验证

优先阅读 `.agents/skills/artcraft-3d-studio/SKILL.md`。依次运行 `npm test` 和 `npm run build`。涉及 UI/视口操作时用 `script/start.bat` 或 `npm run dev` 打开本地页面，手动验证对应操作；测试不可调用真实付费 API。Windows 入口需保留显式 `setup`，`run` 不得隐式安装依赖。
