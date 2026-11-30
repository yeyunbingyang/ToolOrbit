import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {
  parsePluginZip,
  validatePluginManifest,
  validateDependencyGraph,
  compareVersions,
  satisfiesVersion,
  createDeclarativePluginDefinition,
  PluginPackageManager
} from "../core/plugin-package-manager.js";
import { PluginRuntime } from "../core/plugin-runtime.js";

const archiveBytes = await fs.readFile(new URL("../examples/hello-declarative-plugin.zip", import.meta.url));
const file = {
  name: "hello-declarative-plugin.zip",
  size: archiveBytes.length,
  async arrayBuffer() {
    return archiveBytes.buffer.slice(archiveBytes.byteOffset, archiveBytes.byteOffset + archiveBytes.byteLength);
  }
};
const parsed = await parsePluginZip(file);
assert.equal(parsed.manifest.id, "hello-declarative");
assert.equal(parsed.manifest.version, "1.0.0");
assert.equal(validatePluginManifest(parsed.manifest).valid, true);
assert.equal(compareVersions("1.7.0", "1.6.0"), 1);
assert.equal(satisfiesVersion("1.2.0", ">=1.1.0"), true);
assert.equal(satisfiesVersion("1.2.0", "1.1.0"), false, "exact dependency range must be exact");
assert.equal(validateDependencyGraph([], parsed.manifest).valid, true);
const cyclic = validateDependencyGraph([
  { current: { manifest: { id: "plugin-a", dependencies: { "plugin-b": ">=1.0.0" } } } }
], {
  ...parsed.manifest,
  id: "plugin-b",
  dependencies: { "plugin-a": ">=1.0.0" }
});
assert.equal(cyclic.valid, false, "dependency cycles are rejected");

const unsafePathBytes = await fs.readFile(new URL("./fixtures/unsafe-path.zip", import.meta.url));
const unsafePathFile = {
  name: "unsafe-path.zip",
  size: unsafePathBytes.length,
  async arrayBuffer() {
    return unsafePathBytes.buffer.slice(unsafePathBytes.byteOffset, unsafePathBytes.byteOffset + unsafePathBytes.byteLength);
  }
};
await assert.rejects(() => parsePluginZip(unsafePathFile), /不安全路径|路径穿越/);

const executableBytes = await fs.readFile(new URL("./fixtures/executable-entry.zip", import.meta.url));
const executableFile = {
  name: "executable-entry.zip",
  size: executableBytes.length,
  async arrayBuffer() {
    return executableBytes.buffer.slice(executableBytes.byteOffset, executableBytes.byteOffset + executableBytes.byteLength);
  }
};
await assert.rejects(() => parsePluginZip(executableFile), /不支持的文件/);

const invalid = structuredClone(parsed.manifest);
invalid.capabilities.push("remote-code");
assert.equal(validatePluginManifest(invalid).valid, false, "unknown capabilities are rejected");
const executable = structuredClone(parsed.manifest);
executable.entry = "main.js";
assert.equal(validatePluginManifest(executable).valid, false, "executable manifest fields are rejected");

const definition = createDeclarativePluginDefinition(parsed.manifest);
assert.equal(definition.declarative, true);
assert.equal(definition.id, parsed.manifest.id);
assert.deepEqual(definition.dependencies, {});

const store = new Map();
const storage = {
  async get(key) { return { [key]: store.get(key) }; },
  async set(values) { for (const [key, value] of Object.entries(values)) store.set(key, value); }
};
const packages = new PluginPackageManager(storage);
const installed = await packages.install(parsed);
assert.equal(installed.current.manifest.version, "1.0.0");
assert.equal((await packages.list()).length, 1);

const updatedManifest = structuredClone(parsed.manifest);
updatedManifest.version = "1.1.0";
const updated = await packages.install({ ...parsed, manifest: updatedManifest });
assert.equal(updated.current.manifest.version, "1.1.0");
assert.equal(updated.history.length, 1);
const rolled = await packages.rollback(parsed.manifest.id);
assert.equal(rolled.current.manifest.version, "1.0.0");
assert.equal(rolled.history[0].manifest.version, "1.1.0");

const runtimeStore = new Map();
const runtimeStorage = {
  async get(key) { return { [key]: runtimeStore.get(key) }; },
  async set(values) { for (const [key, value] of Object.entries(values)) runtimeStore.set(key, value); },
  async remove(key) { runtimeStore.delete(key); }
};
const runtime = new PluginRuntime({ chromeApi: { storage: { local: runtimeStorage } } });
runtime.register({ id: "dependency-one", name: "Dependency One", version: "1.2.0" });
runtime.register({
  ...createDeclarativePluginDefinition(parsed.manifest),
  id: "package-test-plugin",
  name: "Package Test Plugin",
  dependencies: { "dependency-one": ">=1.0.0" },
  async onActivate() {}
});
await runtime.initialize();
await runtime.activate("package-test-plugin");
assert.equal(runtime.getPlugin("package-test-plugin").status, "active");
await runtime.replace({
  id: "package-test-plugin", name: "Package Test Plugin", version: "1.1.0",
  capabilities: [], async onActivate() {}
});
assert.equal(runtime.getPlugin("package-test-plugin").version, "1.1.0");
await runtime.unregister("package-test-plugin");
assert.equal(runtime.getPlugin("package-test-plugin"), null);

const dependencyRuntime = new PluginRuntime({ chromeApi: { storage: { local: runtimeStorage } } });
dependencyRuntime.register({ id: "dependency-old", name: "Dependency Old", version: "1.0.0" });
dependencyRuntime.register({
  id: "needs-new-dependency", name: "Needs New Dependency", version: "1.0.0",
  dependencies: { "dependency-old": ">=2.0.0" }
});
await dependencyRuntime.initialize();
await assert.rejects(() => dependencyRuntime.activate("needs-new-dependency"), /版本不匹配/);

dependencyRuntime.register({
  id: "needs-exact-dependency", name: "Needs Exact Dependency", version: "1.0.0",
  dependencies: { "dependency-old": "1.0.0" }
});
await dependencyRuntime.initialize();
await dependencyRuntime.activate("needs-exact-dependency");
await dependencyRuntime.deactivate("needs-exact-dependency", "test");

console.log("Plugin Package Manager V1.7 smoke test: PASS");
console.log("ZIP parsing + CRC · manifest validation · capability allowlist · version/dependency checks · install/update/rollback · runtime replace/unregister: PASS");
