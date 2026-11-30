/**
 * Plugin SDK V1.6
 * Each plugin receives a scoped storage namespace, shared browser API,
 * permission facade, event bus, messaging and lifecycle cleanup hooks.
 */
export class PluginSDK {
  constructor({ plugin, chromeApi, browserApi, eventBus, runtime, services = {} }) {
    this.plugin = Object.freeze({
      id: plugin.id,
      name: plugin.name,
      version: plugin.version || "1.0.0",
      description: plugin.description || "",
      capabilities: [...(plugin.capabilities || [])]
    });
    // App-internal service callbacks are reserved for reviewed built-in wrappers.
    // Regular SDK plugins only receive the narrow UI facade below.
    this.services = plugin.builtin === true ? services : {};
    const capabilities = new Set(plugin.capabilities || []);
    const apiFacade = {};
    const expose = (names) => {
      for (const name of names) {
        if (typeof browserApi?.[name] === "function") apiFacade[name] = browserApi[name].bind(browserApi);
      }
    };
    if (capabilities.has("tabs")) {
      expose(["getTabs", "getActiveTab", "getTab", "activateTab", "openTab", "closeTab"]);
    }
    if (capabilities.has("navigation")) {
      expose(["navigate", "waitForTabComplete", "waitForUrl", "normalizeHttpUrl"]);
    }
    if (capabilities.has("scripting")) {
      expose(["injectScript", "sendMessage"]);
    }
    if (capabilities.has("browser-automation-api")) {
      expose([
        "getTabs", "getActiveTab", "getTab", "activateTab", "openTab", "closeTab",
        "navigate", "waitForTabComplete", "waitForUrl", "normalizeHttpUrl",
        "injectScript", "sendMessage", "execute", "getPageInfo", "findElements",
        "readText", "waitForElement", "fillElement", "fillElements", "clickElement",
        "getResourceEntries"
      ]);
    }
    this.api = Object.freeze(apiFacade);
    this.runtime = runtime;
    this.chrome = chromeApi;
    const prefix = `lb.plugin.${plugin.id}.`;

    const assertKey = (key) => {
      const normalized = String(key ?? "").trim();
      if (!normalized || normalized.length > 180 || normalized.includes("\u0000")) {
        throw new Error("插件存储键无效（长度需为 1–180 个字符）。");
      }
      return `${prefix}${normalized}`;
    };

    this.storage = Object.freeze({
      get: async (key, fallback = null) => {
        const fullKey = assertKey(key);
        const result = await chromeApi.storage.local.get(fullKey);
        return Object.prototype.hasOwnProperty.call(result, fullKey) ? result[fullKey] : fallback;
      },
      set: async (key, value) => {
        const fullKey = assertKey(key);
        await chromeApi.storage.local.set({ [fullKey]: value });
        return value;
      },
      remove: async (key) => chromeApi.storage.local.remove(assertKey(key)),
      keys: async () => {
        const all = await chromeApi.storage.local.get(null);
        return Object.keys(all).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
      },
      clear: async () => {
        const all = await chromeApi.storage.local.get(null);
        const keys = Object.keys(all).filter((key) => key.startsWith(prefix));
        if (keys.length) await chromeApi.storage.local.remove(keys);
        return keys.length;
      }
    });

    this.events = Object.freeze({
      emit: (name, payload = null) => eventBus.publish({
        type: "plugin:event", source: plugin.id, name: String(name), payload
      }),
      on: (name, handler) => eventBus.subscribe((event) => {
        if (event.type === "plugin:event" && event.name === name && event.source !== plugin.id) {
          handler(event.payload, event);
        }
      }),
      onAny: (handler) => eventBus.subscribe((event) => {
        if (event.type === "plugin:event" && event.source !== plugin.id) handler(event);
      })
    });

    this.messaging = Object.freeze({
      send: (targetPluginId, action, payload = null) => runtime.sendMessage(
        plugin.id, targetPluginId, action, payload
      ),
      onMessage: (handler) => runtime.setMessageHandler(plugin.id, handler)
    });

    this.permissions = Object.freeze({
      requestHost: (url) => {
        if (!capabilities.has("optional-host-permissions")) {
          throw new Error(`插件 ${plugin.id} 未声明 optional-host-permissions 能力。`);
        }
        if (!browserApi) throw new Error("Browser Automation API 尚未连接。");
        return browserApi.requestOriginPermission(url);
      },
      hasHost: (url) => {
        if (!capabilities.has("optional-host-permissions")) return Promise.resolve(false);
        if (!browserApi) return Promise.resolve(false);
        return browserApi.hasOriginPermission(url);
      }
    });

    this.lifecycle = Object.freeze({
      onDispose: (handler) => runtime.addCleanup(plugin.id, handler)
    });

    this.logger = Object.freeze({
      info: (message, detail = null) => runtime.log(plugin.id, "info", message, detail),
      warn: (message, detail = null) => runtime.log(plugin.id, "warn", message, detail),
      error: (message, detail = null) => runtime.log(plugin.id, "error", message, detail)
    });

    this.ui = Object.freeze({
      // Legacy view routing is restricted to reviewed built-ins. The generic
      // host is available to packaged SDK modules without exposing app services.
      showView: plugin.builtin === true ? (viewId) => services.showView?.(viewId, plugin.id) : undefined,
      showPluginHost: () => services.showPluginHost?.(plugin.id),
      mount: (element) => services.mountPluginView?.(plugin.id, element),
      setTitle: (title, description = "") => services.setPluginViewTitle?.(plugin.id, title, description),
      clear: () => services.clearPluginView?.(plugin.id),
      notify: (message, kind = "info") => services.notify?.(message, kind, plugin.id)
    });
  }

  toContext() {
    return Object.freeze({
      plugin: this.plugin,
      api: this.api,
      services: this.services,
      storage: this.storage,
      events: this.events,
      messaging: this.messaging,
      permissions: this.permissions,
      lifecycle: this.lifecycle,
      logger: this.logger,
      ui: this.ui
    });
  }
}
