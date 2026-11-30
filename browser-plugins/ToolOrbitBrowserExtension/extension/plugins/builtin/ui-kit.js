/** 侧栏子插件的界面拼装工具。只构建 DOM，不插入任何 HTML 字符串。 */

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (name === "class") node.className = value;
    else if (name === "text") node.textContent = value;
    else if (name === "dataset") Object.assign(node.dataset, value);
    else if (name.startsWith("on") && typeof value === "function") node.addEventListener(name.slice(2).toLowerCase(), value);
    else if (value === true) node.setAttribute(name, "");
    else node.setAttribute(name, String(value));
  }
  for (const child of children.flat()) if (child != null && child !== false) node.append(child);
  return node;
}

/** 统一的区块卡片，标题行沿用侧栏既有样式。 */
export function card({ title, note = "", badge = null } = {}, ...content) {
  return el("section", { class: "section-card" },
    el("div", { class: "section-title-row" },
      el("div", {},
        el("h2", { text: title }),
        note ? el("p", { text: note }) : null
      ),
      badge ? el("span", { class: "count-pill", text: badge }) : null
    ),
    ...content
  );
}

export function actions(...children) {
  return el("div", { class: "si-actions" }, ...children);
}

/**
 * 按钮自动处理异步点击：执行中禁用，避免重复提交。
 * 处理函数可返回 { disabled: true } 表示操作后仍应保持禁用（例如尚无可用服务）。
 * 第四个参数用于就地展示失败原因，避免错误只落在控制台。
 */
export function button(text, handler, kind = "secondary", onError = null) {
  const node = el("button", { type: "button", class: kind === "primary" ? "primary-button" : "secondary-button", text });
  node.addEventListener("click", async () => {
    if (node.disabled) return;
    node.disabled = true;
    let next = null;
    try {
      next = await handler(node);
    } catch (error) {
      if (onError) onError(error);
      else console.warn(text, error);
    } finally {
      node.disabled = next?.disabled === true;
    }
  });
  return node;
}

export function statusLine() {
  return el("p", { class: "si-status", role: "status" });
}

export function setStatus(node, text = "", isError = false) {
  if (!node) return;
  node.textContent = String(text || "");
  node.classList.toggle("is-error", Boolean(isError && text));
}

export function fact(label, value) {
  const text = value || "—";
  return el("div", { class: "si-fact" },
    el("span", { text: label }),
    el("strong", { text, title: text })
  );
}

/** 更新信息行的值，同时同步悬停提示，保证单行省略时仍可查看完整内容。 */
export function setFact(node, value) {
  const strong = node?.querySelector("strong");
  if (!strong) return;
  const text = value || "—";
  strong.textContent = text;
  strong.title = text;
}

export function note(text) {
  return el("p", { class: "si-note", text });
}

export function code(text) {
  return el("code", { class: "si-code", text });
}

/** 读取当前窗口的活动标签页，并按普通网页过滤。 */
export async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("没有可用的活动标签页。");
  return tab;
}

export function pageOrigin(tab) {
  try {
    const url = new URL(tab?.url || "");
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}
