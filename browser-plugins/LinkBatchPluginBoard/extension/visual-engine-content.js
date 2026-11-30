(() => {
  if (window.__linkBatchVisualEngineLoaded) return;
  window.__linkBatchVisualEngineLoaded = true;

  const HOVER = "__lbve_hover__";
  const SELECTED = "__lbve_selected__";
  const TOOLTIP = "__lbve_tooltip__";

  let pickerActive = false;
  let hovered = null;
  let selected = null;
  let tooltip = null;
  let observer = null;

  const style = document.createElement("style");
  style.textContent = `
    .${HOVER} {
      outline: 2px solid #3978f6 !important;
      outline-offset: 2px !important;
      box-shadow: 0 0 0 5px rgba(57,120,246,.16) !important;
      cursor: crosshair !important;
    }
    .${SELECTED} {
      outline: 3px solid #16a36b !important;
      outline-offset: 3px !important;
      box-shadow: 0 0 0 6px rgba(22,163,107,.18) !important;
    }
    .${TOOLTIP} {
      position: fixed !important; z-index: 2147483647 !important;
      pointer-events: none !important; background: #17243c !important;
      color: #fff !important; border: 1px solid rgba(255,255,255,.18) !important;
      border-radius: 6px !important; padding: 4px 7px !important;
      font: 11px/1.35 ui-monospace,monospace !important;
      box-shadow: 0 4px 14px rgba(0,0,0,.22) !important;
      max-width: 340px !important; white-space: nowrap !important;
      overflow: hidden !important; text-overflow: ellipsis !important;
    }
  `;
  (document.documentElement || document.head).appendChild(style);

  function send(type, payload = {}) {
    try { chrome.runtime.sendMessage({ type, ...payload }); } catch (_) {}
  }

  function isEditable(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (el.matches("input, textarea, select")) {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "hidden", "image"].includes(type)
        && !el.disabled && !el.readOnly;
    }
    return el.isContentEditable || el.getAttribute("role") === "textbox";
  }

  function isSelectable(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (el === document.body || el === document.documentElement) return false;
    if (el.matches("input, textarea, select, button, a, summary, label, option, [contenteditable='true'], [role], [tabindex]")) {
      return true;
    }
    const role = el.getAttribute("role");
    if (role && ["button", "link", "menuitem", "tab", "checkbox", "radio", "switch", "combobox", "listbox", "option", "textbox"].includes(role)) return true;
    try {
      return typeof el.onclick === "function" || getComputedStyle(el).cursor === "pointer";
    } catch (_) {
      return false;
    }
  }

  function candidateFromEvent(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
    for (const node of path) {
      if (isSelectable(node)) return node;
    }
    return null;
  }

  function cssString(value) {
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ");
  }

  function isUnique(selector, element) {
    try {
      const matches = document.querySelectorAll(selector);
      return matches.length === 1 && matches[0] === element;
    } catch (_) { return false; }
  }

  function buildSelector(el) {
    if (el.id) {
      const byId = `#${CSS.escape(el.id)}`;
      if (isUnique(byId, el)) return byId;
    }

    const tag = el.tagName.toLowerCase();
    for (const attr of ["data-testid", "name", "aria-label", "placeholder", "title"]) {
      const value = el.getAttribute(attr);
      if (!value) continue;
      const selector = `${tag}[${attr}="${cssString(value)}"]`;
      if (isUnique(selector, el)) return selector;
    }

    const parts = [];
    let node = el;
    while (node && node.nodeType === Node.ELEMENT_NODE && node !== document.documentElement) {
      let part = node.tagName.toLowerCase();
      if (node.id) {
        part = `#${CSS.escape(node.id)}`;
        parts.unshift(part);
        break;
      }
      const parent = node.parentElement;
      if (parent) {
        const sameTag = [...parent.children].filter((child) => child.tagName === node.tagName);
        if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      const selector = parts.join(" > ");
      if (isUnique(selector, el)) return selector;
      node = parent;
    }
    return parts.join(" > ");
  }

  function describe(el) {
    const rect = el.getBoundingClientRect();
    const text = (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 120);
    return {
      tagName: el.tagName.toLowerCase(),
      id: el.id || "",
      name: el.getAttribute("name") || "",
      type: el.getAttribute("type") || "",
      role: el.getAttribute("role") || "",
      placeholder: el.getAttribute("placeholder") || "",
      ariaLabel: el.getAttribute("aria-label") || "",
      title: el.getAttribute("title") || "",
      testId: el.getAttribute("data-testid") || "",
      className: typeof el.className === "string" ? el.className.slice(0, 180) : "",
      text,
      href: el instanceof HTMLAnchorElement ? el.href : "",
      contentEditable: !!el.isContentEditable,
      editable: isEditable(el),
      selector: buildSelector(el),
      pageUrl: location.href,
      pageTitle: document.title,
      domain: location.hostname,
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }
    };
  }

  function ensureTooltip() {
    if (tooltip && tooltip.isConnected) return tooltip;
    tooltip = document.createElement("div");
    tooltip.className = TOOLTIP;
    tooltip.setAttribute("aria-hidden", "true");
    (document.body || document.documentElement).appendChild(tooltip);
    return tooltip;
  }

  function showTooltip(el, label) {
    const tip = ensureTooltip();
    const rect = el.getBoundingClientRect();
    tip.textContent = label;
    tip.style.left = `${Math.max(6, Math.min(window.innerWidth - 350, rect.left))}px`;
    tip.style.top = `${Math.max(6, rect.top - 27)}px`;
  }

  function clearHover() {
    if (hovered) hovered.classList.remove(HOVER);
    hovered = null;
    if (tooltip) tooltip.remove();
    tooltip = null;
  }

  function onPointerMove(event) {
    if (!pickerActive) return;
    const el = candidateFromEvent(event);
    if (el === hovered) return;
    clearHover();
    if (!el) return;
    hovered = el;
    hovered.classList.add(HOVER);
    const info = describe(el);
    showTooltip(el, `${info.tagName}${info.id ? "#" + info.id : ""}${info.role ? " [role=" + info.role + "]" : ""}`);
  }

  function stopPicker() {
    pickerActive = false;
    clearHover();
    document.removeEventListener("pointermove", onPointerMove, true);
    document.removeEventListener("click", onPick, true);
    document.removeEventListener("keydown", onKeyDown, true);
  }

  function onKeyDown(event) {
    if (event.key === "Escape" && pickerActive) {
      stopPicker();
      send("VE_PICKER_CANCELLED");
    }
  }

  function onPick(event) {
    if (!pickerActive) return;
    const el = candidateFromEvent(event);
    if (!el) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    stopPicker();
    setSelected(el);
    send("VE_ELEMENT_SELECTED", { info: describe(el) });
  }

  function setSelected(el) {
    if (selected) selected.classList.remove(SELECTED);
    selected = el;
    if (selected) {
      selected.classList.add(SELECTED);
      selected.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      showTooltip(selected, `已锁定 · ${describe(selected).tagName}`);
      if (observer) observer.disconnect();
      observer = new MutationObserver(() => {
        if (!selected || !selected.isConnected) {
          if (observer) observer.disconnect();
          send("VE_TARGET_STATUS", { connected: false, message: "目标元素已从页面移除，请重新选择。" });
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } else {
      if (observer) observer.disconnect();
      if (tooltip) tooltip.remove();
      tooltip = null;
    }
  }

  function restoreSelector(selector) {
    let el = null;
    try { el = document.querySelector(selector); } catch (_) {}
    if (!el) return { ok: false, error: "当前页面找不到该定位器对应的元素。" };
    setSelected(el);
    return { ok: true, info: describe(el) };
  }

  function fillSelected(value, mode) {
    if (!selected || !selected.isConnected) return { ok: false, error: "目标元素不存在，请重新选择。" };
    if (!isEditable(selected)) return { ok: false, error: "当前元素不是可编辑输入区域。" };
    const el = selected;
    const text = String(value ?? "");
    el.focus();

    if (el.isContentEditable || el.getAttribute("role") === "textbox") {
      const current = el.innerText || el.textContent || "";
      el.textContent = mode === "append" && current ? `${current.replace(/\s*$/, "")}\n${text}` : (mode === "append" ? text : text);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    } else {
      const current = el.value || "";
      const next = mode === "append" && current ? `${current.replace(/\s*$/, "")}\n${text}` : text;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, next);
      else el.value = next;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, message: "内容已写入并触发 input/change 事件。" };
  }

  function clickSelected() {
    if (!selected || !selected.isConnected) return { ok: false, error: "目标元素不存在，请重新选择。" };
    selected.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    selected.click();
    return { ok: true, message: "已向目标元素调用 click()。网站可能仍会要求真实用户手势或二次确认。" };
  }

  function highlightSelected() {
    if (!selected || !selected.isConnected) return { ok: false, error: "目标元素不存在，请重新选择。" };
    selected.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    selected.classList.add(SELECTED);
    showTooltip(selected, `已锁定 · ${describe(selected).tagName}`);
    return { ok: true, info: describe(selected) };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== "string" || !message.type.startsWith("VE_")) return;

    if (message.type === "VE_START_PICKER") {
      stopPicker();
      pickerActive = true;
      document.addEventListener("pointermove", onPointerMove, true);
      document.addEventListener("click", onPick, true);
      document.addEventListener("keydown", onKeyDown, true);
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "VE_RESTORE_SELECTOR") {
      sendResponse(restoreSelector(String(message.selector || "")));
      return;
    }
    if (message.type === "VE_HIGHLIGHT") {
      sendResponse(highlightSelected());
      return;
    }
    if (message.type === "VE_FILL") {
      sendResponse(fillSelected(message.value, message.mode === "append" ? "append" : "replace"));
      return;
    }
    if (message.type === "VE_CLICK") {
      sendResponse(clickSelected());
      return;
    }
    if (message.type === "VE_CLEAR") {
      setSelected(null);
      sendResponse({ ok: true });
      return;
    }
    if (message.type === "VE_CHECK_SELECTOR") {
      let el = null;
      try { el = document.querySelector(String(message.selector || "")); }
      catch (_) {
        sendResponse({ ok: false, exists: false, passed: false, error: "CSS 定位器格式无效。" });
        return;
      }
      if (!el) {
        sendResponse({ ok: true, exists: false, visible: false, enabled: false, passed: false, text: "" });
        return;
      }
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const visible = !!(rect.width || rect.height) && style.display !== "none" &&
        style.visibility !== "hidden" && Number(style.opacity) !== 0;
      const enabled = !el.disabled && el.getAttribute("aria-disabled") !== "true";
      const text = String(el.value ?? el.innerText ?? el.textContent ?? "").trim();
      const mode = message.mode || "visible";
      const expected = String(message.expected ?? "");
      const passed = mode === "exists" ? true
        : mode === "enabled" ? enabled
        : mode === "text" ? text.includes(expected)
        : visible;
      sendResponse({ ok: true, exists: true, visible, enabled, passed, text: text.slice(0, 500) });
      return;
    }
    if (message.type === "VE_WAIT_FOR_SELECTOR") {
      const selector = String(message.selector || "");
      const timeoutMs = Math.max(100, Math.min(120000, Number(message.timeoutMs) || 10000));
      let finished = false;
      let waitObserver = null;
      let waitTimer = null;
      let pollTimer = null;

      const finish = (result) => {
        if (finished) return;
        finished = true;
        if (waitObserver) waitObserver.disconnect();
        if (waitTimer) clearTimeout(waitTimer);
        if (pollTimer) clearInterval(pollTimer);
        if (result.ok && result.element) {
          setSelected(result.element);
          result.info = describe(result.element);
          delete result.element;
        }
        sendResponse(result);
      };

      const check = () => {
        let el = null;
        try { el = document.querySelector(selector); }
        catch (_) {
          finish({ ok: false, error: "CSS 定位器格式无效。" });
          return;
        }
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const visible = !!(rect.width || rect.height) && style.display !== "none" &&
          style.visibility !== "hidden" && Number(style.opacity) !== 0;
        if (message.visible !== false && !visible) return;
        finish({ ok: true, element: el });
      };

      waitObserver = new MutationObserver(check);
      waitObserver.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden", "disabled"]
      });
      pollTimer = setInterval(check, 120);
      waitTimer = setTimeout(() => finish({
        ok: false,
        error: `等待元素超时（${timeoutMs}ms）：${selector}`
      }), timeoutMs);
      check();
      return true;
    }
    if (message.type === "VE_VERIFY") {
      if (!selected || !selected.isConnected) {
        sendResponse({ ok: false, passed: false, error: "目标元素不存在或已失效。" });
        return;
      }
      const rect = selected.getBoundingClientRect();
      const style = getComputedStyle(selected);
      const visible = !!(rect.width || rect.height) && style.display !== "none" &&
        style.visibility !== "hidden" && Number(style.opacity) !== 0;
      const enabled = !selected.disabled && selected.getAttribute("aria-disabled") !== "true";
      const actualText = String(selected.value ?? selected.innerText ?? selected.textContent ?? "").trim();
      const mode = message.mode || "visible";
      let passed = false;
      if (mode === "text") passed = actualText.includes(String(message.expected ?? ""));
      else if (mode === "enabled") passed = enabled;
      else passed = visible;
      sendResponse({
        ok: true,
        passed,
        visible,
        enabled,
        actualText: actualText.slice(0, 300),
        message: passed ? "验证通过。" : "验证未通过。"
      });
      return;
    }
    if (message.type === "VE_INSPECT") {
      sendResponse(selected && selected.isConnected ? { ok: true, info: describe(selected) } : { ok: false, error: "尚未选择元素。" });
    }
  });
})();