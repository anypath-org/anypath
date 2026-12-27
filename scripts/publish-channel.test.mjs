// Publishes made-up releases into a temporary directory: each channel only
// gets its own versions, and a stable release needs a beta of the same code.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { packageName } from "./update-release.mjs";
import { agentName, agentTargets } from "./agent-release.mjs";

const tmp = mkdtempSync(join(tmpdir(), "anypath-publish-"));
const repo = join(tmp, "repo"),
  root = join(tmp, "updates"),
  clients = join(tmp, "clients");
const server = createServer((req, res) => {
  const file = join(root, req.url);
  if (!existsSync(file)) return res.writeHead(404).end();
  res.end(readFileSync(file));
});
try {
  for (const file of [
    "scripts",
    "package.json",
    "web/package.json",
    "web/src-tauri/tauri.conf.json",
    "web/src-tauri/tauri.windows.conf.json",
    "web/src-tauri/Cargo.toml",
    "web/src-tauri/Cargo.lock",
  ])
    cpSync(file, join(repo, file), { recursive: true });
  mkdirSync(root);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const env = {
    ...process.env,
    ANYPATH_UPDATES_ROOT: root,
    ANYPATH_UPDATES_URL: "http://127.0.0.1:" + server.address().port,
    ANYPATH_CLIENTS_ROOT: clients,
    SUDO: "",
    TARGETS: "darwin-aarch64 windows-x86_64",
  };
  const run = (cmd, ...args) =>
    execFileSync(cmd, args, { cwd: repo, encoding: "utf8", stdio: "pipe" });
  // Asynchronous, since the server above answers the script.
  const script = (...args) =>
    new Promise((done) => {
      const p = spawn("bash", args, { cwd: repo, env });
      let text = "";
      p.stdout.on("data", (d) => (text += d));
      p.stderr.on("data", (d) => (text += d));
      p.on("close", (code) => done({ code, text }));
    });
  const updates = () => script("scripts/publish-updates.sh");
  const agent = () => script("scripts/agent-release.sh", "publish");

  const key = join(tmp, "key");
  run("minisign", "-G", "-W", "-s", key, "-p", key + ".pub");
  const conf = join(repo, "web/src-tauri/tauri.windows.conf.json");
  const win = JSON.parse(readFileSync(conf));
  win.plugins.updater.pubkey = readFileSync(key + ".pub").toString("base64");
  writeFileSync(conf, JSON.stringify(win, null, 2));
  writeFileSync(join(repo, ".gitignore"), "bin/\n");
  run("git", "init", "-q");
  const commit = () => {
    run("git", "add", "-A");
    run(
      "git",
      ...["-c", "user.name=test", "-c", "user.email=test@example.org"],
      ...["commit", "-q", "--no-verify", "--allow-empty", "-m", "test"],
    );
  };
  const write = (file, text) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  };
  // Sets the version, commits it and puts signed packages in place.
  const release = (version) => {
    const pkg = JSON.parse(readFileSync(join(repo, "package.json")));
    write("package.json", JSON.stringify({ ...pkg, version }, null, 2) + "\n");
    run("node", "scripts/version.mjs", "--write");
    commit();
    const sign = (dir, name) => {
      const file = join(repo, dir, name);
      write(join(dir, name), name);
      run("minisign", "-S", "-s", key, "-m", file, "-t", "version:" + version);
      writeFileSync(
        file + ".sig",
        readFileSync(file + ".minisig").toString("base64"),
      );
      rmSync(file + ".minisig");
    };
    const packages = "bin/updates/" + version;
    for (const t of env.TARGETS.split(" "))
      sign(packages, packageName(t, version));
    write(packages + `/AnyPath_${version}_x64-setup.exe.sha256`, "sum");
    // The manifests that sign-updates.sh writes.
    execFileSync("node", ["scripts/update-release.mjs", packages], {
      cwd: repo,
      env,
      stdio: "pipe",
    });
    const programs = "bin/agent-releases/" + version;
    for (const t of Object.keys(agentTargets))
      sign(programs, agentName(t, version));
    write(programs + "/SHA256SUMS.txt", "sums");
  };
  const at = (dir, name) => {
    const file = join(root, dir, name + ".json");
    return existsSync(file) ? JSON.parse(readFileSync(file)).version : null;
  };
  const names = ["darwin-aarch64", "windows-x86_64", "agent-linux-x86_64"];
  const all = (dir) => names.map((n) => at(dir, n));
  const ok = async (f) => {
    const r = await f();
    assert.equal(r.code, 0, r.text);
  };
  const refused = async (f, reason) => {
    const r = await f();
    assert.notEqual(r.code, 0, r.text);
    assert.match(r.text, reason);
  };
  const both = async (check, ...args) => {
    await check(updates, ...args);
    await check(agent, ...args);
  };

  // No beta yet: nothing is published.
  release("2.0.0");
  await both(refused, /请先发布 2\.0\.0 的测试版/);
  assert.deepEqual(all("windows"), [null, null, null]);

  release("2.0.0-beta.1");
  await both(ok);
  assert.deepEqual(all("windows-beta"), Array(3).fill("2.0.0-beta.1"));
  assert.deepEqual(all("windows"), [null, null, null]);

  // Different code asks for another beta.
  write("web/src/app.ts", "changed");
  release("2.0.0");
  await both(refused, /代码与 2\.0\.0-beta\.1 不同.*web\/src\/app\.ts/);
  // So does a dependency next to the version number.
  release("2.0.0-beta.2");
  await both(ok);
  const cargo = "web/src-tauri/Cargo.toml";
  const before = readFileSync(join(repo, cargo), "utf8");
  write(cargo, before + "\n# dependency\n");
  release("2.0.0");
  await both(refused, /Cargo\.toml/);

  // Only the version and documents changed: the stable channel moves alone.
  const current = readFileSync(join(repo, cargo), "utf8");
  write(cargo, current.replace("\n# dependency\n", ""));
  write("docs/notes.md", "notes");
  release("2.0.0");
  await both(ok);
  assert.deepEqual(all("windows"), Array(3).fill("2.0.0"));
  assert.deepEqual(all("windows-beta"), Array(3).fill("2.0.0-beta.2"));
  assert(
    !readdirSync(join(root, "windows-beta")).some((f) =>
      /2\.0\.0[-_.]?(x64|mac|linux|Win)/.test(f),
    ),
  );

  // Once stable, that version gets no more betas.
  release("2.0.0-beta.3");
  await both(refused, /正式版已是 2\.0\.0/);
  // One platform without its beta holds a stable release back.
  release("2.0.1-beta.1");
  env.TARGETS = "darwin-aarch64";
  await ok(updates);
  env.TARGETS = "darwin-aarch64 windows-x86_64";
  release("2.0.1");
  await refused(updates, /windows-x86_64：测试渠道为 2\.0\.0-beta\.2/);
  assert.equal(at("windows", "darwin-aarch64"), "2.0.0");
  // Testers already on a later version are not left behind.
  release("2.1.0-beta.1");
  await both(ok);
  release("2.0.1");
  await both(ok);
  assert.deepEqual(all("windows"), Array(3).fill("2.0.1"));
  assert.deepEqual(all("windows-beta"), Array(3).fill("2.1.0-beta.1"));
  console.log("两个渠道各自发布、先测试后正式通过");
} finally {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
