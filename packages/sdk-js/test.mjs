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
