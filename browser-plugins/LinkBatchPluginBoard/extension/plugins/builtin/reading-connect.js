import { card, actions, button, statusLine, setStatus, setFact, fact, note, el } from "./ui-kit.js";

const FORUM_ORIGIN = "https://sehuatang.net/*";

async function call(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (result?.error) throw new Error(result.error);
  return result;
}

function buildPanel() {
  const sessionFact = fact("最近连看", "暂无记录");
  const sessionStatus = statusLine();
  const restoreButton = button("恢复上次连看", async () => {
    setStatus(sessionStatus, "正在打开上次的连看位置……");
    const result = await call({ scope: "reading", action: "restore" });
    setStatus(sessionStatus, result.reused ? "已在当前标签页恢复到上次位置。" : "已在新标签页恢复上次位置。");
  }, "primary", (error) => setStatus(sessionStatus, error.message, true));
  restoreButton.disabled = true;

  const permissionFact = fact("站点授权", "未授权");
  const scriptFact = fact("帖子面板", "未启用");
  const panelStatus = statusLine();

  const enableButton = button("启用论坛页面板", async () => {
    setStatus(panelStatus, "等待站点授权……");
    if (!(await chrome.permissions.request({ origins: [FORUM_ORIGIN] }))) {
      throw new Error("未获得站点授权，无法在帖子页显示面板。");
    }
    await call({ scope: "reading", action: "enable-panel" });
    const state = await refresh();
    setStatus(panelStatus, "已启用，打开花糖帖子页即可看到连看面板。");
    return { disabled: state.registered };
  }, "secondary", (error) => setStatus(panelStatus, error.message, true));

  const disableButton = button("停用", async () => {
    await call({ scope: "reading", action: "disable-panel" });
    const state = await refresh();
    setStatus(panelStatus, "已停用，帖子页不再注入面板。");
    return { disabled: !state.registered };
  }, "secondary", (error) => setStatus(panelStatus, error.message, true));

  const panel = el("div", {},
    card({ title: "本机档案连看", note: "连看队列由 archive-Sehuatang 的本机档案维护。" },
      sessionFact, sessionStatus, actions(restoreButton)
    ),
    card({ title: "论坛页面板", note: "在帖子页右上角显示上一条 / 下一条与阅读标记，站点授权只需一次。" },
      permissionFact, scriptFact, panelStatus, actions(enableButton, disableButton)
    ),
    card({ title: "使用方式", note: "" },
      note("1. 在本机档案里勾选帖子并发起连看。"),
      note("2. 档案会打开本机连接页，自动跳到队列中的第一篇原帖。"),
      note("3. 帖子页右上角面板可用 K / J 切换、M 标记、L 喜欢、D 不喜欢。"),
      note("4. 关闭标签页后该标签页的连看位置不再保留，需要从档案重新发起。")
    )
  );

  /** 读取连看记录与站点脚本状态，返回最新脚本状态供按钮判断。 */
  async function refresh() {
    const status = await call({ scope: "reading", action: "status" });
    setFact(sessionFact, status.paired ? `${status.index + 1} / ${status.total} · ${status.title}` : "暂无记录");
    restoreButton.disabled = !status.paired;

    const scriptState = await call({ scope: "reading", action: "panel-state" });
    setFact(permissionFact, scriptState.permitted ? "已授权" : "未授权");
    setFact(scriptFact, scriptState.registered ? "已启用" : "未启用");
    enableButton.disabled = Boolean(scriptState.registered);
    disableButton.disabled = !scriptState.registered;
    return scriptState;
  }

  refresh().catch((error) => setStatus(panelStatus, error.message, true));
  return { panel };
}

export default {
  builtin: true,
  id: "reading-connect",
  name: "论坛原帖连看",
  version: "1.0.0",
  description: "按阅读队列切换论坛原帖，并同步阅读进度与标记。",
  icon: "⇄",
  category: "content",
  capabilities: ["tabs", "scripting", "storage", "optional-host-permissions"],
  async onActivate(context) {
    const view = buildPanel();
    context.ui.setTitle("原帖连看", "按队列切换论坛原帖，并在帖子页同步阅读标记。");
    context.ui.mount(view.panel);
  },
  async onDeactivate(context) {
    context.ui.clear();
  }
};
