# system-DevEnvironmentRestore 开发行为规范

本项目使用 Windows BAT 与 PowerShell。主要实现见[源码入口](script/menu.ps1)，使用和验证线索见[项目参考](README.md)。

- 按项目原有目录、语言和格式修改，优先复用现有逻辑。涉及数据写入时，使用独立测试数据。
- 从当前项目已有入口验证变更。根据范围核对 [产品需求](PRD.md)、[视觉设计](DESIGN.md)和[组件规范](COMPONENTS.md)。

WebUI 入口为 [server.py](web/server.py) 和 [index.html](web/index.html)，用 Python 3.8+ 启动。验证主页、健康接口、本机内嵌响应头和同源退出。
