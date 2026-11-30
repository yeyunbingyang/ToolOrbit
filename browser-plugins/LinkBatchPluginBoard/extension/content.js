(() => {
  if (window.__linkBatchContentReady) return;
  window.__linkBatchContentReady = true;

  let selectedElement = null;
  let pickerActive = false;
  let hoveredElement = null;
  const outlineClass = "__link_batch_picker_outline__";

  const style = document.createElement("style");
  style.textContent = `
    .${outlineClass} {
      outline: 3px solid #5368e8 !important;
      outline-offset: 2px !important;
      cursor: crosshair !important;
      box-shadow: 0 0 0 5px rgba(83,104,232,.18) !important;
    }
  `;
  (document.documentElement || document.head).appendChild(style);

  function isEligible(element) {
    if (!(element instanceof HTMLElement)) return false;
    if (element.matches("input, textarea")) {
      const type = (element.getAttribute("type") || "text").toLowerCase();
      return !["button", "submit", "reset", "checkbox", "radio", "file", "hidden", "image"].includes(type)
        && !element.disabled && !element.readOnly;
    }
    return element.isContentEditable || element.getAttribute("role") === "textbox";
  }

  function findTarget(element) {
    if (!(element instanceof Element)) return null;
    const candidate = element.closest('input, textarea, [contenteditable="true"], [role="textbox"]');
    return isEligible(candidate) ? candidate : null;
  }

  function describe(element) {
    const tag = element.tagName.toLowerCase();
    const placeholder = element.getAttribute("placeholder");
    const name = element.getAttribute("name");
    const id = element.id;
    const parts = [tag];
    if (id) parts.push(`#${id}`);
    if (name) parts.push(`[name="${name}"]`);
    if (placeholder) parts.push(`placeholder="${placeholder.slice(0, 50)}"`);
    return parts.join(" ");
  }

  function clearHover() {
    if (hoveredElement) hoveredElement.classList.remove(outlineClass);
    hoveredElement = null;
  }

  function onMove(event) {
    if (!pickerActive) return;
    const candidate = findTarget(event.target);
    if (candidate === hoveredElement) return;
    clearHover();
    if (candidate) {
      hoveredElement = candidate;
      hoveredElement.classList.add(outlineClass);
    }
  }

  function onPick(event) {
    if (!pickerActive) return;
    const candidate = findTarget(event.target);
    if (!candidate) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    selectedElement = candidate;
    pickerActive = false;
    clearHover();
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onPick, true);
    chrome.runtime.sendMessage({
      type: "LINK_BATCH_TARGET_SELECTED",
      description: describe(candidate)
    });
    candidate.focus({ preventScroll: true });
  }

  function startPicker() {
    pickerActive = true;
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onPick, true);
    return { ok: true };
  }

  function setValueNative(element, value) {
    const prototype = element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
  }

  function pasteText(text, mode) {
    if (!selectedElement || !selectedElement.isConnected || !isEligible(selectedElement)) {
      return { ok: false, error: "请重新选择网页输入框。" };
    }

    const element = selectedElement;
    element.focus();

    if (element.isContentEditable || element.getAttribute("role") === "textbox") {
      if (mode === "replace") {
        element.textContent = text;
      } else {
        const current = element.innerText || element.textContent || "";
        element.textContent = current ? `${current.replace(/\\s*$/, "")}\\n${text}` : text;
      }
      element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true };
    }

    const current = element.value || "";
    const nextValue = mode === "append"
      ? (current ? `${current.replace(/\\s*$/, "")}\\n${text}` : text)
      : text;

    setValueNative(element, nextValue);
    element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "LINK_BATCH_START_PICKER") {
      sendResponse(startPicker());
      return;
    }
    if (message?.type === "LINK_BATCH_PASTE") {
      sendResponse(pasteText(String(message.text ?? ""), message.mode === "append" ? "append" : "replace"));
      return;
    }
    if (message?.type === "LINK_BATCH_CANCEL_PICKER") {
      pickerActive = false;
      clearHover();
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onPick, true);
      sendResponse({ ok: true });
    }
  });
})();