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
console.log("官方更新源、应用身份和本地权限通过");
