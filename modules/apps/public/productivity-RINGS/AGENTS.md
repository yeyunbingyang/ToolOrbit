# productivity-RINGS 开发行为规范

本项目使用 TypeScript 工作区，包含客户端和桌面端。主要实现见[源码入口](apps/client)，使用和验证线索见[项目参考](README.md)。

- 按项目原有目录、语言和格式修改，优先复用现有逻辑。涉及数据写入时，使用独立测试数据。
- 从当前项目已有入口验证变更。根据范围核对 [产品需求](PRD.md)、[视觉设计](DESIGN.md)和[组件规范](COMPONENTS.md)。
