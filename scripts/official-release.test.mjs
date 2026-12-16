import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { manifest } from "./windows-release.mjs";
const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const app = json("web/src-tauri/tauri.conf.json");
const win = json("web/src-tauri/tauri.windows.conf.json");
const root = "https://releases.anypath.org/updates/windows/";
assert.deepEqual(win.plugins.updater.endpoints, [root + "latest.json"]);
assert(win.plugins.updater.requireSignedVersion && win.plugins.updater.pubkey);
assert.equal(app.identifier, "org.anypath.app");
assert.equal(app.productName, "AnyPath");
assert.equal(win.mainBinaryName, "AnyPath");
// The current version may be a beta, which is published from the beta directory.
const own = app.version.includes("-beta.")
  ? "https://releases.anypath.org/updates/windows-beta/"
  : root;
assert.equal(
  manifest(app.version, "test").platforms["windows-x86_64"].url,
  own + "AnyPath_" + app.version + "_x64-setup.exe",
);
const betaRoot = "https://releases.anypath.org/updates/windows-beta/";
assert.equal(
  manifest("1.0.10-beta.1", "test").platforms["windows-x86_64"].url,
  betaRoot + "AnyPath_1.0.10-beta.1_x64-setup.exe",
);
// A stable release is also offered from the beta directory.
assert.equal(
  manifest("1.0.10", "test", "beta").platforms["windows-x86_64"].url,
  betaRoot + "AnyPath_1.0.10_x64-setup.exe",
);
assert.throws(() => manifest("1.0.10-beta.1", "test", "stable"));
assert.throws(() => manifest("1.0.10-rc.1", "test"));
for (const name of ["windows-frame", "windows-network", "windows-shortcuts"]) {
  assert.equal(
    json("web/src-tauri/capabilities/" + name + ".json").remote,
    undefined,
  );
}
// Updates are available on every native platform, only to the bundled main window.
const updates = json("web/src-tauri/capabilities/updates.json");
assert.equal(updates.remote, undefined);
assert.equal(updates.local, true);
assert.deepEqual(updates.windows, ["main"]);
assert.deepEqual(updates.platforms, ["windows", "macOS", "linux", "android"]);
assert(!read("web/src/platform/local.tsx").includes("releases.anypath.org"));
// The fixed installer link comes from the feed; other platforms use the website.
assert(!read("web/src/updates.tsx").includes("releases.anypath.org"));
assert(read("web/src/updates.tsx").includes("https://anypath.org/#downloads"));
assert(
  !read("web/src-tauri/src/update-notice.js").includes("releases.anypath.org"),
);
// Official packages open the account space; the review source strips the address.
const accounts = 'export VITE_ACCOUNTS_URL="${VITE_ACCOUNTS_URL-https://space.anypath.org}"';
for (const file of ["scripts/package-client.sh", "scripts/windows-build.sh"]) {
  assert(read(file).includes(accounts), file);
}
assert(read("scripts/review.py").includes('"https://space.anypath.org"'));
// The app defines its own permissions, so Tauri rejects every command that no
// capability allows ("Command … not allowed by ACL"). Each registered command
// must be allowed to the bundled main window only.
import { readdirSync } from "node:fs";
const registered = new Set();
for (const block of read("web/src-tauri/src/lib.rs").matchAll(
  /generate_handler!\[([^\]]*)\]/g,
))
  for (const m of block[1].matchAll(/::([a-z_]+)\s*,?/g)) registered.add(m[1]);
assert(registered.has("node_join") && registered.has("workspace_request"));
const granted = new Map();
for (const file of readdirSync("web/src-tauri/permissions")) {
  const text = read("web/src-tauri/permissions/" + file);
  for (const m of text.matchAll(
    /identifier = "([^"]+)"[\s\S]*?commands\.allow = \[([^\]]*)\]/g,
  ))
    granted.set(
      m[1],
      [...m[2].matchAll(/"([a-z_]+)"/g)].map((c) => c[1]),
    );
}
const allowed = new Set();
for (const file of readdirSync("web/src-tauri/capabilities")) {
  const cap = json("web/src-tauri/capabilities/" + file);
  for (const id of cap.permissions) {
    if (!granted.has(id)) continue;
    assert.equal(cap.remote, undefined, file);
    assert.equal(cap.local, true, file);
    assert.deepEqual(cap.windows, ["main"], file);
    for (const c of granted.get(id)) allowed.add(c);
  }
}
assert.deepEqual(
  [...registered].filter((c) => !allowed.has(c)),
  [],
  "已注册但没有权限的命令",
);
console.log("官方更新源、应用身份和本地权限通过");
