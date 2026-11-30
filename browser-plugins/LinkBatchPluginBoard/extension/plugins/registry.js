export const pluginRegistry = [
  {
    id: "plugin-manager",
    name: "Plugin Manager",
    description: "查看插件状态、启用或停用插件、管理生命周期与开发接口。",
    icon: "▦",
    status: "系统工具 · V1.6",
    system: true
  },
  {
    id: "browser-automation",
    name: "Browser Automation Console",
    description: "统一浏览器 API、多标签页管理、页面导航、元素查找、等待、读取与批量操作。",
    icon: "⌁",
    status: "核心插件 · V1.5"
  },
  {
    id: "workflow-builder",
    name: "Visual Workflow Designer",
    description: "节点画布、拖拽编排、流程连线、IF/ELSE、LOOP、属性编辑与 JSON 工作流管理。",
    icon: "⌘",
    status: "核心插件 · V1.4"
  },
  {
    id: "visual-engine",
    name: "Visual Interaction Engine",
    description: "鼠标高亮选择网页元素，检查属性、保存定位并执行输入或点击。",
    icon: "◎",
    status: "核心插件 · V1.1"
  },
  {
    id: "ed2k-batch",
    name: "链接批次处理器",
    description: "批量解析、分类聚合、分页预览与网页输入框粘贴。",
    icon: "↗",
    status: "工具插件 · V1.0"
  },
  {
    id: "website-capture",
    name: "网页采集",
    description: "在原网页勾选相似链接，确认后交给本机 ToolOrbit 采集队列。",
    icon: "⛏",
    status: "内容插件 · V1.0"
  },
  {
    id: "reading-connect",
    name: "原帖连看",
    description: "按队列切换论坛原帖，并在帖子页同步阅读标记。",
    icon: "⇄",
    status: "内容插件 · V1.0"
  },
  {
    id: "supjav-filter",
    name: "SupJav 标签过滤",
    description: "在演员分页隐藏标题不含 [モザイク破壊] 的作品。",
    icon: "⛃",
    status: "内容插件 · V1.0"
  }
];

export function getPlugin(id) {
  return pluginRegistry.find((plugin) => plugin.id === id) ?? null;
}
