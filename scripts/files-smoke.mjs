// Smoke test of native plugins and device services (openspec file-plugins
// 7.1), run by scripts/local.sh smoke with ANYPATH_NATIVE_SMOKE=1:
//
//   SERVER_BIN=<server> TEST_EMAIL=… TEST_PASSWORD=… node scripts/files-smoke.mjs
//
// A second local server declares a device network backed by a simulated
// Headscale API, so devices publish services; the tunnel to the server is
// real. Two simulated devices log into the test account: device A installs
// the 文件服务 plugin (from the plugins repository, ANYPATH_PLUGINS,
// default ../plugins beside the main checkout, also from a worktree) and shares a read-write folder; device B uploads,
// downloads and deletes once through its own device proxy and
// once through the server relay of a web session. Without a reachable
// control server the proxy falls back to the server, so the direct path is
// covered by go test ./internal/mesh (testcontrol), not here.
//
// A third device runs the plugin too and syncs device A's share into a
// folder of its own (openspec files-sync 5.1): its program reaches device A
// through its own device program's outbound entry. Devices A and C also run
// the 端口转发 plugin (openspec forward-plugin 1.3): device C reaches a web
// site of device A through the space's server.
import { execFileSync, spawn } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readdirSync, utimesSync } from "node:fs";
import { createInterface } from "node:readline";
import { pack } from "../packages/sdk-js/sign.mjs";

// CI of the public repository cannot read the private plugins repository, so
// it opts out explicitly; a missing checkout stays an error everywhere else.
if (process.env.ANYPATH_PLUGINS === "skip") {
  console.log("files smoke: 已按 ANYPATH_PLUGINS=skip 跳过，未测试原生插件");
  process.exit(0);
}
const repo = resolve(import.meta.dirname, "..");
// A git worktree lives elsewhere, so ../plugins is also looked up beside the
// main checkout, the parent of the shared .git directory.
function findPlugins() {
  const near = join(repo, "..", "plugins");
  if (existsSync(near)) return near;
  try {
    const common = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    const main = join(dirname(common), "..", "plugins");
    if (existsSync(main)) return main;
  } catch {}
  return near;
}
const pluginsRepo = resolve(process.env.ANYPATH_PLUGINS || findPlugins());
const serverBin = process.env.SERVER_BIN;
const email = process.env.TEST_EMAIL;
const password = process.env.TEST_PASSWORD;
if (!serverBin || !email || !password)
  throw Error("需要 SERVER_BIN、TEST_EMAIL 与 TEST_PASSWORD");
if (!existsSync(join(pluginsRepo, "files-service", "main.go"))) {
  console.error(
    `files smoke: 未找到插件仓库 ${pluginsRepo}，设置 ANYPATH_PLUGINS 后重试`,
  );
  process.exit(1);
}
const target = {
  "linux-x64": "linux-x64",
  "linux-arm64": "linux-arm64",
  "darwin-x64": "macos-x64",
  "darwin-arm64": "macos-arm64",
}[`${process.platform}-${process.arch}`];
if (!target) throw Error("不支持的平台 " + process.platform);

const tmp = mkdtempSync(join(tmpdir(), "anypath-files-smoke-"));
const children = [];
const logs = [];
let failed = true;
process.on("exit", () => {
  for (const c of children) c.kill();
  if (failed) for (const l of logs) console.error(l.name + ":\n" + l.text);
  rmSync(tmp, { recursive: true, force: true });
});
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
function run(name, cmd, args, opts = {}) {
  const c = spawn(cmd, args, { ...opts, stdio: ["pipe", "pipe", "pipe"] });
  const log = { name, text: "" };
  logs.push(log);
  c.stderr.on("data", (d) => (log.text += d));
  children.push(c);
  return c;
}
async function until(what, fn, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    if (Date.now() > end) throw Error("等待超时：" + what);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// Test publisher: the agent of this smoke trusts it at link time.
const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const fingerprint = createHash("sha256")
  .update(createPublicKey(privateKey).export({ format: "der", type: "spki" }))
  .digest("hex");
const agent = join(tmp, "anypath-agent");
execFileSync(
  "go",
  [
    "build",
    "-ldflags",
    "-X anypath/internal/plugins.testPublisher=" + fingerprint,
    "-o",
    agent,
    "./cmd/agent",
  ],
  { cwd: repo, stdio: "inherit" },
);
// A plugin's manifest lives with its view in <name>, its program in
// <name>-service.
function plugin(name) {
  const program = join(tmp, name + "-" + target);
  execFileSync("go", ["build", "-o", program, "."], {
    cwd: join(pluginsRepo, name + "-service"),
    stdio: "inherit",
    env: { ...process.env, CGO_ENABLED: "0" },
  });
  const base = JSON.parse(
    readFileSync(join(pluginsRepo, name, "manifest.json"), "utf8"),
  );
  const bytes = readFileSync(program);
  const manifest = {
    ...base,
    html: "<!doctype html><title>smoke</title><p>smoke</p>",
    programs: {
      [target]: {
        url: `https://releases.anypath.org/plugins/${base.id}/${base.version}/${target}`,
        size: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
    },
  };
  const packageFile = join(tmp, name + ".json");
  writeFileSync(packageFile, JSON.stringify(pack(manifest, privateKey)));
  return { base, program, packageFile };
}
const files = plugin("files");
const forward = plugin("forward");
const { base } = files;

// Simulated Headscale API: enough for device login to join.
const hs = createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  const path = req.url.split("?")[0];
  if (req.method === "GET" && path === "/api/v1/user") res.end('{"users":[]}');
  else if (req.method === "POST" && path === "/api/v1/user")
    res.end('{"user":{"id":"1","name":"smoke"}}');
  else if (req.method === "GET" && path === "/api/v1/node")
    res.end('{"nodes":[]}');
  else if (req.method === "POST" && path === "/api/v1/preauthkey")
    res.end('{"preAuthKey":{"key":"hskey-smoke"}}');
  else res.end("{}");
});
await new Promise((r) => hs.listen(0, "127.0.0.1", r));

// Any free port, so smoke tests of several worktrees do not collide.
const probe = createServer();
await new Promise((r) => probe.listen(0, "127.0.0.1", r));
const listen = `127.0.0.1:${probe.address().port}`;
await new Promise((r) => probe.close(r));
const server = `http://${listen}`;
const env = {
  ...process.env,
  LISTEN: listen,
  ACCOUNTS_DATABASE: join(tmp, "accounts.db"),
  LOCAL_HTTP: "1",
  NAME: "组网测试空间",
  MESH_CONTROL_URL: "https://127.0.0.1:9",
  MESH_API_URL: `http://127.0.0.1:${hs.address().port}`,
  MESH_API_KEY: "smoke",
};
execFileSync(serverBin, ["account", "add", email], {
  env,
  input: password + "\n",
});
run("server", serverBin, [], { env });
await until("服务器", async () => {
  const info = await (await fetch(server + "/workspace/info")).json();
  return info.mesh === true;
});

const deviceA = join(tmp, "a");
const deviceB = join(tmp, "b");
const deviceC = join(tmp, "c");
const agentEnv = (dir) => ({ ...process.env, ANYPATH_DEVICE_DIR: dir });
for (const [dir, name] of [
  [deviceA, "文件机"],
  [deviceB, "笔记本"],
  [deviceC, "同步机"],
])
  execFileSync(agent, ["login", "-password", "-server", server, "-name", name], {
    env: agentEnv(dir),
    input: `${email}\n${password}\n`,
    stdio: ["pipe", "ignore", "inherit"],
  });
const idA = JSON.parse(readFileSync(join(deviceA, "device.json"))).id;

// Devices A and C: the verified program is already in place, as after a
// download.
for (const dir of [deviceA, deviceC]) for (const { base, program, packageFile } of [files, forward]) {
  const programDir = join(dir, "plugins", "programs", base.id, base.version);
  mkdirSync(programDir, { recursive: true });
  copyFileSync(program, join(programDir, target));
  execFileSync(agent, ["plugin", "install", "-y", packageFile], {
    env: agentEnv(dir),
    stdio: ["ignore", "ignore", "inherit"],
  });
}
// ---- Port forwarding ----
// Device A opens its web site on the command line; device C uses it, as
// saved by the view.
const site = createServer((req, res) => {
  const hash = createHash("sha256");
  req.on("data", (b) => hash.update(b));
  req.on("end", () => res.setHeader("X-Got", hash.digest("hex")).end(siteBody));
});
const siteBody = randomBytes(2 << 20);
site.on("upgrade", (req, socket) => {
  socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: echo\r\n\r\n");
  socket.pipe(socket);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const execForward = (dir, ...args) =>
  execFileSync(agent, ["plugin", "exec", forward.base.id, ...args], {
    env: agentEnv(dir),
    encoding: "utf8",
  });
check(execForward(deviceA, "list").includes("没有开放任何端口"), "刚安装就开放了端口");
execForward(deviceA, "open", "--http", String(site.address().port), "后台");
const offer = execForward(deviceA, "list").split("\t")[0];
const forwardPort = await new Promise((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => done(port));
  });
});
{
  // Every space has its own data directory; the command made it.
  execForward(deviceC, "open", "1");
  const data = join(deviceC, "plugins", "data");
  const [space] = readdirSync(data);
  writeFileSync(
    join(data, space, forward.base.id, "uses.json"),
    JSON.stringify([{ device: idA, deviceName: "文件机", offer, name: "后台", kind: "http", port: forwardPort }]),
  );
}
const shared = join(tmp, "shared");
mkdirSync(shared);
writeFileSync(join(shared, "已有.txt"), "旧文件");
const exec = (...args) =>
  execFileSync(agent, ["plugin", "exec", base.id, ...args], {
    env: agentEnv(deviceA),
    encoding: "utf8",
  });
exec("share", "add", "--rw", "资料", shared);
check(exec("share", "list").includes("资料\t读写"), "共享未生效");
let runA = run("device A", agent, ["run"], { env: agentEnv(deviceA) });

// Device B: the host process of a desktop client.
const host = run("device B", agent, ["host", "-root", join(deviceB, "plugins")], {
  env: agentEnv(deviceB),
});
const replies = new Map();
createInterface({ input: host.stdout }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.seq) replies.get(m.seq)?.(m);
});
let seq = 0;
const call = (op, body = {}) =>
  new Promise((resolve, reject) => {
    const n = ++seq;
    replies.set(n, (m) => (m.error ? reject(Error(m.error)) : resolve(m.value)));
    host.stdin.write(JSON.stringify({ seq: n, op, ...body }) + "\n");
  });
await call("space", { space: server, plugins: [] });
const report = await call("start", { server, dir: deviceB, publish: true });
check(report?.status?.proxy, "设备 B 未启动");
const proxy = report.status.proxy;
const token = report.status.token;

// Web session for the server relay.
const login = await fetch(server + "/api/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
});
check(login.ok, "网页登录失败 " + login.status);
const cookie = login.headers
  .getSetCookie()
  .map((c) => c.split(";")[0])
  .join("; ");

const routes = {
  设备代理: (path, init = {}) =>
    fetch(`${proxy}/d/${idA}/files/v1/${path}`, {
      ...init,
      headers: { ...init.headers, "X-AnyPath-Token": token },
    }),
  服务器转发: (path, init = {}) =>
    fetch(`${server}/api/devices/${idA}/svc/files/v1/${path}`, {
      ...init,
      headers: { ...init.headers, Cookie: cookie },
    }),
};
const enc = encodeURIComponent;
await until("文件服务发布", async () => {
  const r = await routes.设备代理("");
  return r.ok && (await r.json()).some?.((s) => s.name === "资料");
});
for (const [route, req] of Object.entries(routes)) {
  const name = `经${route}.bin`;
  const body = Buffer.alloc(3 << 20, route);
  const half = body.length >> 1;
  // Upload in two parts, as the file manager does.
  let r = await req(`${enc("资料")}/${enc(name)}?offset=0&size=${body.length}`, {
    method: "PUT",
    body: body.subarray(0, half),
  });
  check(r.status === 200, `${route} 上传第一块 ${r.status} ${await r.text()}`);
  r = await req(
    `${enc("资料")}/${enc(name)}?offset=${half}&size=${body.length}`,
    { method: "PUT", body: body.subarray(half) },
  );
  check(r.status === 201, `${route} 上传 ${r.status} ${await r.text()}`);
  check(
    readFileSync(join(shared, name)).equals(body),
    `${route} 上传内容不一致`,
  );
  r = await req(`${enc("资料")}/${enc(name)}`);
  check(
    r.ok && Buffer.from(await r.arrayBuffer()).equals(body),
    `${route} 下载不一致`,
  );
  r = await req(`${enc("资料")}/${enc(name)}`, {
    headers: { Range: "bytes=10-19" },
  });
  check(r.status === 206 && (await r.arrayBuffer()).byteLength === 10, `${route} 按位置读取`);
  r = await req(`${enc("资料")}/${enc(name)}`, { method: "DELETE" });
  check(r.ok && !existsSync(join(shared, name)), `${route} 删除 ${r.status}`);
  r = await req(enc("资料") + "/");
  check(!(await r.text()).includes(name), `${route} 删除后仍列出`);
  check(!existsSync(join(shared, ".anypath-trash")), `${route} 删除的文件被留在回收站`);
  // Put it back: the sync below copies these large files over the throttled relay.
  writeFileSync(join(shared, name), body);
  console.log(`files smoke: ${route} 上传、下载、删除通过`);
}
// ---- Sync to device C (openspec files-sync 5.1) ----
const execC = (...args) =>
  execFileSync(agent, ["plugin", "exec", base.id, ...args], {
    env: agentEnv(deviceC),
    encoding: "utf8",
  });
// Settled files: an hour old.
const put = (name, body) => {
  writeFileSync(join(shared, name), body);
  const when = new Date(Date.now() - 3600_000);
  utimesSync(join(shared, name), when, when);
};
const synced = join(tmp, "synced");
mkdirSync(synced);
run("device C", agent, ["run"], { env: agentEnv(deviceC) });
{
  const at = `http://127.0.0.1:${forwardPort}/`;
  const up = randomBytes(1 << 20);
  const r = await until("端口转发", () => fetch(at, { method: "POST", body: up }));
  check(r.headers.get("x-got") === createHash("sha256").update(up).digest("hex"), "转发上行内容不一致");
  check(Buffer.from(await r.arrayBuffer()).equals(siteBody), "转发下行内容不一致");
  const socket = await new Promise((done, fail) =>
    request(at, { headers: { Connection: "Upgrade", Upgrade: "echo" } })
      .on("upgrade", (_, s) => done(s))
      .on("error", fail)
      .end(),
  );
  for (const word of ["一", "二", "三"]) {
    socket.write(word);
    const [b] = await once(socket, "data");
    check(String(b) === word, "转发的长连接内容不一致");
  }
  // Taken back on the command line: the open connection ends as well.
  const ended = new Promise((r) => socket.on("close", r).on("error", () => {}));
  execForward(deviceA, "close", offer);
  await Promise.race([ended, new Promise((_, fail) => setTimeout(() => fail(Error("取消开放后连接没有断开")), 8000))]);
  check(await fetch(at).then(() => false, () => true), "取消开放后仍能连接");
  site.close();
  console.log("files smoke: 端口转发经空间服务器的上下行、长连接和取消开放通过");
}
execC("sync", "add", idA, "资料", synced);
const text = (name) => {
  try {
    return readFileSync(join(synced, name), "utf8");
  } catch {
    return null;
  }
};
await until("首次同步", () => text("已有.txt") === "旧文件", 60000);
console.log("files smoke: 同步机首次同步通过");
// 改动很快出现：the watch is open, a new file arrives within seconds.
await new Promise((r) => setTimeout(r, 1000));
let t0 = Date.now();
put("新增.txt", "刚放进来");
await until("新文件同步", () => text("新增.txt") === "刚放进来", 5000);
console.log(`files smoke: 新文件 ${((Date.now() - t0) / 1000).toFixed(1)} 秒后出现在同步机`);
// 对方删除的文件，同步机也删除，不留回收站。
rmSync(join(shared, "新增.txt"));
await until("删除同步", () => text("新增.txt") === null, 10000);
check(!existsSync(join(synced, ".anypath-trash")), "同步机留下了回收站");
console.log("files smoke: 对方删除的文件在同步机上也已删除");
// 源离线再上线（设备程序和插件程序都重启）：期间的改动在重新连上后同步过来。
runA.kill();
await new Promise((r) => runA.once("exit", r));
put("离线时.txt", "离线期间写入");
await new Promise((r) => setTimeout(r, 3000));
check(text("离线时.txt") === null, "源离线时不应同步");
runA = run("device A again", agent, ["run"], { env: agentEnv(deviceA) });
t0 = Date.now();
await until("源恢复后同步", () => text("离线时.txt") === "离线期间写入", 90000);
console.log(`files smoke: 源重启后 ${((Date.now() - t0) / 1000).toFixed(1)} 秒补上离线期间的改动`);
// The large files of the transfers above come over the throttled relay.
const listing = () => readdirSync(synced).filter((n) => !n.startsWith(".anypath-")).sort().join(",");
await until("全部同步", () => listing() === "已有.txt,离线时.txt,经服务器转发.bin,经设备代理.bin", 120000).catch(() => {
  throw Error("同步机文件夹内容不对：" + listing());
});
check(
  readFileSync(join(synced, "经设备代理.bin")).equals(readFileSync(join(shared, "经设备代理.bin"))),
  "同步的大文件内容不一致",
);
check(execC("sync", "list").includes(synced), "同步任务未列出");

const usage = await (
  await fetch(server + "/api/devices", { headers: { Cookie: cookie } })
).text();
check(usage.includes(idA), "设备列表缺少设备 A");
failed = false;
console.log("files smoke: ok");
process.exit(0);
