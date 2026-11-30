/**
 * SupJav 演员分页标签过滤。
 * 保留原扩展的两条路径：自动在演员分页生效，或从侧栏手动应用到当前页。
 */
export const SUPJAV_SCRIPT_ID = "supjav-tag-filter";
export const SUPJAV_MATCHES = [
  "https://supjav.com/ja/category/cast/*",
  "https://www.supjav.com/ja/category/cast/*"
];
export const SUPJAV_ORIGINS = ["https://supjav.com/*", "https://www.supjav.com/*"];
export const SUPJAV_TAG = "[モザイク破壊]";

const PAGE_PATTERN = /^https:\/\/(?:www\.)?supjav\.com\/ja\/category\/cast\//;

/** 只对演员作品分页启用过滤，其他 SupJav 页面保持不变。 */
export function isSupjavCastPage(url) {
  return typeof url === "string" && PAGE_PATTERN.test(url);
}

async function registered(chromeApi) {
  if (!chromeApi.scripting?.getRegisteredContentScripts) return false;
  const scripts = await chromeApi.scripting.getRegisteredContentScripts();
  return scripts.some((script) => script.id === SUPJAV_SCRIPT_ID);
}

export async function supjavState(chromeApi) {
  const permitted = chromeApi.permissions?.contains
    ? await chromeApi.permissions.contains({ origins: SUPJAV_ORIGINS })
    : false;
  return { auto: await registered(chromeApi), permitted };
}

/** 注册站点内容脚本，让演员分页打开即过滤。调用方需先取得站点授权。 */
export async function enableSupjavAuto(chromeApi) {
  if (!(await registered(chromeApi))) {
    await chromeApi.scripting.registerContentScripts([{
      id: SUPJAV_SCRIPT_ID,
      matches: SUPJAV_MATCHES,
      css: ["content/supjav-filter.css"],
      js: ["content/supjav-filter.js"],
      runAt: "document_idle",
      persistAcrossSessions: true
    }]);
  }
  return supjavState(chromeApi);
}

export async function disableSupjavAuto(chromeApi) {
  if (await registered(chromeApi)) {
    await chromeApi.scripting.unregisterContentScripts({ ids: [SUPJAV_SCRIPT_ID] });
  }
  return supjavState(chromeApi);
}

/** 手动应用到当前标签页。重复应用先移除旧样式，避免样式表叠加。 */
export async function applySupjavFilter(chromeApi, tabId) {
  const target = { tabId: Number(tabId) };
  try {
    await chromeApi.scripting.removeCSS({ target, files: ["content/supjav-filter.css"] });
  } catch {
    // 首次应用时没有已注入样式，忽略移除失败。
  }
  await chromeApi.scripting.insertCSS({ target, files: ["content/supjav-filter.css"] });
  await chromeApi.scripting.executeScript({ target, files: ["content/supjav-filter.js"] });
  return { ok: true };
}
