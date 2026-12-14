import { strict as assert } from "node:assert";
import { names, channels, sums, validate } from "./client-release.mjs";
const version = "1.0.7";
const files = names(version).map((name) => ({
  name,
  size: 2000000,
  sha256: "a".repeat(64),
}));
const manifest = { version, date: "2026-12-14", files };
validate(manifest, version);
assert.equal(files.length, 9);
assert.equal(Object.keys(channels(manifest)).length, 7);
assert.equal(channels(manifest)["linux-arm64"].files.length, 2);
assert.deepEqual(
  channels(manifest)["windows-arm64"].files.map((f) => f.name),
  ["AnyPath-1.0.7-Windows-arm64.exe"],
);
assert.equal(sums(manifest).trim().split("\n").length, 9);
for (const invalid of [
  files.slice(1),
  files.concat(files[0]),
  files.map((f) => ({ ...f, name: "../bad" })),
  files.map((f) => ({ ...f, sha256: "x" })),
])
  assert.throws(() => validate({ ...manifest, files: invalid }, version));
assert.throws(() => validate(manifest, "1.0.6"));
console.log("跨平台清单、摘要和渠道隔离通过");
