# ToolOrbit Browser Extension — HUXLEY UI

## 设计目标
将浏览器插件聚合入口升级为 ToolOrbit 品牌化的科幻工业控制台。视觉参考 HUXLEY Saga 的末世机械氛围、冷蓝黑材质、信号红焦点、窄品牌轨道和 HUD 取景标记；功能仍以现有 V1.8 插件架构为准。

## 视觉 Tokens
| Token | Value | 用途 |
|---|---|---|
| Background | `#080B10` | 主画布 |
| Surface | `#10161D` | 主面板 |
| Surface Raised | `#141C24` | 强调层 |
| Line | `#28323C` | 普通描边 |
| Line Strong | `#3A4651` | 强描边 |
| Signal Red | `#EF3524` | 品牌、主操作、焦点 |
| Text | `#EDF1F4` | 主文字 |
| Muted | `#84919D` | 次级文字 |
| Success | `#9CC7A2` | 已连接 / 成功 |
| Warning | `#D9A85C` | 等待 / 需确认 |

## 布局
- 38px 垂直品牌轨道：TO 标记、竖排 TOOLORBIT、版本与本地系统标注。
- 46px 顶部状态栏：ToolOrbit 品牌、扩展版本、本地执行状态。
- 插件板：HUXLEY Hero、模块目录、插件状态卡片。
- 插件功能页：统一返回头部、分区面板、输入控件、状态与日志。
- 工作流画布保留现有节点结构与属性面板，使用深色网格与红色选中态。
- 站点集成页面保留原有授权流程和用户操作入口。

## 动效与反馈
- 页面进入采用短距离淡入上移。
- 卡片 hover 轻微上浮并增强红色描边。
- 主操作使用信号红实底与低强度辉光。
- HUD 准星仅作视觉装饰，不承担真实定位功能。
- 尊重 `prefers-reduced-motion`。

## 功能与安全边界
- 不改变 Manifest V3 权限、扩展 ID、插件 ID、Plugin SDK、消息协议、本机服务地址和数据存储。
- 网站权限仍由用户在操作时主动授权。
- 第三方 ZIP 继续只允许声明式 JSON 插件；不增加远程 JavaScript、HTML 或 eval 执行能力。
- 图片资源以本地 WebP 打包，不请求远程资源。
- 装饰性坐标、准星和模块编号不代表真实设备遥测数据。

## 影响文件
- `extension/sidepanel.html`
- `extension/sidepanel.css`
- `extension/sidepanel.js`
- `extension/manifest.json`
- `extension/assets/huxley-hero.webp`
