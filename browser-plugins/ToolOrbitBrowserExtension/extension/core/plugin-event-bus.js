/** Lightweight in-memory event bus shared by bundled plugins. */
export class PluginEventBus {
  constructor() {
    this.listeners = new Set();
  }

  subscribe(handler) {
    if (typeof handler !== "function") throw new TypeError("Event handler must be a function.");
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  publish(event) {
    const envelope = Object.freeze({ ...event, timestamp: event.timestamp || Date.now() });
    for (const handler of [...this.listeners]) {
      try {
        handler(envelope);
      } catch (error) {
        console.error("[PluginEventBus] Listener failed:", error);
      }
    }
    return envelope;
  }

  clear() {
    this.listeners.clear();
  }
}
