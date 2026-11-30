import { card, actions, button, statusLine, setStatus, setFact, fact, note, el, activeTab, pageOrigin } from "./ui-kit.js";

/** 侧栏子插件调用后台的统一入口。后台把错误放在 error 字段返回。 */
async function call(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (result?.error) throw new Error(result.error);
  return result;
}

/** 注入页面脚本前先取得站点授权；已授权时 Chrome 直接返回 true，不再弹窗。 */
async function requestOrigin(origin) {
  return chrome.permissions.request({ origins: [origin + "/*"] });
}

function buildPanel() {
  let serviceBase = null;

  const serviceStatus = statusLine();
  const serviceFact = fact("服务地址", "未连接");
  const openConsole = button("打开采集工作台", async () => {
    if (!serviceBase) throw new Error("请先检测本机采集服务。");
    await chrome.tabs.create({ url: serviceBase + "/" });
  }, "secondary", (error) => setStatus(serviceStatus, error.message, true));
  openConsole.disabled = true;
  const probeButton = button("检测服务", async () => {
    setStatus(serviceStatus, "正在检测本机服务……");
    await probe();
  }, "secondary", (error) => setStatus(serviceStatus, error.message, true));

  const pageFact = fact("当前页面", "读取中……");
  const pageStatus = statusLine();
  const markButton = button("在此页标记链接", async () => {
    setStatus(pageStatus, "");
    const tab = await activeTab();
    const url = pageOrigin(tab);
    if (!url) throw new Error("请先切换到普通 HTTP(S) 网页。");
    setStatus(pageStatus, "等待网站授权……");
    if (!(await requestOrigin(url.origin))) throw new Error("未获得当前网站访问授权，无法标记链接。");
    setStatus(pageStatus, "正在打开标记面板……");
    await call({ scope: "capture", action: "inject", tabId: tab.id });
    setStatus(pageStatus, "标记面板已在当前标签页打开，点一个样本链接即可批量勾选。");
  }, "primary", (error) => setStatus(pageStatus, error.message, true));

  const taskLink = el("a", {
    class: "si-task-link hidden", target: "_blank", rel: "noopener noreferrer", text: "查看采集任务 →"
  });
  const taskStatus = statusLine();

  const panel = el("div", {},
    card({ title: "本机采集服务", note: "扩展把确认后的链接交给本机 ToolOrbit 采集队列。" },
      serviceStatus, serviceFact, actions(probeButton, openConsole)
    ),
    card({ title: "当前标签页", note: "在目标原网页打开后，从侧栏发起标记。" },
      pageFact, pageStatus, actions(markButton)
    ),
    card({ title: "最近一次提交", note: "提交成功后可直接打开采集工作台查看进度。" },
      taskStatus, taskLink
    ),
    card({ title: "扩展身份", note: "采集服务按扩展来源校验提交请求。换用其他加载方式时，把下方 ID 追加到 WEBSITE_CAPTURE_EXTENSION_IDS。" },
      el("code", { class: "si-code", text: chrome.runtime.id }),
      note("主扩展已内置固定 ID，按本文档加载无需额外配置。")
    )
  );

  async function probe() {
    const { base } = await call({ scope: "capture", action: "probe" });
    serviceBase = base || null;
    setFact(serviceFact, base ? base.replace("http://", "") : "未连接");
    openConsole.disabled = !base;
    setStatus(serviceStatus, base
      ? "已连接本机采集服务。"
      : "没有找到采集服务，请从 ToolOrbit 启动「网页采集」。", !base);
  }

  async function refreshTab() {
    try {
      const tab = await activeTab();
      setFact(pageFact, tab.url || tab.title || "不可读取");
    } catch (error) {
      setFact(pageFact, "不可读取");
      setStatus(pageStatus, error.message, true);
    }
  }

  probe().catch((error) => setStatus(serviceStatus, error.message, true));
  void refreshTab();

  return { panel, taskLink, taskStatus };
}

export default {
  builtin: true,
  id: "website-capture",
  name: "网页采集",
  version: "1.0.0",
  description: "在原网页选择需要采集的链接，确认后发送到本机 ToolOrbit 采集队列。",
  icon: "⛏",
  category: "content",
  capabilities: ["tabs", "scripting", "active-tab", "storage", "optional-host-permissions"],
  async onActivate(context) {
    const view = buildPanel();
    context.ui.setTitle("网页采集", "在原网页勾选相似链接，确认后交给本机采集队列。");
    context.ui.mount(view.panel);

    // 提交发生在页面脚本里，后台广播后才在侧栏显示任务入口。
    const onMessage = (message) => {
      if (message?.type !== "capture-submitted" || !message.task) return;
      view.taskLink.href = message.task;
      view.taskLink.classList.remove("hidden");
      setStatus(view.taskStatus, "已提交到本机采集队列。");
    };
    chrome.runtime.onMessage.addListener(onMessage);
    context.lifecycle.onDispose(() => chrome.runtime.onMessage.removeListener(onMessage));
  },
  async onDeactivate(context) {
    context.ui.clear();
  }
};
