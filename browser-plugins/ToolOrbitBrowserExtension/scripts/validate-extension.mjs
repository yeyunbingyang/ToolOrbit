#!/usr/bin/env node
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const extensionDir = path.resolve(scriptDir, "../extension");
const manifestPath = path.join(extensionDir, "manifest.json");
const htmlPath = path.join(extensionDir, "sidepanel.html");
const cssPath = path.join(extensionDir, "sidepanel.css");
const jsPath = path.join(extensionDir, "sidepanel.js");
const failures = [];
const checks = [];

function check(label, callback) {
  try {
    callback();
    checks.push(label);
    console.log("PASS  " + label);
  } catch (error) {
    failures.push({ label, message: error.message });
    console.error("FAIL  " + label + ": " + error.message);
  }
}

function readRequired(filePath, label) {
  assert.ok(existsSync(filePath), label + " not found: " + path.relative(extensionDir, filePath));
  return readFileSync(filePath, "utf8");
}

function listFiles(root, current = root) {
  const entries = readdirSync(current, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const fullPath = path.join(current, entry.name);
    return entry.isDirectory() ? listFiles(root, fullPath) : [fullPath];
  });
}

function assertInsideExtension(resource, label) {
  const clean = decodeURIComponent(resource.split(/[?#]/, 1)[0]);
  if (!clean || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(clean)) return;

  const resolved = path.resolve(extensionDir, clean);
  const relative = path.relative(extensionDir, resolved);
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative),
    label + " escapes the extension directory: " + resource);
  assert.ok(existsSync(resolved), label + " references missing file: " + resource);
}

function assertManifestResource(resource, label, allFiles) {
  if (typeof resource !== "string" || !resource) return;
  if (!resource.includes("*")) {
    assertInsideExtension(resource, label);
    return;
  }

  const normalizedPattern = resource.replaceAll("\\", "/");
  const escaped = normalizedPattern
    .split("*")
    .map((part) => part.replace(/[|\\{}()[\]^$+?.]/g, "\\$&"))
    .join(".*");
  const matcher = new RegExp("^" + escaped + "$");
  const matches = allFiles.some((file) =>
    matcher.test(path.relative(extensionDir, file).split(path.sep).join("/"))
  );
  assert.ok(matches, label + " pattern matches no extension files: " + resource);
}

check("Manifest V3 and version metadata", () => {
  const parsed = JSON.parse(readRequired(manifestPath, "manifest.json"));
  assert.equal(parsed.manifest_version, 3);
  assert.match(parsed.version, /^\d+\.\d+\.\d+$/);
  assert.equal(parsed.name, "ToolOrbit 浏览器扩展");
});

const manifest = JSON.parse(readRequired(manifestPath, "manifest.json"));
const html = readRequired(htmlPath, "sidepanel.html");
const css = readRequired(cssPath, "sidepanel.css");
const js = readRequired(jsPath, "sidepanel.js");
const allFiles = listFiles(extensionDir);

check("Manifest-declared local resources", () => {
  const resources = [];
  if (manifest.background?.service_worker) resources.push(["background.service_worker", manifest.background.service_worker]);
  if (manifest.side_panel?.default_path) resources.push(["side_panel.default_path", manifest.side_panel.default_path]);
  if (manifest.action?.default_popup) resources.push(["action.default_popup", manifest.action.default_popup]);
  if (manifest.options_page) resources.push(["options_page", manifest.options_page]);
  if (manifest.options_ui?.page) resources.push(["options_ui.page", manifest.options_ui.page]);
  for (const [name, value] of Object.entries(manifest.icons || {})) resources.push(["icons." + name, value]);
  for (const [index, entry] of (manifest.content_scripts || []).entries()) {
    for (const value of entry.js || []) resources.push(["content_scripts[" + index + "].js", value]);
    for (const value of entry.css || []) resources.push(["content_scripts[" + index + "].css", value]);
  }
  for (const [index, entry] of (manifest.web_accessible_resources || []).entries()) {
    for (const value of entry.resources || []) resources.push(["web_accessible_resources[" + index + "]", value]);
  }
  for (const [index, entry] of (manifest.declarative_net_request?.rule_resources || []).entries()) {
    resources.push(["declarative_net_request.rule_resources[" + index + "]", entry.path]);
  }
  for (const [label, value] of resources) assertManifestResource(value, label, allFiles);
});

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
const idSet = new Set(ids);

check("Side-panel HTML IDs are unique", () => {
  assert.equal(ids.length, idSet.size, "duplicate HTML id attributes detected");
});

check("Core ToolOrbit views and controls exist", () => {
  const requiredIds = [
    "boardView", "boardOpenManager", "pluginCards", "pluginSearch",
    "pluginSearchClear", "pluginCategoryFilters", "moduleCount",
    "pluginSearchEmpty", "pluginSearchReset",
    "pluginManagerView", "pluginHostView", "browserView",
    "workflowView", "engineView"
  ];
  for (const id of requiredIds) assert.ok(idSet.has(id), "missing required element #" + id);
});

check("Static JavaScript element references resolve", () => {
  const referencedIds = [...js.matchAll(/\$\(["']([^"']+)["']\)/g)].map((match) => match[1]);
  const missing = [...new Set(referencedIds)].filter((id) => !idSet.has(id));
  assert.deepEqual(missing, [], "missing elements referenced by $(): " + missing.join(", "));
});

check("Side-panel HTML local resources exist", () => {
  const references = [...html.matchAll(/\b(?:src|href)=["']([^"']+)["']/gi)].map((match) => match[1]);
  for (const reference of references) assertInsideExtension(reference, "HTML");
});

check("CSS local URL assets exist", () => {
  const references = [...css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)]
    .map((match) => match[2].trim())
    .filter(Boolean);
  for (const reference of references) assertInsideExtension(reference, "CSS url()");
});

check("Revaprasetya button texture and two-layer feedback are wired", () => {
  assert.match(html, /id="boardOpenManager" class="primary-button is-featured"/);
  assert.match(html, /class="button-texture"/);
  assert.match(html, /class="button-flower"/);
  assert.match(css, /\.primary-button::before,\.primary-button::after/);
  assert.match(css, /overflow:visible!important/);
  assert.match(css, /@keyframes\s+toolorbit-button-ripple/);
  assert.match(css, /@keyframes\s+toolorbit-button-ripple-press/);
  assert.match(css, /opacity:\.2/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/i);
  assert.match(js, /PRIMARY_BUTTON_SELECTOR/);
  for (const event of ["pointerdown", "pointerup", "pointercancel", "pointerleave", "lostpointercapture", "keydown", "keyup", "animationend"]) {
    assert.ok(js.includes('"' + event + '"'), "missing button feedback event: " + event);
  }
});

check("No remote or inline JavaScript is embedded in side panel HTML", () => {
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=["']https?:\/\//i);
  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => !/\bsrc\s*=/.test(match[1]) && match[2].trim().length > 0);
  assert.equal(inlineScripts.length, 0, "inline JavaScript blocks are not allowed");
});

check("Hero call-to-action has a JavaScript event binding", () => {
  assert.match(js, /\$\(["']boardOpenManager["']\)\?\.addEventListener\(["']click["'],\s*openPluginManager\)/);
});


check("Board layout adapts to the available content width", () => {
  assert.match(css, /#boardView\s*\{[^}]*max-width:\s*1120px/s);
  assert.match(css, /container-name:\s*board/);
  assert.match(css, /@container\s+board\s*\(min-width:\s*820px\)/);
  assert.match(css, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /#boardView\s+\.plugin-card\.system-card\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/s);
  assert.match(html, /一个入口。<br><span>整合全部工具能力。<\/span>/);
  assert.doesNotMatch(html, /<div class="eyebrow">TOOLORBIT \/ 浏览器扩展生态<\/div>/);
});


check("Plugin board quick search and category filters are available", () => {
  assert.match(html, /id="pluginSearch"[^>]*type="search"/);
  assert.match(html, /data-plugin-filter="__all__"/);
  assert.match(html, /data-plugin-filter="system"/);
  assert.match(html, /data-plugin-filter="browser"/);
  assert.match(html, /data-plugin-filter="automation"/);
  assert.match(html, /data-plugin-filter="content"/);
  assert.match(html, /data-plugin-filter="tools"/);
  assert.match(html, /id="pluginSearchEmpty"/);
  assert.ok(js.includes("function applyPluginBoardFilters()"));
  assert.ok(js.includes('classList.toggle("is-searching", hasFilter)'));
  assert.ok(js.includes('classList.toggle("has-single-result", hasFilter && visible === 1)'));
  assert.ok(css.includes("#boardView.is-searching .board-hero"));
  assert.ok(css.includes("#boardView .plugin-grid.has-single-result"));
  assert.ok(js.includes('event.key.toLowerCase() === "k"'));
  assert.ok(js.includes('event.key === "/"'));
  assert.ok(css.includes("#boardView .module-search:focus-within"));
  assert.ok(css.includes("#boardView .plugin-card[hidden]"));
});

console.log("\n" + checks.length + " checks passed; " + failures.length + " failed.");
if (failures.length) process.exitCode = 1;
