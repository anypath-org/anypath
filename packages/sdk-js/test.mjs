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
    permissions: ["storage"],
    view: "note",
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
assert(permit(one, "storage"));
assert(!permit({ ...one, enabled: false }, "storage"));
assert(!permit({ ...one, grants: [] }, "storage"));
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
]) {
  await assert.rejects(verify(pack({ ...m, ...changes }, k)));
}
console.log("SDK v1 signature, versions, rollback and permission tests passed");

const page = {
  ...m,
  apiVersion: 2,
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
console.log("v2 component, capability and publisher validation passed");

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
  assert.equal(item.manifest.apiVersion, 2);
  await assert.rejects(verify(pack(item.manifest, k)), /发布者/);
}
console.log("6 signed business packages verified");
