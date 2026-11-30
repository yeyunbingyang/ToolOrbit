async function mountReadingPanel() {
  const send = (payload) => chrome.runtime.sendMessage(payload);
  const view = await send({ action: "view" });
  if (!view?.item) return;

  const host = document.createElement("aside");
  const root = host.attachShadow({ mode: "closed" });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host{position:fixed;z-index:2147483647;top:16px;right:16px;max-width:calc(100vw - 32px)}
    section{padding:12px;background:#172032;color:#f5f7fb;border:1px solid #546881;border-radius:10px;
      box-shadow:0 6px 24px #0005;font:14px/1.4 system-ui,sans-serif;max-width:340px}
    header{display:flex;justify-content:space-between;gap:12px;font-weight:650}
    p{margin:7px 0;overflow-wrap:anywhere}
    .buttons{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
    button{font:inherit;padding:5px 8px;color:inherit;background:#293951;border:1px solid #657b98;border-radius:5px;cursor:pointer}
    button[aria-pressed=true]{background:#b8efd5;color:#102119}
    button:disabled{opacity:.5;cursor:default}
    button:focus-visible{outline:2px solid #a3d6ff;outline-offset:2px}
    kbd{margin-inline-start:5px;font:11px/1 monospace;opacity:.8}
    @media(max-width:440px){:host{top:8px;right:8px;max-width:calc(100vw - 16px)}section{padding:8px}}
  `);
  root.adoptedStyleSheets = [style];
  const panel = document.createElement("section");
  panel.setAttribute("aria-label", "原帖连看");
  const heading = document.createElement("header");
  const title = document.createElement("p");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const nav = document.createElement("div");
  const marks = document.createElement("div");
  nav.className = marks.className = "buttons";
  heading.textContent = (view.item.subject.startsWith("work:") ? "作品连看" : "帖子连看") + " · " + (view.index + 1) + " / " + view.total;
  title.textContent = view.item.title || "帖子 " + view.item.tids[view.source];
  panel.append(heading, title, nav, marks, status);
  root.append(panel);
  document.documentElement.append(host);

  let state;
  let busy = false;
  const shortcuts = new Map();
  function button(parent, text, callback, shortcut) {
    const node = document.createElement("button");
    node.type = "button";
    node.textContent = text;
    if (shortcut) {
      const hint = document.createElement("kbd");
      hint.textContent = shortcut.toUpperCase();
      hint.setAttribute("aria-hidden", "true");
      node.append(hint);
      node.setAttribute("aria-keyshortcuts", shortcut.toUpperCase());
      shortcuts.set(shortcut, { node, callback });
    }
    node.addEventListener("click", (event) => { if (event.isTrusted) callback(); });
    parent.append(node);
    return node;
  }
  async function act(action, payload = {}) {
    if (busy) return;
    busy = true;
    status.textContent = "";
    try {
      const result = await send({ action, index: view.index, source: view.source, ...payload });
      if (!result || result.error) throw new Error(result?.error || "当前页面已离开连看队列。");
      if (action === "save" || action === "mark-state") {
        state = result;
        for (const [node, active] of [[flag, state.marked], [like, state.reaction === "like"], [dislike, state.reaction === "dislike"]]) {
          node.disabled = false;
          node.setAttribute("aria-pressed", String(active));
        }
        status.textContent = action === "save" ? "已同步到本机档案" : "";
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
    }
  }
  const previous = button(nav, "上一条", () => act("move", { delta: -1 }), "k");
  const next = button(nav, "下一条", () => act("move", { delta: 1 }), "j");
  const waitingForForum = !document.querySelector("#thread_subject") &&
    Boolean(document.querySelector("#challenge-form, #cf-challenge-running, [id^=cf-chl-]"));
  previous.disabled = waitingForForum || view.index === 0;
  next.disabled = waitingForForum || view.index + 1 === view.total;
  if (view.item.tids.length > 1 && !waitingForForum) {
    button(nav, "切换来源 " + (view.source + 1) + "/" + view.item.tids.length, () => act("source"), "s");
  }
  const flag = button(marks, "标记", () => act("save", { ...state, marked: !state.marked }), "m");
  const like = button(marks, "喜欢", () => act("save", { ...state, reaction: state.reaction === "like" ? "" : "like" }), "l");
  const dislike = button(marks, "不喜欢", () => act("save", { ...state, reaction: state.reaction === "dislike" ? "" : "dislike" }), "d");
  for (const node of [flag, like, dislike]) node.disabled = true;
  if (!waitingForForum) button(marks, "同步状态", () => act("mark-state"));
  document.addEventListener("keydown", (event) => {
    if (!event.isTrusted || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || event.composedPath().some((node) =>
          node instanceof HTMLElement && (node.isContentEditable || node.matches("input, textarea, select, [role=textbox]")))) return;
    const shortcut = shortcuts.get(event.key.toLowerCase());
    if (shortcut && !shortcut.node.disabled && !busy) {
      event.preventDefault();
      shortcut.callback();
    }
  });
  if (waitingForForum) {
    status.textContent = "请在当前标签页完成站点验证。";
    return;
  }
  await act("mark-state");
}

mountReadingPanel().catch(() => {});

