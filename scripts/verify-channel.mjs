// Verify a release through the same origin and path restrictions as the client:
// every platform entry of the channel manifest, its package and signature.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  channelRoot,
  manifest,
  packageName,
  sha256,
  targets,
  verify,
} from "./update-release.mjs";
import { channel } from "./release-version.mjs";
const { version } = JSON.parse(readFileSync("package.json"));
const tag = process.argv[2];
assert.equal(tag, "v" + version, "版本标签不一致");
const x64 = packageName("windows-x86_64", version);
async function get(base, path) {
  const response = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  });
  assert.equal(response.status, 200, base + path);
  return Buffer.from(await response.arrayBuffer());
}
// Returns the verified packages, keyed by file name.
async function check(dir) {
  const base = channelRoot(dir);
  const feed = await get(base, "latest.json");
  const published = JSON.parse(feed);
  const raw = {};
  for (const target of targets)
    raw[target] = await get(base, packageName(target, version) + ".sig");
  const signatures = Object.fromEntries(
    targets.map((t) => [t, raw[t].toString().trim()]),
  );
  assert.deepEqual(published, manifest(version, signatures, dir));
  const files = new Map();
  for (const target of targets) {
    const name = packageName(target, version);
    const data = await get(base, name);
    verify(data, signatures[target], version);
    files.set(name, data);
    console.log(dir, target, "OK");
  }
  return { feed, files, signature: raw["windows-x86_64"] };
}
const own = channel(version);
const { feed, files, signature } = await check(own);
const installer = files.get(x64);
const checksum = await get(channelRoot(own), x64 + ".sha256");
assert.equal(checksum.toString().trim(), sha256(installer) + "  " + x64);
// A stable release must also be served unchanged from the beta channel,
// unless a newer beta already supersedes it there.
if (own === "stable") {
  const beta = JSON.parse(await get(channelRoot("beta"), "latest.json"));
  if (beta.version === version) {
    const promoted = await check("beta");
    for (const [name, data] of files)
      assert(promoted.files.get(name).equals(data), name);
  } else console.log("测试渠道已有更新的", beta.version);
}
const out = "bin/verified/" + version;
mkdirSync(out, { recursive: true });
for (const [path, data] of [
  [x64, installer],
  [x64 + ".sig", signature],
  [x64 + ".sha256", checksum],
  ["latest.json", feed],
])
  writeFileSync(out + "/" + path, data);
console.log("AnyPath 更新清单、签名与摘要已验证", tag);
