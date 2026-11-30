import { card, actions, button, statusLine, setStatus, setFact, fact, note, el, activeTab } from "./ui-kit.js";
import { isSupjavCastPage, SUPJAV_ORIGINS, SUPJAV_TAG } from "../../core/supjav-service.js";

async function call(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (result?.error) throw new Error(result.error);
  return result;
}

function buildPanel() {
  const pageFact = fact("当前页面", "读取中……");
  const pageStatus = statusLine();
  const applyButton = button("应用到当前页", async () => {
    const tab = await activeTab();
    if (!isSupjavCastPage(tab.url)) throw new Error("当前页不是 SupJav 演员作品分页，过滤脚本不会生效。");
    setStatus(pageStatus, "等待站点授权……");
    if (!(await chrome.permissions.request({ origins: SUPJAV_ORIGINS }))) {
      throw new Error("未获得站点授权，无法注入过滤脚本。");
    }
    setStatus(pageStatus, "正在应用过滤……");
    await call({ scope: "supjav", action: "apply", tabId: tab.id });
    setStatus(pageStatus, "已应用，页面右下角可切换过滤状态。");
  }, "primary", (error) => setStatus(pageStatus, error.message, true));

  const permissionFact = fact("站点授权", "未授权");
  const autoFact = fact("自动过滤", "未开启");
  const autoStatus = statusLine();

  const enableAuto = button("开启自动过滤", async () => {
    setStatus(autoStatus, "等待站点授权……");
    if (!(await chrome.permissions.request({ origins: SUPJAV_ORIGINS }))) {
      throw new Error("未获得站点授权，无法开启自动过滤。");
    }
    await call({ scope: "supjav", action: "enable-auto" });
    const state = await refresh();
    setStatus(autoStatus, "已开启，打开演员分页即自动过滤。");
    return { disabled: state.auto };
  }, "secondary", (error) => setStatus(autoStatus, error.message, true));

  const disableAuto = button("关闭自动过滤", async () => {
    await call({ scope: "supjav", action: "disable-auto" });
    const state = await refresh();
    setStatus(autoStatus, "已关闭，页面不再自动注入过滤脚本。");
    return { disabled: !state.auto };
  }, "secondary", (error) => setStatus(autoStatus, error.message, true));

  const panel = el("div", {},
    card({ title: "当前页面", note: "只对 /ja/category/cast/ 下的演员作品分页生效。" },
      pageFact, pageStatus, actions(applyButton)
    ),
    card({ title: "自动过滤", note: "开启后每次打开演员分页都会自动隐藏不符合标签的作品。" },
      permissionFact, autoFact, autoStatus, actions(enableAuto, disableAuto)
    ),
    card({ title: "过滤规则", note: "" },
      note(`保留标题包含 ${SUPJAV_TAG} 的作品，其余隐藏。`),
      note("页面右下角的按钮可临时切换，选择会记在站点本地存储里。"),
      note("规则取自 hv-SupJav 原有浏览器扩展，判定条件未改动。")
    )
  );

  async function refresh() {
    const state = await call({ scope: "supjav", action: "state" });
    setFact(permissionFact, state.permitted ? "已授权" : "未授权");
    setFact(autoFact, state.auto ? "已开启" : "未开启");
    enableAuto.disabled = Boolean(state.auto);
    disableAuto.disabled = !state.auto;
    return state;
  }

  async function refreshTab() {
    try {
      const tab = await activeTab();
      setFact(pageFact, isSupjavCastPage(tab.url) ? "演员作品分页" : (tab.url || "不可读取"));
    } catch (error) {
      setFact(pageFact, "不可读取");
      setStatus(pageStatus, error.message, true);
    }
  }

  refresh().catch((error) => setStatus(autoStatus, error.message, true));
  void refreshTab();

  return { panel };
}

export default {
  builtin: true,
  id: "supjav-filter",
  name: "SupJav 标签过滤",
  version: "1.0.0",
  description: "在演员作品列表中按指定标签筛选内容，隐藏不符合条件的条目。",
  icon: "⛃",
  category: "content",
  capabilities: ["tabs", "scripting", "optional-host-permissions"],
  async onActivate(context) {
    const view = buildPanel();
    context.ui.setTitle("SupJav 标签过滤", "在演员分页隐藏标题不含 [モザイク破壊] 的作品。");
    context.ui.mount(view.panel);
  },
  async onDeactivate(context) {
    context.ui.clear();
  }
};
