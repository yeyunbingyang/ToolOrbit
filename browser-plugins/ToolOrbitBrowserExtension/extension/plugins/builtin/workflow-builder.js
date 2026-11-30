export default {
  builtin: true,
  id: "workflow-builder",
  name: "可视化工作流设计器",
  version: "1.4.0",
  description: "通过节点画布编排自动化流程，支持条件分支、循环、属性编辑与工作流管理。",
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
