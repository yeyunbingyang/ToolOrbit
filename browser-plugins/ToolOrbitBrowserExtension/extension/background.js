import { probeCaptureService, collectSelection, openCapturePicker } from "./core/capture-service.js";
import { createReadingService } from "./core/reading-service.js";
import { supjavState, enableSupjavAuto, disableSupjavAuto, applySupjavFilter } from "./core/supjav-service.js";

const reading = createReadingService({ chromeApi: chrome });

// 原帖连看页面脚本沿用自己的消息格式，按动作名路由到连看服务。
const READING_ACTIONS = new Set(["open", "view", "move", "source", "mark-state", "save"]);

/** 向所有扩展页面广播事件。侧栏未打开时没有接收方，忽略投递失败。 */
function broadcast(payload) {
  return chrome.runtime.sendMessage(payload).catch(() => {});
}

/** 侧栏子插件通过 scope + action 调用，避免和页面脚本的消息格式混淆。 */
async function handleScoped(message) {
  const { scope, action } = message;
  if (scope === "capture") {
    if (action === "probe") return { base: await probeCaptureService() };
    if (action === "inject") return openCapturePicker(chrome, message.tabId);
  }
  if (scope === "reading") {
    if (action === "status") return reading.status();
    if (action === "restore") return reading.restoreLast();
    if (action === "panel-state") return reading.panelState();
    if (action === "enable-panel") return reading.enablePanel();
    if (action === "disable-panel") return reading.disablePanel();
    if (action === "connect-script") return reading.ensureConnectScript();
  }
  if (scope === "supjav") {
    if (action === "state") return supjavState(chrome);
    if (action === "enable-auto") return enableSupjavAuto(chrome);
    if (action === "disable-auto") return disableSupjavAuto(chrome);
    if (action === "apply") return applySupjavFilter(chrome, message.tabId);
  }
  throw new Error(`不支持的操作：${scope}/${action}`);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message || typeof message !== "object") return false;

  if (typeof message.scope === "string") {
    handleScoped(message).then(reply, (error) => reply({ error: error?.message || String(error) }));
    return true;
  }

  // 网页采集标记面板提交：交给本机服务，再把任务地址回传给侧栏。
  if (message.type === "collect") {
    collectSelection(message, sender).then(async (result) => {
      reply(result);
      await broadcast({ type: "capture-submitted", task: result.task, tabId: sender.tab?.id ?? null });
    }, (error) => reply({ error: error?.message || String(error) }));
    return true;
  }

  if (READING_ACTIONS.has(message.action)) {
    reading.serial(message, sender).then(reply, (error) => reply({ error: error?.message || String(error) }));
    return true;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void reading.forgetTab(tabId);
});

async function prepareIntegrations() {
  try {
    await reading.ensureConnectScript();
  } catch (error) {
    console.warn("原帖连看连接脚本注册失败：", error);
  }
}

// Service Worker 每次启动都核对一次注册，扩展「重新加载」后也能立即恢复。
void prepareIntegrations();

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.warn("Side panel behavior could not be configured:", error);
  }
  await prepareIntegrations();
});

chrome.runtime.onStartup.addListener(async () => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (error) {
    console.warn("Side panel behavior could not be configured:", error);
  }
  await prepareIntegrations();
});
