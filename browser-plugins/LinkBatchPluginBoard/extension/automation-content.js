(() => {
  if (window.__linkBatchAutomationReady) return;
  window.__linkBatchAutomationReady = true;

  const HIGHLIGHT_CLASS = "__lb_automation_highlight__";
  const style = document.createElement("style");
  style.textContent = `
    .${HIGHLIGHT_CLASS} {
      outline: 3px solid #5368e8 !important;
      outline-offset: 3px !important;
      box-shadow: 0 0 0 6px rgba(83,104,232,.15) !important;
    }
  `;
  (document.documentElement || document.head).appendChild(style);

  const safeText = (value, max = 180) =>
    String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

  function isVisible(element) {
    if (!(element instanceof Element) || !element.isConnected) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden"
      && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
  }

  function isEnabled(element) {
    return element instanceof HTMLElement && !element.matches(":disabled")
      && element.getAttribute("aria-disabled") !== "true";
  }

  function isEditable(element) {
    if (!(element instanceof HTMLElement) || !isEnabled(element)) return false;
    if (element.matches("textarea, select")) return !element.readOnly;
    if (element.matches("input")) {
      const type = (element.getAttribute("type") || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "hidden", "image"].includes(type)
        && !element.readOnly;
    }
    return element.isContentEditable || element.getAttribute("role") === "textbox";
  }

  function parseFallbackSelector(selector) {
    const value = String(selector || "").trim();
    let match = value.match(/^#([A-Za-z_][\w-]*)$/);
    if (match) return { id: CSS.unescape ? CSS.unescape(match[1]) : match[1] };
    match = value.match(/^([a-z][\w-]*)?\[(name|placeholder|aria-label|data-testid|title)=["'](.*)["']\]$/i);
    if (match) {
      const key = match[2];
      const field = key === "data-testid" ? "testId" : key === "aria-label" ? "ariaLabel" : key;
      return { tagName: match[1] || "", [field]: match[3] };
    }
    return null;
  }

  function resolveElements(locator, limit = 100) {
    const cap = Math.max(1, Math.min(200, Number(limit) || 100));
    const spec = typeof locator === "string" ? { selector: locator } : (locator || {});
    const selector = String(spec.selector || "").trim();
    if (selector) {
      try {
        const found = [...document.querySelectorAll(selector)].slice(0, cap);
        if (found.length) return found;
      } catch (_) {
        // Try the structured fallback fields below.
      }
      const parsed = parseFallbackSelector(selector);
      if (parsed) Object.assign(spec, parsed);
    }

    const attrTests = [
      ["id", (el, v) => el.id === v],
      ["testId", (el, v) => el.getAttribute("data-testid") === v],
      ["name", (el, v) => el.getAttribute("name") === v],
      ["placeholder", (el, v) => el.getAttribute("placeholder") === v],
      ["ariaLabel", (el, v) => el.getAttribute("aria-label") === v],
      ["title", (el, v) => el.getAttribute("title") === v]
    ];
    for (const [key, test] of attrTests) {
      if (!spec[key]) continue;
      const nodes = [...document.querySelectorAll(spec.tagName || "*")].filter((el) => test(el, String(spec[key])));
      if (nodes.length) return nodes.slice(0, cap);
    }

    if (spec.role) {
      const nodes = [...document.querySelectorAll("[role]")].filter((el) => el.getAttribute("role") === spec.role);
      if (nodes.length) return nodes.slice(0, cap);
    }

    if (spec.text) {
      const wanted = safeText(spec.text, 300).toLocaleLowerCase();
      const candidates = [...document.querySelectorAll("button,a,[role='button'],label,[data-testid]")];
      const nodes = candidates.filter((el) => safeText(el.innerText || el.textContent, 300).toLocaleLowerCase().includes(wanted));
      if (nodes.length) return nodes.slice(0, cap);
    }
    return [];
  }

  function describe(element) {
    const rect = element.getBoundingClientRect();
    return {
      tagName: element.tagName.toLowerCase(),
      id: element.id || "",
      name: element.getAttribute("name") || "",
      type: element.getAttribute("type") || "",
      role: element.getAttribute("role") || "",
      placeholder: element.getAttribute("placeholder") || "",
      ariaLabel: element.getAttribute("aria-label") || "",
      testId: element.getAttribute("data-testid") || "",
      text: safeText(element.innerText || element.value || element.getAttribute("aria-label"), 180),
      href: element instanceof HTMLAnchorElement ? element.href : "",
      selector: element.id ? `#${CSS.escape(element.id)}` : "",
      visible: isVisible(element),
      enabled: isEnabled(element),
      editable: isEditable(element),
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }
    };
  }

  function setNativeValue(element, value) {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
  }

  function fillOne(element, value, mode = "replace") {
    if (!isEditable(element)) return { ok: false, error: "目标元素不可编辑或已禁用。" };
    const text = String(value ?? "");
    element.focus();
    if (element.isContentEditable || element.getAttribute("role") === "textbox") {
      const current = element.innerText || element.textContent || "";
      const next = mode === "append" && current ? `${current.replace(/\s*$/, "")}\n${text}` : text;
      element.textContent = next;
    } else {
      const current = element.value || "";
      const next = mode === "append" && current ? `${current.replace(/\s*$/, "")}\n${text}` : text;
      setNativeValue(element, next);
    }
    element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, description: describe(element) };
  }

  function waitForElement(locator, timeoutMs = 10000, visible = true) {
    const existing = resolveElements(locator, 1)[0];
    if (existing && (!visible || isVisible(existing))) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, element) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(element);
      };
      const check = () => {
        const element = resolveElements(locator, 1)[0];
        if (element && (!visible || isVisible(element))) finish(null, element);
      };
      const observer = new MutationObserver(check);
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      const timer = setTimeout(() => finish(new Error(`等待元素超时（${timeoutMs}ms）。`)), timeoutMs);
      check();
    });
  }

  async function execute(action, payload = {}) {
    const locator = payload.locator ?? payload.selector ?? "";
    if (action === "pageInfo") {
      return {
        ok: true,
        page: {
          url: location.href,
          title: document.title,
          readyState: document.readyState,
          language: document.documentElement.lang || "",
          viewport: { width: innerWidth, height: innerHeight },
          scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
          resourceCount: performance.getEntriesByType("resource").length
        }
      };
    }

    if (action === "find") {
      const elements = resolveElements(locator, payload.limit);
      return { ok: true, count: elements.length, elements: elements.map(describe) };
    }

    if (action === "readText") {
      const element = resolveElements(locator, 1)[0];
      if (!element) return { ok: false, error: "没有找到匹配元素。请检查定位器或尝试备用属性。"};
      return { ok: true, text: String(element.innerText || element.textContent || element.value || "").trim().slice(0, 10000), element: describe(element) };
    }

    if (action === "waitFor") {
      const timeoutMs = Math.max(500, Math.min(120000, Number(payload.timeoutMs) || 10000));
      const element = await waitForElement(locator, timeoutMs, payload.visible !== false);
      element.scrollIntoView({ block: "center", inline: "nearest" });
      element.classList.add(HIGHLIGHT_CLASS);
      return { ok: true, element: describe(element), message: "目标元素已出现。" };
    }

    if (action === "fill") {
      const element = resolveElements(locator, 1)[0];
      if (!element) return { ok: false, error: "没有找到匹配元素。"};
      return fillOne(element, payload.value, payload.mode);
    }

    if (action === "batchFill") {
      const elements = resolveElements(locator, payload.limit).filter(isEditable);
      if (!elements.length) return { ok: false, error: "没有找到可编辑的匹配元素。"};
      const results = elements.map((element) => fillOne(element, payload.value, payload.mode));
      return { ok: true, count: results.filter((item) => item.ok).length, results };
    }

    if (action === "click") {
      const element = resolveElements(locator, 1)[0];
      if (!element) return { ok: false, error: "没有找到匹配元素。"};
      if (!payload.confirmed) return { ok: false, error: "点击操作需要用户明确确认。"};
      if (!isEnabled(element)) return { ok: false, error: "目标元素已禁用。"};
      element.scrollIntoView({ block: "center", inline: "nearest" });
      element.classList.add(HIGHLIGHT_CLASS);
      element.click();
      return { ok: true, element: describe(element), message: "已调用元素 click()。网页可能要求真实用户手势。" };
    }

    if (action === "highlight") {
      const elements = resolveElements(locator, payload.limit || 5);
      if (!elements.length) return { ok: false, error: "没有找到匹配元素。"};
      elements.forEach((element) => {
        element.scrollIntoView({ block: "nearest", inline: "nearest" });
        element.classList.add(HIGHLIGHT_CLASS);
      });
      return { ok: true, count: elements.length, elements: elements.map(describe) };
    }

    if (action === "resources") {
      const limit = Math.max(1, Math.min(200, Number(payload.limit) || 100));
      const entries = performance.getEntriesByType("resource").slice(-limit).map((entry) => {
        let safeName = entry.name;
        try {
          const resourceUrl = new URL(entry.name, location.href);
          safeName = `${resourceUrl.origin}${resourceUrl.pathname}`;
        } catch (_) {
          safeName = String(entry.name).split("?")[0].split("#")[0];
        }
        return {
        name: safeName,
        type: entry.initiatorType,
        durationMs: Math.round(entry.duration),
        transferSize: Number(entry.transferSize) || 0,
        startTime: Math.round(entry.startTime)
        };
      });
      return { ok: true, count: entries.length, entries };
    }

    return { ok: false, error: `不支持的自动化操作：${action}` };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "LB_AUTOMATION_EXEC") return;
    Promise.resolve(execute(message.action, message.payload || {}))
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
    return true;
  });
})();
