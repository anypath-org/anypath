// Verify a release through the same origin and path restrictions as the client.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { manifest, verify } from "./windows-release.mjs";
import { channel } from "./release-version.mjs";
const { version } = JSON.parse(readFileSync("package.json"));
const tag = process.argv[2];
assert.equal(tag, "v" + version, "版本标签不一致");
const name = "AnyPath_" + version + "_x64-setup.exe";
const updates = "https://releases.anypath.org/updates/";
const root =
  updates + (channel(version) === "beta" ? "windows-beta/" : "windows/");
async function get(path, base = root) {
  const response = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
}
const feed = await get("latest.json");
const signed = await get(name + ".sig");
const signature = signed.toString().trim();
assert.deepEqual(JSON.parse(feed), manifest(version, signature));
const installer = await get(name);
verify(installer, signature, version);
const checksum = await get(name + ".sha256");
assert.equal(
  checksum.toString().trim(),
  createHash("sha256").update(installer).digest("hex") + "  " + name,
);
// A stable release must also be served unchanged from the beta channel,
// unless a newer beta already supersedes it there.
if (channel(version) === "stable") {
  const beta = updates + "windows-beta/";
  const betaFeed = JSON.parse(await get("latest.json", beta));
  if (betaFeed.version === version) {
    assert.deepEqual(betaFeed, manifest(version, signature, "beta"));
    assert((await get(name, beta)).equals(installer));
  } else console.log("测试渠道已有更新的", betaFeed.version);
}
const out = "bin/verified/" + version;
mkdirSync(out, { recursive: true });
for (const [path, data] of [
  [name, installer],
  [name + ".sig", signed],
  [name + ".sha256", checksum],
  ["latest.json", feed],
])
  writeFileSync(out + "/" + path, data);
console.log("AnyPath feed, signature and checksum verified", tag);
