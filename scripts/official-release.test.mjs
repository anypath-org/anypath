import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { manifest } from "./windows-release.mjs";
const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const app = json("web/src-tauri/tauri.conf.json");
const win = json("web/src-tauri/tauri.windows.conf.json");
const root = "https://releases.anypath.org/updates/windows/community/";
assert.deepEqual(win.plugins.updater.endpoints, [root + "latest.json"]);
assert(win.plugins.updater.requireSignedVersion && win.plugins.updater.pubkey);
assert.equal(app.identifier, "org.anypath.community");
assert.equal(app.productName, "AnyPath Community");
assert.equal(win.mainBinaryName, "AnyPathCommunity");
assert.equal(
  manifest(app.version, "test").platforms["windows-x86_64"].url,
  root + "AnyPath_" + app.version + "_x64-setup.exe",
);
for (const name of ["frame", "updates", "network", "shortcuts"]) {
  assert.equal(
    json("web/src-tauri/capabilities/windows-" + name + ".json").remote,
    undefined,
  );
}
assert(!read("web/src/platform/local.tsx").includes("releases.anypath.org"));
assert(read("web/src/updates.tsx").includes(root + "AnyPath-setup.exe"));
assert(
  !read("web/src-tauri/src/update-notice.js").includes("releases.anypath.org"),
);
console.log("官方更新源、社区版身份和本地权限通过");
