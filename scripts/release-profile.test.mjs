import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const tmp = mkdtempSync(join(tmpdir(), "anypath-channel-"));
try {
  const { version } = JSON.parse(readFileSync("package.json"));
  const name = "anypath-" + version + "-review";
  execFileSync("unzip", ["-q", "bin/review/" + name + ".zip", "-d", tmp]);
  const cwd = join(tmp, name);
  const read = (path) => readFileSync(join(cwd, path), "utf8");
  const file = "web/src-tauri/tauri.windows.conf.json";
  const pub = join(tmp, "test.pub");
  writeFileSync(
    pub,
    Buffer.from("untrusted comment: test\nRW" + "A".repeat(54)).toString(
      "base64",
    ),
  );
  execFileSync(
    process.execPath,
    ["scripts/configure-release.mjs", "release.example.org", pub],
    { cwd },
  );
  const win = JSON.parse(read(file));
  const app = JSON.parse(read("web/src-tauri/tauri.conf.json"));
  assert.equal(app.identifier, "org.anypath.app");
  assert.equal(app.productName, "AnyPath");
  assert.equal(win.mainBinaryName, "AnyPath");
  assert.deepEqual(win.plugins.updater.endpoints, [
    "https://release.example.org/updates/windows/latest.json",
  ]);
  const publish = read("scripts/windows-publish.sh");
  assert.match(publish, /ANYPATH_UPDATES_ROOT:-\/var\/www\/anypath\/updates\}/);
  assert.match(
    publish,
    /ANYPATH_UPDATES_URL:-https:\/\/release\.example\.org\/updates\}/,
  );
  assert.match(publish, /publish windows-beta /);
  assert.equal(win.plugins.updater.requireSignedVersion, true);
  const source = JSON.parse(
    read("web/src-tauri/capabilities/update-source.json"),
  );
  assert.equal(source.remote, undefined);
  assert.deepEqual(source.windows, ["main"]);
  assert.ok(
    !read("web/src/platform/local.tsx").includes("release.example.org"),
  );
  assert.equal(
    JSON.parse(read("web/src-tauri/capabilities/windows-updates.json")).remote,
    undefined,
  );
  console.log("AnyPath release profile passed");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
