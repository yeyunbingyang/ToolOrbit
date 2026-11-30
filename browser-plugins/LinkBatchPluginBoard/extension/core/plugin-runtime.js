import { PluginEventBus } from "./plugin-event-bus.js";
import { PluginSDK } from "./plugin-sdk.js";

const STATE_KEY = "lb.plugin-runtime.states.v1";
const VALID_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** Lifecycle manager for trusted, locally packaged extension plugins. */
export class PluginRuntime {
  constructor({ chromeApi = chrome, browserApi = null, services = {}, onChange = null } = {}) {
    this.chrome = chromeApi;
    this.browserApi = browserApi;
    this.services = services;
    this.onChange = onChange;
    this.eventBus = new PluginEventBus();
    this.plugins = new Map();
    this.activePluginId = null;
    this.messageHandlers = new Map();
    this.cleanupHandlers = new Map();
    this.contexts = new Map();
    this.transitionQueue = Promise.resolve();
    this.initialized = false;
  }

  enqueueTransition(task) {
    const operation = this.transitionQueue.then(task, task);
    this.transitionQueue = operation.catch(() => {});
    return operation;
  }

  register(definition) {
    if (!definition || !VALID_ID.test(String(definition.id || ""))) {
      throw new Error("插件 ID 无效：仅允许 2–64 位小写字母、数字和连字符。");
    }
    if (this.plugins.has(definition.id)) throw new Error(`插件重复注册：${definition.id}`);
    if (typeof definition.name !== "string" || !definition.name.trim()) {
      throw new Error(`插件 ${definition.id} 缺少名称。`);
    }
    if (definition.capabilities !== undefined && !Array.isArray(definition.capabilities)) {
      throw new Error(`插件 ${definition.id} 的 capabilities 必须是数组。`);
    }
    for (const hook of ["onActivate", "onDeactivate", "onMessage"]) {
      if (definition[hook] !== undefined && typeof definition[hook] !== "function") {
        throw new Error(`插件 ${definition.id} 的 ${hook} 必须是函数。`);
      }
    }
    const entry = {
      definition,
      enabled: true,
      status: "registered",
      error: null,
      lastActivatedAt: null
    };
    this.plugins.set(definition.id, entry);
    this.notifyChange();
    return this.getPlugin(definition.id);
  }

  async initialize() {
    const stored = await this.chrome.storage.local.get(STATE_KEY);
    const saved = stored[STATE_KEY] && typeof stored[STATE_KEY] === "object" ? stored[STATE_KEY] : {};
    for (const [id, entry] of this.plugins) {
      entry.enabled = saved[id]?.enabled !== false;
      entry.status = entry.enabled ? "inactive" : "disabled";
      entry.error = null;
    }
    this.initialized = true;
    this.publishLifecycle("runtime:ready", { pluginCount: this.plugins.size });
    this.notifyChange();
    return this.list();
  }

  async persistStates() {
    const states = {};
    for (const [id, entry] of this.plugins) states[id] = { enabled: entry.enabled };
    await this.chrome.storage.local.set({ [STATE_KEY]: states });
  }

  getPlugin(id) {
    const entry = this.plugins.get(id);
    if (!entry) return null;
    const { definition } = entry;
    return {
      id: definition.id,
      name: definition.name,
      version: definition.version || "1.0.0",
      description: definition.description || "",
      icon: definition.icon || "◇",
      category: definition.category || "general",
      capabilities: [...(definition.capabilities || [])],
      dependencies: { ...(definition.dependencies || {}) },
      declarative: definition.declarative === true,
      viewId: definition.viewId || null,
      enabled: entry.enabled,
      status: entry.status,
      error: entry.error,
      lastActivatedAt: entry.lastActivatedAt
    };
  }

  list() {
    return [...this.plugins.keys()].map((id) => this.getPlugin(id));
  }

  subscribe(handler) {
    return this.eventBus.subscribe(handler);
  }

  publishLifecycle(name, detail = {}) {
    this.eventBus.publish({ type: "runtime:lifecycle", name, ...detail });
  }

  notifyChange() {
    try { this.onChange?.(this.list()); } catch (error) {
      console.error("[PluginRuntime] onChange failed:", error);
    }
  }

  log(pluginId, level, message, detail = null) {
    this.eventBus.publish({
      type: "runtime:log", pluginId, level,
      message: String(message ?? ""), detail,
      timestamp: Date.now()
    });
    const method = level === "error" ? "error" : level === "warn" ? "warn" : "info";
    console[method](`[Plugin:${pluginId}] ${message}`, detail ?? "");
  }

  createContext(id) {
    const entry = this.plugins.get(id);
    if (!entry) throw new Error(`插件不存在：${id}`);
    const sdk = new PluginSDK({
      plugin: entry.definition,
      chromeApi: this.chrome,
      browserApi: this.browserApi,
      eventBus: this.eventBus,
      runtime: this,
      services: this.services
    });
    const context = sdk.toContext();
    this.contexts.set(id, context);
    return context;
  }

  replace(definition) {
    return this.enqueueTransition(async () => {
      const id = definition?.id;
      if (!definition || typeof definition.name !== "string" || !definition.name.trim()) {
        throw new Error("替换插件必须提供有效定义和名称。");
      }
      const entry = this.plugins.get(id);
      if (!entry) throw new Error(`待更新插件不存在：${id}`);
      if (this.activePluginId === id) await this._deactivate(id, "package-update");
      entry.definition = definition;
      entry.status = entry.enabled ? "inactive" : "disabled";
      entry.error = null;
      entry.lastActivatedAt = null;
      this.contexts.delete(id);
      await this.persistStates();
      this.publishLifecycle("plugin:updated", { pluginId: id, version: definition.version || "1.0.0" });
      this.notifyChange();
      return this.getPlugin(id);
    });
  }

  unregister(id) {
    return this.enqueueTransition(async () => {
      const entry = this.plugins.get(id);
      if (!entry) return false;
      if (this.activePluginId === id) await this._deactivate(id, "uninstall");
      this.plugins.delete(id);
      this.contexts.delete(id);
      this.cleanupHandlers.delete(id);
      this.messageHandlers.delete(id);
      await this.persistStates();
      this.publishLifecycle("plugin:unregistered", { pluginId: id });
      this.notifyChange();
      return true;
    });
  }

  enable(id) {
    return this.enqueueTransition(() => this._enable(id));
  }

  async _enable(id) {
    const entry = this.plugins.get(id);
    if (!entry) throw new Error(`插件不存在：${id}`);
    if (entry.enabled) return this.getPlugin(id);
    entry.enabled = true;
    entry.status = "inactive";
    entry.error = null;
    await this.persistStates();
    this.publishLifecycle("plugin:enabled", { pluginId: id });
    this.notifyChange();
    return this.getPlugin(id);
  }

  disable(id) {
    return this.enqueueTransition(() => this._disable(id));
  }

  async _disable(id) {
    const entry = this.plugins.get(id);
    if (!entry) throw new Error(`插件不存在：${id}`);
    if (this.activePluginId === id) {
      try { await this._deactivate(id, "disabled"); }
      catch (error) { this.log(id, "warn", "停用过程中出现清理错误，仍将标记为已停用", error?.message || String(error)); }
    }
    entry.enabled = false;
    entry.status = "disabled";
    entry.error = null;
    await this.persistStates();
    this.publishLifecycle("plugin:disabled", { pluginId: id });
    this.notifyChange();
    return this.getPlugin(id);
  }

  activate(id, payload = {}) {
    return this.enqueueTransition(() => this._activate(id, payload));
  }

  async _activate(id, payload = {}) {
    const entry = this.plugins.get(id);
    if (!entry) throw new Error(`插件不存在：${id}`);
    if (!entry.enabled) throw new Error(`插件「${entry.definition.name}」已停用，请先在插件管理器中启用。`);
    for (const [dependencyId, range] of Object.entries(entry.definition.dependencies || {})) {
      const dependency = this.plugins.get(dependencyId);
      if (!dependency || !dependency.enabled) {
        throw new Error(`插件依赖不可用：${dependencyId}（${range}）。请先安装并启用依赖插件。`);
      }
      const required = String(range).startsWith(">=") ? String(range).slice(2) : String(range);
      const currentParts = String(dependency.definition.version || "1.0.0").split(".").map(Number);
      const requiredParts = required.split(".").map(Number);
      let comparison = 0;
      for (let part = 0; part < 3; part++) {
        if ((currentParts[part] || 0) !== (requiredParts[part] || 0)) {
          comparison = (currentParts[part] || 0) > (requiredParts[part] || 0) ? 1 : -1;
          break;
        }
      }
      const satisfied = String(range).startsWith(">=") ? comparison >= 0 : comparison === 0;
      if (!satisfied) {
        throw new Error(`插件依赖版本不匹配：${dependencyId} 需要 ${range}，当前 ${dependency.definition.version || "1.0.0"}。`);
      }
    }
    if (this.activePluginId === id && entry.status === "active") return this.getPlugin(id);
    if (this.activePluginId && this.activePluginId !== id) {
      await this._deactivate(this.activePluginId, "switch");
    }

    entry.status = "activating";
    entry.error = null;
    this.publishLifecycle("plugin:activating", { pluginId: id });
    this.notifyChange();
    const context = this.createContext(id);
    try {
      await entry.definition.onActivate?.(context, payload);
      entry.status = "active";
      entry.lastActivatedAt = Date.now();
      this.activePluginId = id;
      this.publishLifecycle("plugin:activated", { pluginId: id });
      context.logger.info("插件已启动", { version: context.plugin.version });
      this.notifyChange();
      return this.getPlugin(id);
    } catch (error) {
      try { context.ui.clear(); } catch (_) {}
      await this.runCleanup(id);
      try { await entry.definition.onDeactivate?.(context, "activation-error"); } catch (_) {}
      entry.status = "error";
      entry.error = error?.message || String(error);
      this.activePluginId = null;
      this.publishLifecycle("plugin:error", { pluginId: id, error: entry.error });
      this.notifyChange();
      throw error;
    }
  }

  deactivate(id = undefined, reason = "user") {
    // Resolve the default active plugin when this queued operation runs,
    // not when it is enqueued. This prevents Back/Manager clicks during
    // an in-flight activation from missing the plugin that is about to start.
    return this.enqueueTransition(() => this._deactivate(id ?? this.activePluginId, reason));
  }

  async _deactivate(id = this.activePluginId, reason = "user") {
    if (!id) return null;
    const entry = this.plugins.get(id);
    if (!entry) return null;
    if (entry.status !== "active" && entry.status !== "error") return this.getPlugin(id);
    entry.status = "deactivating";
    this.publishLifecycle("plugin:deactivating", { pluginId: id, reason });
    const context = this.contexts.get(id) || this.createContext(id);
    let failure = null;
    try {
      await entry.definition.onDeactivate?.(context, reason);
    } catch (error) {
      failure = error;
      entry.error = error?.message || String(error);
    }
    try { context.ui.clear(); } catch (_) {}
    await this.runCleanup(id);
    if (this.activePluginId === id) this.activePluginId = null;
    entry.status = entry.enabled ? (failure ? "error" : "inactive") : "disabled";
    this.publishLifecycle("plugin:deactivated", { pluginId: id, reason, error: entry.error });
    this.notifyChange();
    if (failure) throw failure;
    return this.getPlugin(id);
  }

  async runCleanup(id) {
    const handlers = this.cleanupHandlers.get(id) || [];
    this.cleanupHandlers.delete(id);
    for (const handler of handlers.reverse()) {
      try { await handler(); } catch (error) {
        this.log(id, "warn", "插件清理回调失败", error?.message || String(error));
      }
    }
    this.messageHandlers.delete(id);
  }

  addCleanup(id, handler) {
    if (typeof handler !== "function") throw new TypeError("Cleanup handler must be a function.");
    const list = this.cleanupHandlers.get(id) || [];
    list.push(handler);
    this.cleanupHandlers.set(id, list);
    return () => {
      const current = this.cleanupHandlers.get(id) || [];
      this.cleanupHandlers.set(id, current.filter((item) => item !== handler));
    };
  }

  setMessageHandler(id, handler) {
    if (typeof handler !== "function") throw new TypeError("Message handler must be a function.");
    this.messageHandlers.set(id, handler);
    return () => this.messageHandlers.delete(id);
  }

  async sendMessage(fromId, targetId, action, payload = null) {
    const source = this.plugins.get(fromId);
    if (!source || !source.enabled) throw new Error(`发送方插件不可用：${fromId}`);
    const target = this.plugins.get(targetId);
    if (!target) throw new Error(`目标插件不存在：${targetId}`);
    if (!target.enabled) throw new Error(`目标插件已停用：${targetId}`);
    const handler = this.messageHandlers.get(targetId) || target.definition.onMessage;
    if (typeof handler !== "function") throw new Error(`目标插件未开放消息处理接口：${targetId}`);
    const context = this.contexts.get(targetId) || this.createContext(targetId);
    const result = await handler({ from: fromId, to: targetId, action, payload }, context);
    this.publishLifecycle("plugin:message", { from: fromId, to: targetId, action });
    return result;
  }
}
