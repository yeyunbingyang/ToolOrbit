export default {
  builtin: true,
  id: "ed2k-batch",
  name: "链接批量处理器",
  version: "1.0.0",
  description: "批量解析链接、提取文件名、分类整理、分页预览并粘贴到网页输入框。",
  icon: "↗",
  category: "content",
  viewId: "pluginView",
  capabilities: ["clipboard", "active-tab", "storage"],
  async onActivate(context) {
    context.ui.showView("ed2k-batch");
    context.logger.info("链接批次处理器已打开");
  },
  async onDeactivate(context, reason) {
    context.logger.info("链接批次处理器已关闭", { reason });
  },
  async onMessage(message) {
    if (message.action === "ping") return { ok: true, plugin: "ed2k-batch", pong: true };
    throw new Error(`不支持的消息操作：${message.action}`);
  }
};
