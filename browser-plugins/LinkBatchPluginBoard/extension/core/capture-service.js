/**
 * 网页采集本机服务对接。
 * 端口探测顺序与 archive-WebsiteCapture 的登记保持一致：首选 28717，再并行尝试备用池。
 */
export const CAPTURE_PRIMARY_PORT = 28717;
export const CAPTURE_FALLBACK_PORTS = Array.from({ length: 20 }, (_, index) => 28780 + index);
export const CAPTURE_PORTS = [CAPTURE_PRIMARY_PORT, ...CAPTURE_FALLBACK_PORTS];

const COLLECT_PATH = "/api/extension/collect";
const SERVICE_ID = "archive-website-capture";

/** 单个端口上的采集服务健康检查。返回可用的服务基地址，否则返回 null。 */
async function serviceAt(port, fetchImpl, timeout) {
  const base = "http://127.0.0.1:" + port;
  try {
    const response = await fetchImpl(base + "/api/health", {
      credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(timeout)
    });
    if (!response.ok) return null;
    const health = await response.json();
    if (health?.id === SERVICE_ID && health.extension === true && health.navigationDirectory === true) return base;
  } catch {
    // 当前端口没有可用的采集服务，继续尝试下一个端口。
  }
  return null;
}

/**
 * 查找已启动且支持扩展提交的采集服务。
 * 首选端口命中后立即返回，未命中才并行探测备用端口，避免串行等待。
 */
export async function probeCaptureService({ fetchImpl = fetch, timeout = 850 } = {}) {
  const primary = await serviceAt(CAPTURE_PRIMARY_PORT, fetchImpl, timeout);
  if (primary) return primary;
  const fallback = await Promise.all(CAPTURE_FALLBACK_PORTS.map((port) => serviceAt(port, fetchImpl, timeout)));
  return fallback.find(Boolean) ?? null;
}

/** 只允许从普通网页的主文档提交，避免子框架或特殊页面混入采集队列。 */
function pageFromSender(sender) {
  if (!sender?.tab || sender.frameId !== 0 || typeof sender.url !== "string") {
    throw new Error("请从普通 HTTP(S) 网页发起采集。");
  }
  let page;
  try {
    page = new URL(sender.url);
  } catch {
    throw new Error("请从普通 HTTP(S) 网页发起采集。");
  }
  if (!["http:", "https:"].includes(page.protocol)) throw new Error("请从普通 HTTP(S) 网页发起采集。");
  return page;
}

/**
 * 把页面脚本确认的链接清单交给本机采集队列。
 * 返回值中的 task 是采集工作台的完整地址，可直接在侧栏打开。
 */
export async function collectSelection(message, sender, { fetchImpl = fetch, probe = probeCaptureService, timeout = 7000 } = {}) {
  const page = pageFromSender(sender);
  const base = await probe({ fetchImpl });
  if (!base) throw new Error("找不到支持扩展的本机服务。请启动或重启 ToolOrbit 网页采集后重试。");

  let response;
  try {
    response = await fetchImpl(base + COLLECT_PATH, {
      method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(timeout),
      headers: { "content-type": "application/json", "x-website-capture": "1" },
      body: JSON.stringify({
        page: page.origin,
        requestId: message?.requestId,
        urls: message?.urls,
        navigation: message?.navigation
      })
    });
  } catch {
    throw new Error("未收到本机服务响应，可以重试提交。");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.id !== message?.requestId) throw new Error(result?.error || "本机服务未接受采集请求。");
  return { task: base + "/?job=" + result.id, base };
}

/**
 * 在当前标签页打开标记面板。
 * 目录脚本必须先于标记脚本注入，标记脚本依赖它读取原网页导航。
 */
export async function openCapturePicker(chromeApi, tabId) {
  const target = { tabId: Number(tabId) };
  await chromeApi.scripting.executeScript({ target, files: ["content/capture-navigation.js"] });
  await chromeApi.scripting.executeScript({ target, files: ["content/capture-picker.js"] });
  return { ok: true };
}
