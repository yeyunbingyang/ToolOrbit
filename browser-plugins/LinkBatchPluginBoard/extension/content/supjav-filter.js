(() => {
  "use strict";

  const TAG = "[モザイク破壊]";
  const HIDDEN_CLASS = "supjav-mosaic-filter-hidden";
  const PANEL_ID = "supjav-mosaic-filter-panel";
  const STORAGE_KEY = "supjav-mosaic-filter-enabled";
  let enabled = readEnabled();
  let updateQueued = false;

  function readEnabled() {
    try {
      return localStorage.getItem(STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  }

  function saveEnabled() {
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      // 页面存储不可用时，当前分页仍可切换过滤状态。
    }
  }

  function getCards() {
    return [...document.querySelectorAll("div.post")];
  }

  function cardHasTag(card) {
    const titleLink = card.querySelector("h3 a[href]");
    const title = titleLink?.getAttribute("title") || titleLink?.textContent || "";
    return title.includes(TAG);
  }

  function ensurePanel() {
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;

    panel = document.createElement("aside");
    panel.id = PANEL_ID;
    panel.setAttribute("aria-label", "SupJav 作品标签过滤");

    const button = document.createElement("button");
    button.id = "supjav-mosaic-filter-toggle";
    button.type = "button";
    button.addEventListener("click", () => {
      enabled = !enabled;
      saveEnabled();
      updateCards();
    });

    const status = document.createElement("span");
    status.id = "supjav-mosaic-filter-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    panel.append(button, status);
    document.body.append(panel);
    return panel;
  }

  function updateCards() {
    const cards = getCards();
    let hidden = 0;
    for (const card of cards) {
      const shouldHide = enabled && !cardHasTag(card);
      card.classList.toggle(HIDDEN_CLASS, shouldHide);
      if (shouldHide) hidden += 1;
    }

    const panel = ensurePanel();
    panel.querySelector("#supjav-mosaic-filter-toggle").textContent = enabled
      ? "已开启过滤 · 点击显示全部"
      : "已关闭过滤 · 点击仅看指定标签";
    panel.querySelector("#supjav-mosaic-filter-toggle").setAttribute("aria-pressed", String(enabled));
    panel.querySelector("#supjav-mosaic-filter-status").textContent = cards.length
      ? `保留 ${cards.length - hidden} / ${cards.length} 部`
      : "未识别到作品卡片";
  }

  function queueUpdate() {
    if (updateQueued) return;
    updateQueued = true;
    requestAnimationFrame(() => {
      updateQueued = false;
      updateCards();
    });
  }

  updateCards();
  new MutationObserver(queueUpdate).observe(document.body, {
    childList: true,
    subtree: true,
  });
})();
