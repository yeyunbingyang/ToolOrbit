export default {
  builtin: true,
  id: "workflow-builder",
  name: "Visual Workflow Designer",
  version: "1.4.0",
  description: "节点画布、拖拽编排、流程连线、IF/ELSE、LOOP、属性编辑与 JSON 工作流管理。",
  icon: "⌘",
  category: "automation",
  viewId: "workflowView",
  capabilities: ["tabs", "scripting", "optional-host-permissions", "storage", "workflow-runtime"],
  async onActivate(context) {
    context.ui.showView("workflow-builder");
    await context.services.loadWorkflowData?.();
    context.logger.info("Visual Workflow Designer 已启动");
  },
  async onDeactivate(context, reason) {
    context.logger.info("Visual Workflow Designer 已停止", { reason });
  },
  async onMessage(message) {
    if (message.action === "ping") return { ok: true, plugin: "workflow-builder", pong: true };
    throw new Error(`不支持的消息操作：${message.action}`);
  }
};
