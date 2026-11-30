/**
 * Plugin SDK V1.6 starter template.
 * Copy this file into plugins/builtin/<your-plugin-id>.js,
 * then import it from plugins/builtin/index.js and add metadata to plugins/registry.js.
 */
export default {
  id: "hello-plugin",
  name: "Hello Plugin",
  version: "1.0.0",
  description: "Plugin SDK starter template with an isolated UI and scoped storage.",
  icon: "✦",
  category: "example",
  capabilities: ["storage"],

  async onActivate(context) {
    const { storage, events, lifecycle, ui, logger } = context;
    const visits = (await storage.get("visits", 0)) + 1;
    await storage.set("visits", visits);

    const panel = document.createElement("section");
    panel.className = "section-card";
    const heading = document.createElement("h2");
    heading.textContent = "Hello from Plugin SDK";
    const message = document.createElement("p");
    message.textContent = `This plugin has been opened ${visits} time(s).`;
    panel.append(heading, message);

    ui.setTitle("Hello Plugin", "由 Plugin SDK V1.6 挂载的独立插件视图");
    ui.mount(panel);

    const unsubscribe = events.on("task-finished", (payload) => {
      logger.info("收到其他插件的 task-finished 事件", payload);
    });
    lifecycle.onDispose(unsubscribe);
    logger.info("Hello Plugin activated", { visits });
  },

  async onDeactivate(context, reason) {
    context.logger.info("Hello Plugin deactivated", { reason });
  },

  async onMessage(message) {
    if (message.action === "ping") return { ok: true, plugin: "hello-plugin", pong: true };
    throw new Error(`Unsupported message action: ${message.action}`);
  }
};
