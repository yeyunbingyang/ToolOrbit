export const pluginRegistry = [
  {
    id: "plugin-manager",
    name: "插件管理器",
    description: "查看插件运行状态，管理插件启停、生命周期、插件包与开发接口。",
    icon: "▦",
    status: "系统工具 · V1.6",
    system: true
  },
  {
    id: "browser-automation",
    name: "浏览器自动化控制台",
    description: "统一管理浏览器标签页、页面导航、元素定位、内容读取与批量操作。",
    icon: "⌁",
    status: "核心插件 · V1.5"
  },
  {
    id: "workflow-builder",
    name: "可视化工作流设计器",
    description: "通过节点画布编排自动化流程，支持条件分支、循环、属性编辑与工作流管理。",
    icon: "⌘",
    status: "核心插件 · V1.4"
  },
  {
    id: "visual-engine",
    name: "网页元素交互引擎",
    description: "在网页中点选目标元素，查看属性、保存定位规则并执行输入或点击。",
    icon: "◎",
    status: "核心插件 · V1.1"
  },
  {
    id: "ed2k-batch",
    name: "链接批量处理器",
    description: "批量解析链接、提取文件名、分类整理、分页预览并粘贴到网页输入框。",
    icon: "↗",
    status: "工具插件 · V1.0"
  },
  {
    id: "website-capture",
    name: "网页采集",
    description: "在原网页选择需要采集的链接，确认后发送到本机 ToolOrbit 采集队列。",
    icon: "⛏",
    status: "内容插件 · V1.0"
  },
  {
    id: "reading-connect",
    name: "原帖连看",
    description: "按阅读队列切换论坛原帖，并同步阅读进度与标记。",
    icon: "⇄",
    status: "内容插件 · V1.0"
  },
  {
    id: "supjav-filter",
    name: "SupJav 标签过滤",
    description: "在演员作品列表中按指定标签筛选内容，隐藏不符合条件的条目。",
    icon: "⛃",
    status: "内容插件 · V1.0"
  }
];

export function getPlugin(id) {
  return pluginRegistry.find((plugin) => plugin.id === id) ?? null;
}
