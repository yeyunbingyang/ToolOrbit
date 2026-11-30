export default {
  builtin: true,
  id: "visual-engine",
  name: "网页元素交互引擎",
  version: "1.1.0",
  description: "在网页中点选目标元素，查看属性、保存定位规则并执行输入或点击。",
  icon: "◎",
  category: "browser",
  viewId: "engineView",
  capabilities: ["tabs", "scripting", "optional-host-permissions", "storage"],
  async onActivate(context) {
    context.ui.showView("visual-engine");
    await context.services.loadVisualEngineData?.();
    context.logger.info("Visual Interaction Engine 已启动");
  },
  async onDeactivate(context, reason) {
    context.logger.info("Visual Interaction Engine 已停止", { reason });
  },
  async onMessage(message) {
    if (message.action === "ping") return { ok: true, plugin: "visual-engine", pong: true };
    throw new Error(`不支持的消息操作：${message.action}`);
  }
};
