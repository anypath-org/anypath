import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  combine,
  manifest,
  packageName,
  seed,
  selected,
  targets,
  verify,
} from "./update-release.mjs";

const v = "1.0.10";
assert.deepEqual(
  targets.map((t) => packageName(t, v)),
  [
    "AnyPath_1.0.10_x64-setup.exe",
    "AnyPath-1.0.10-Windows-arm64.exe",
    "AnyPath-1.0.10-macOS-x64.app.tar.gz",
    "AnyPath-1.0.10-macOS-arm64.app.tar.gz",
    "AnyPath-1.0.10-Linux-x64.AppImage",
    "AnyPath-1.0.10-Linux-arm64.AppImage",
    "AnyPath-1.0.10-Android-arm64.apk",
  ],
);
// The client computes the same names and keys.
const client = readFileSync("web/src-tauri/update-source/src/lib.rs", "utf8");
for (const t of targets) assert(client.includes('"' + t + '"'), t);
for (const n of targets.slice(1).map((t) => packageName(t, "")))
  assert(client.includes('"' + n.slice("AnyPath--".length) + '"'), n);

const all = Object.fromEntries(targets.map((t) => [t, "sig-" + t]));
const stable = manifest(v, all);
assert.equal(stable.version, v);
assert.deepEqual(Object.keys(stable.platforms), targets);
assert.equal(
  stable.platforms["darwin-aarch64"].url,
  "https://releases.anypath.org/updates/windows/AnyPath-1.0.10-macOS-arm64.app.tar.gz",
);
assert.equal(
  stable.platforms["android-aarch64"].signature,
  "sig-android-aarch64",
);
const promoted = manifest(v, all, "beta");
assert.equal(
  promoted.platforms["linux-x86_64-appimage"].url,
  "https://releases.anypath.org/updates/windows-beta/AnyPath-1.0.10-Linux-x64.AppImage",
);
assert.equal(
  manifest("1.0.10-beta.2", all).platforms["windows-aarch64"].url,
  "https://releases.anypath.org/updates/windows-beta/AnyPath-1.0.10-beta.2-Windows-arm64.exe",
);
assert.deepEqual(Object.keys(manifest(v, "x").platforms), ["windows-x86_64"]);
assert.throws(() => manifest("1.0.10-beta.1", all, "stable"));
assert.throws(() => manifest(v, { "ios-aarch64": "x" }));

// Platforms are released on their own.
assert.deepEqual(selected(""), targets);
assert.deepEqual(selected("darwin-aarch64  darwin-x86_64"), [
  "darwin-x86_64",
  "darwin-aarch64",
]);
assert.throws(() => selected("macos"));
const each = seed(stable);
assert.deepEqual(Object.keys(each), targets);
assert.deepEqual(
  each["darwin-aarch64"],
  manifest(v, { "darwin-aarch64": all["darwin-aarch64"] }),
);
// A platform the channel never released still gets a manifest, so its
// clients read "no newer version" instead of a 404.
const windowsOnly = seed(manifest(v, "x"));
assert.deepEqual(Object.keys(windowsOnly), targets);
assert.deepEqual(windowsOnly["darwin-aarch64"], { version: v, platforms: {} });
assert.equal(combine(windowsOnly), null);
// The combined manifest only moves once every platform shares a version.
assert.deepEqual(combine(each), stable);
const ahead = {
  ...each,
  "darwin-aarch64": manifest("1.0.11", { "darwin-aarch64": "s" }),
};
assert.equal(combine(ahead), null);
const { "android-aarch64": _, ...missing } = each;
assert.equal(combine(missing), null);
assert.equal(combine({}), null);

// Throwaway key; the same fixture is used by the update-source crate tests.
const key =
  "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDI3RENCNUFGOTE2NUZCRjUKUldUMSsyV1JyN1hjSjF1Qk9veGRsUXRjL2ZBUXoyLzVETk9JM0ptR0h1K0RjZWk2cWZVb010UDEK";
const sig =
  "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVUMSsyV1JyN1hjSitIQ05ONjMyWlFqdnFvYUVoaWVHa1FDVmVGZHdmc3NaczVQWmFHL0ZWWFFNRnp0a3loc2hSeWdscER2RjU5bkpGZXRJUEJacGdKMWc3azBXQ3ExL2dVPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk3MjM3Mjc5CWZpbGU6cGtnLmJpbgl2ZXJzaW9uOjEuMi4zCnloK3RqbzRld08vNmNBbmZqNkdtV2pMYVhWcUlMZFdaRmR4bHhzSlFRUVlpN0VKdElJUmxuekd6MnE0eUMxREg0M3MxZGh6anlrNG4yaUVXWUYyakFBPT0K";
const payload = Buffer.from("anypath-test-payload\n");
verify(payload, sig, "1.2.3", key);
assert.throws(() => verify(payload, sig, "1.2.4", key));
assert.throws(() => verify(Buffer.from("tampered\n"), sig, "1.2.3", key));
assert.throws(() => verify(payload, sig, "1.2.3"));
console.log("更新清单、安装包名称与签名校验通过");
