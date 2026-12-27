// Verify a release through the same origin and path restrictions as the client:
// the manifest of every selected platform (TARGETS, default all), its package
// and signature, and the combined manifest once all platforms carry the version.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  channelRoot,
  manifest,
  packageName,
  selected,
  sha256,
  targets,
  verify,
} from "./update-release.mjs";
import { channel } from "./release-version.mjs";
const { version } = JSON.parse(readFileSync("package.json"));
const tag = process.argv[2];
assert.equal(tag, "v" + version, "版本标签不一致");
const chosen = selected();
const full = chosen.length === targets.length;
const x64 = packageName("windows-x86_64", version);
async function get(base, path) {
  const response = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  });
  assert.equal(response.status, 200, base + path);
  return Buffer.from(await response.arrayBuffer());
}
// Returns the verified packages of the targets at this version, by file name.
async function check(dir, wanted) {
  const base = channelRoot(dir);
  const files = new Map(),
    signatures = {},
    raw = {};
  for (const target of wanted) {
    const published = JSON.parse(await get(base, target + ".json"));
    assert.equal(published.version, version, dir + " " + target);
    const name = packageName(target, version);
    raw[target] = await get(base, name + ".sig");
    signatures[target] = raw[target].toString().trim();
    assert.deepEqual(
      published,
      manifest(version, { [target]: signatures[target] }, dir),
    );
    const data = await get(base, name);
    verify(data, signatures[target], version);
    files.set(name, data);
    console.log(dir, target, "OK");
  }
  return { files, signatures, signature: raw["windows-x86_64"] };
}
const own = channel(version);
const { files, signatures, signature } = await check(own, chosen);
if (full) {
  const feed = await get(channelRoot(own), "latest.json");
  assert.deepEqual(JSON.parse(feed), manifest(version, signatures, own));
  const installer = files.get(x64);
  const checksum = await get(channelRoot(own), x64 + ".sha256");
  assert.equal(checksum.toString().trim(), sha256(installer) + "  " + x64);
  const out = "bin/verified/" + version;
  mkdirSync(out, { recursive: true });
  for (const [path, data] of [
    [x64, installer],
    [x64 + ".sig", signature],
    [x64 + ".sha256", checksum],
    ["latest.json", feed],
  ])
    writeFileSync(out + "/" + path, data);
} else {
  const combined = JSON.parse(await get(channelRoot(own), "latest.json"));
  console.log("合并清单为", combined.version + "，仅校验", chosen.join(" "));
}
console.log("AnyPath 更新清单、签名与摘要已验证", tag);
