export default {
  builtin: true,
  id: "browser-automation",
  name: "浏览器自动化控制台",
  version: "1.5.0",
  description: "统一管理浏览器标签页、页面导航、元素定位、内容读取与批量操作。",
  icon: "⌁",
  category: "browser",
  viewId: "browserView",
  capabilities: ["tabs", "scripting", "optional-host-permissions", "storage", "browser-automation-api"],
  async onActivate(context) {
    context.ui.showView("browser-automation");
    await context.services.loadBrowserAutomationData?.();
    context.logger.info("Browser Automation Console 已启动");
  },
  async onDeactivate(context, reason) {
    context.logger.info("Browser Automation Console 已停止", { reason });
  },
  async onMessage(message) {
    if (message.action === "ping") return { ok: true, plugin: "browser-automation", pong: true };
    if (message.action === "get-capabilities") return { capabilities: ["tabs", "navigation", "locator", "fill", "wait", "performance-resources"] };
    throw new Error(`不支持的消息操作：${message.action}`);
  }
};
