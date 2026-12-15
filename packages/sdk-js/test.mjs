import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { pack } from "./sign.mjs";
import {
  verify,
  install,
  rollback,
  permit,
} from "../../web/src/platform/sdk.ts";
const key = () =>
  generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const k = key(),
  m = {
    apiVersion: 1,
    id: "org.example.demo",
    name: "测试",
    version: "1.0.0",
    description: "测试",
    permissions: ["records.summary"],
    view: "records",
  };
const first = pack(m, k),
  next = pack({ ...m, version: "1.0.1" }, k);
const one = install(await verify(first)),
  two = install(await verify(next), one);
assert.deepEqual(rollback(two).current, one.current);
assert.throws(() => install(one.current, two));
assert.throws(() => install(two.current, two));
const other = await verify(pack({ ...m, version: "1.0.2" }, key()));
assert.throws(() => install(other, two));
assert(permit(one, "records.summary"));
assert(!permit({ ...one, enabled: false }, "records.summary"));
assert(!permit({ ...one, grants: [] }, "records.summary"));
assert(!permit(one, "device.summary"));
await assert.rejects(verify({ ...first, payload: next.payload }));
for (const changes of [
  { apiVersion: 2 },
  { view: "script" },
  { id: "__proto__" },
  { version: "-1" },
  { permissions: ["shell"] },
  { permissions: [] },
  { script: "unexpected" },
  { view: "note", permissions: ["storage"] },
  { view: "counter", permissions: ["storage"] },
  { view: "calculator", permissions: [], wasm: "AA==" },
]) {
  await assert.rejects(verify(pack({ ...m, ...changes }, k)));
}
console.log("SDK v1 signature, versions, rollback and permission tests passed");

const page = {
  ...m,
  apiVersion: 1,
  view: "page",
  icon: "cloud",
  permissions: ["cloud.read", "download.start"],
  blocks: [
    {
      type: "files",
      source: "cloud",
      actions: ["download"],
      empty: "暂无文件",
      metric: "云端",
    },
  ],
};
assert.equal(
  (await verify(pack({ ...page, sidebar: false }, k))).manifest.sidebar,
  false,
);
await assert.rejects(verify(pack({ ...page, sidebar: "no" }, k)));
const legacyPage = pack({ ...page, apiVersion: 2 }, k);
const migrated = await verify(legacyPage);
assert.equal(migrated.manifest.apiVersion, 1);
assert.deepEqual(migrated.source, legacyPage);
const business = install(await verify(pack(page, k)));
assert(permit(business, "download.start"));
for (const patch of [
  { permissions: ["cloud.read"] },
  { permissions: [...page.permissions, "storage"] },
  { blocks: [{ ...page.blocks[0], url: "/api/login" }] },
  { blocks: [{ ...page.blocks[0], actions: ["invoke"] }] },
  { blocks: [{ ...page.blocks[0], source: "__proto__" }] },
  { icon: "constructor" },
  { blocks: [] },
  {
    blocks: [{ type: "records", limit: 101, empty: "暂无" }],
    permissions: ["records.read"],
  },
  { id: "org.anypath.business.cloud" },
  {
    blocks: [{ type: "shortcuts", from: "Ctrl+Alt+A", to: "Win+Shift+S" }],
    permissions: ["shortcuts.manage"],
  },
])
  await assert.rejects(verify(pack({ ...page, ...patch }, k)));
console.log("API 1 component, capability and publisher validation passed");

const { readFileSync } = await import("node:fs");
const catalog = JSON.parse(
  readFileSync(
    new URL("../../web/src/platform/business.json", import.meta.url),
  ),
);
const businessList = await Promise.all(catalog.map(verify));
assert.equal(businessList.length, 6);
assert.deepEqual(
  businessList.map((p) => p.manifest.id),
  ["cloud", "local", "tasks", "records", "sync", "shortcuts"].map(
    (s) => "org.anypath.business." + s,
  ),
);
for (const item of businessList) {
  assert.equal(item.manifest.apiVersion, 1);
  assert.equal(
    JSON.parse(Buffer.from(item.source.payload, "base64")).apiVersion,
    1,
  );
  await assert.rejects(verify(pack(item.manifest, k)), /发布者/);
}
console.log("6 signed business packages verified");

const matrix = {
  ...m,
  platforms: ["android", "windows"],
  architectures: ["arm64"],
  engines: { anypath: ">=1.0.6 <3.0.0" },
  changelog: "修复显示",
};
const compatible = await verify(pack(matrix, k));
const { incompatibility, latest, safeUpgrade } =
  await import("../../web/src/platform/sdk.ts");
const target = { platform: "android", arch: "arm64", version: "1.0.6" };
assert.equal(incompatibility(compatible.manifest, target), "");
for (const patch of [
  { platform: "web" },
  { arch: "x64" },
  { version: "1.0.5" },
  { version: "3.0.0" },
])
  assert(incompatibility(matrix, { ...target, ...patch }));
for (const patch of [
  { platforms: [] },
  { architectures: ["arm"] },
  { engines: { anypath: "invalid" } },
  { platforms: ["android", "android"] },
])
  await assert.rejects(verify(pack({ ...matrix, ...patch }, k)));
const future = await verify(
  pack({ ...matrix, version: "4.0.0", engines: { anypath: ">=2.0.0" } }, k),
);
assert.equal(
  latest([future, other, two.current, compatible], target, one)[0],
  two.current,
);
assert.equal(safeUpgrade({ ...one, grants: [] }, two.current), false);
const snapshot = install(two.current, { ...one, data: "升级前" });
assert.equal(rollback({ ...snapshot, data: "新格式" }).data, "升级前");

const script = {
  ...m,
  permissions: ["storage"],
  view: "script",
  html: '<button data-action="go">运行</button>',
  css: ".title {color: #007b70}",
  js: 'anypath.on("go",()=>anypath.render("ok"))',
  engines: { anypath: ">=1.0.7" },
};
assert.equal((await verify(pack(script, k))).manifest.view, "script");
for (const patch of [
  { js: "" },
  { js: "x".repeat(50000) },
  { apiVersion: 2 },
  { permissions: ["shortcuts.manage"] },
  { permissions: ["storage", "storage"] },
  { permissions: ["files.open"] },
  { permissions: ["__proto__"] },
  { view: "note" },
  { wasm: "AA==" },
  { url: "external" },
]) {
  await assert.rejects(verify(pack({ ...script, ...patch }, k)));
}
