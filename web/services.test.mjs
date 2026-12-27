// Native plugins and device services in the host (openspec file-plugins):
// publisher and platform checks, the settings channel of a native plugin,
// and what a web view may do with the services permission.
import {
  nativeOrigin,
  nativeSpace,
  officialMarket,
  spaceInfo,
} from "./test-space.mjs";
import { createHash, createPublicKey, generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
// The confirm button names what happens: 安装, 升级到 x, 重新安装 or 降级到 x.
const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;

const browser = await chromium.launch({ executablePath: process.env.CHROME });
const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const fingerprint = createHash("sha256")
  .update(createPublicKey(key).export({ format: "der", type: "spki" }))
  .digest("hex");
const nas = "a".repeat(32),
  mac = "c".repeat(32),
  self = "b".repeat(32);
const program = (target) => ({
  url: `https://releases.anypath.org/plugins/org.example.fileservice/1.0.0/${target}`,
  size: 10,
  sha256: "0".repeat(64),
});
const settings = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<p id="out">等待</p>
<button id="share">添加共享</button><button id="pick">选择</button>
<button id="own">本机服务</button><button id="nas">别的设备</button><button id="secrets">别的服务</button><button id="keep">保存文件</button>
<script>
const show = (t) => (document.getElementById("out").textContent = t);
anypath.ready.then((info) => show("就绪 " + info.platform));
document.getElementById("share").onclick = () =>
  anypath.local("shares", { method: "PUT", headers: { "Content-Type": "application/json" }, body: '[{"name":"视频","path":"/v","mode":"ro"}]' })
    .then((r) => show("本机 " + r.status + " " + r.body), (e) => show("错误 " + e.message));
document.getElementById("own").onclick = async () => {
  try {
    const list = await anypath.devices();
    const r = await anypath.call(list[0].id, "files", "v1/");
    show("本机服务 " + list.map((d) => d.name + d.self) + " " + r.status);
  } catch (e) { show("错误 " + e.message); }
};
document.getElementById("nas").onclick = () =>
  anypath.call("${nas}", "files", "v1/").then(() => show("越权成功"), (e) => show("拒绝 " + e.message));
document.getElementById("secrets").onclick = () =>
  anypath.call("${self}", "secrets", "x").then(() => show("越权成功"), (e) => show("拒绝 " + e.message));
document.getElementById("keep").onclick = () =>
  anypath.save("${self}", "files", "v1/a.mp4", "a.mp4").then((r) => show("已保存 " + r.name), (e) => show("错误 " + e.message));
document.getElementById("pick").onclick = () =>
  anypath.pickDirectory().then((p) => show("目录 " + p), (e) => show("错误 " + e.message));
</script></body></html>`;
const native = {
  apiVersion: 1,
  view: "native",
  id: "org.example.fileservice",
  name: "文件服务",
  version: "1.0.0",
  description: "测试原生插件",
  permissions: [],
  html: settings,
  services: ["files"],
  programs: { "linux-x64": program("linux-x64") },
};
const viewer = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<p id="out">等待</p><pre id="log"></pre>
<button id="run">运行</button><button id="other">其他服务</button><button id="save">保存</button>
<button id="play">播放</button><button id="mkv">播放 MKV</button><button id="gone">播放已删除</button><button id="playother">播放其他服务</button>
<script>
const show = (t) => (document.getElementById("out").textContent = t);
const log = (v) => (document.getElementById("log").textContent = JSON.stringify(v));
const text = (r) => new TextDecoder().decode(r.body);
anypath.ready.then(async (info) => {
  const devices = await anypath.devices();
  log({ info, devices });
  show("就绪");
});
document.getElementById("run").onclick = async () => {
  try {
    const nas = (await anypath.devices()).find((d) => d.services.includes("files"));
    const list = await anypath.call(nas.id, "files", "v1/");
    const big = new Blob([new Uint8Array(3 * 1024 * 1024)]);
    const put = await anypath.call(nas.id, "files", "v1/视频/a b.bin?offset=0&size=" + big.size, {
      method: "PUT", body: big, headers: { "If-None-Match": "*", Cookie: "x" },
    });
    show("完成 " + text(list) + " " + put.status + " " + text(put) + " " + put.headers["x-anypath-route"]);
  } catch (e) { show("错误 " + e.message); }
};
document.getElementById("other").onclick = () =>
  anypath.call("${nas}", "secrets", "x").then(() => show("越权成功"), (e) => show("拒绝 " + e.message));
const play = (path, service = "files") =>
  anypath.play("${nas}", service, path, path.split("/").pop()).then(() => show("已打开 " + path), (e) => show("拒绝 " + e.message));
document.getElementById("play").onclick = () => play("v1/视频/片段.wav");
document.getElementById("mkv").onclick = () => play("v1/视频/电影.mkv");
document.getElementById("gone").onclick = () => play("v1/视频/gone.mp4");
document.getElementById("playother").onclick = () => play("x.wav", "secrets");
document.getElementById("save").onclick = () =>
  anypath.save("${nas}", "files", "v1/视频/big.mp4", "big.mp4", (p) => show("进度 " + p.received))
    .then((r) => show("已保存 " + (r && r.name)), (e) => show("错误 " + e.message));
</script></body></html>`;
const manager = {
  apiVersion: 1,
  view: "web",
  id: "org.example.files",
  name: "文件管理",
  version: "1.0.0",
  description: "测试服务权限",
  permissions: ["services"],
  services: ["files"],
  html: viewer,
};
const file = (m, k = key) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, k))),
});

// One second of silence, which Chromium plays without proprietary codecs.
const wav = (() => {
  const b = Buffer.alloc(44 + 16000);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + 16000, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(16000, 40);
  return b;
})();
// A device service behind the space server or the local proxy.
function devices(requests) {
  return (url, method, body) => {
    const path = url.pathname.replace(/^\/(api\/devices|d)\//, "");
    const [id, ...rest] = path.split("/");
    const svc = rest[0] === "svc" ? rest.slice(1) : rest;
    requests.push({ method, id, path: svc.join("/") + url.search, body });
    if (svc[0] === "info")
      return { json: { id, services: id === nas ? ["files"] : [] } };
    if (svc[0] !== "files") return { status: 404, body: "服务不存在" };
    // Media for the player: a playable clip, an undecodable one, a gone one.
    const file = decodeURIComponent(svc.slice(1).join("/"));
    if (file.endsWith(".wav")) return { body: wav, contentType: "audio/wav" };
    if (file.endsWith(".mkv"))
      return { body: Buffer.alloc(4096, 7), contentType: "video/x-matroska" };
    if (file.endsWith("gone.mp4")) return { status: 404, body: "not found" };
    if (method === "PUT") return { json: { size: body?.length ?? 0 } };
    return { json: [{ name: "视频", mode: "rw" }] };
  };
}
const accountDevices = [
  { id: nas, name: "NAS", platform: "server", online: true },
  { id: mac, name: "Mac", platform: "macos", online: true },
];

try {
  // ---- Browser in a space with a device network ----
  for (const mesh of [true, false]) {
    const p = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1080, height: 780 },
    });
    p.setDefaultTimeout(6000);
    const origin = "https://files.test";
    const requests = [];
    const service = devices(requests);
    await officialMarket(p);
    await p.addInitScript(
      (fp) => (window.__ANYPATH_TEST_PUBLISHER__ = fp),
      fingerprint,
    );
    await p.route(origin + "/**", (r) => {
      const url = new URL(r.request().url());
      if (url.pathname === "/workspace/info")
        return r.fulfill({ json: { ...spaceInfo, mesh } });
      if (url.pathname === "/api/session") return r.fulfill({ status: 204 });
      if (url.pathname === "/api/events") return r.abort();
      if (url.pathname === "/api/devices")
        return r.fulfill({ json: accountDevices });
      if (url.pathname.startsWith("/api/devices/")) {
        const res = service(
          url,
          r.request().method(),
          r.request().postDataBuffer(),
        );
        return r.fulfill({
          ...res,
          headers: { "Content-Disposition": "attachment" },
        });
      }
      if (url.pathname.startsWith("/api/")) return r.abort();
      return r.fulfill({
        path:
          "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
      });
    });
    await p.goto(origin + "/");
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await click("插件中心");
    // Android and browsers cannot run native plugins.
    await p.getByLabel("导入插件").setInputFiles(file(native));
    await p.getByText("不支持本机").waitFor();
    assert.equal(
      await p.getByRole("button", { name: confirmInstall }).count(),
      0,
    );

    await p.getByLabel("导入插件").setInputFiles(file(manager));
    await p.getByText("访问账号内设备的 files 服务").first().waitFor();
    await click(confirmInstall);
    await click(manager.name);
    const view = p.frameLocator("iframe.web-view");
    await view.getByText("就绪").waitFor();
    const first = JSON.parse(await view.locator("#log").textContent());
    const { device, ...info } = first.info;
    assert.deepEqual(info, { platform: "web", mesh, background: false });
    assert.match(device, /^[A-Za-z0-9_-]{22}$/);
    if (!mesh) {
      // 未启用组网的空间: no devices, and nothing was asked of them.
      assert.deepEqual(first.devices, []);
      await view.getByRole("button", { name: "运行" }).click();
      await view.getByText(/错误/).waitFor();
      assert.equal(requests.length, 0);
      await p.close();
      continue;
    }
    assert.deepEqual(
      first.devices.map((d) => [d.name, d.services, d.route]),
      [
        ["NAS", ["files"], "server"],
        ["Mac", [], "server"],
      ],
    );
    await view.getByRole("button", { name: "运行" }).click();
    await view.getByText(/^完成/).waitFor();
    assert.equal(
      await view.locator("#out").textContent(),
      `完成 [{"name":"视频","mode":"rw"}] 200 {"size":3145728} server`,
    );
    const put = requests.find((r) => r.method === "PUT");
    assert.equal(
      put.path,
      "files/v1/%E8%A7%86%E9%A2%91/a%20b.bin?offset=0&size=3145728",
    );
    assert.equal(put.body.length, 3 * 1024 * 1024);
    // 未声明的服务
    const before = requests.length;
    await view.getByRole("button", { name: "其他服务", exact: true }).click();
    await view.getByText("拒绝 未声明服务 secrets").waitFor();
    assert.equal(requests.length, before, "the host never sent it");
    // 保存大文件: the browser downloads it; the plugin gets only the name.
    const download = p.waitForEvent("download");
    await view.getByRole("button", { name: "保存" }).click();
    const d = await download;
    assert.equal(d.suggestedFilename(), "big.mp4");
    assert.match(d.url(), new RegExp(`/api/devices/${nas}/svc/files/v1/`));
    await view.getByText("已保存 big.mp4").waitFor();
    // 播放: the host plays through the space server; the plugin gets nothing.
    await view.getByRole("button", { name: "播放", exact: true }).click();
    await view.getByText("已打开 v1/视频/片段.wav").waitFor();
    const player = p.getByRole("dialog", { name: "片段.wav" });
    const media = player.locator("audio");
    await p.waitForFunction(
      () => document.querySelector("dialog audio")?.readyState >= 1,
    );
    assert.match(
      await media.getAttribute("src"),
      new RegExp(`^/api/devices/${nas}/svc/files/v1/`),
    );
    await player.getByText("经服务器转发").waitFor();
    assert.equal(
      await player.getByRole("button", { name: /用 .* 打开/ }).count(),
      0,
    );
    await player.getByRole("button", { name: "下载" }).waitFor();
    await player.getByRole("button", { name: "关闭" }).click();
    await p.close();
  }

  // ---- Desktop client ----
  for (const trusted of [false, true]) {
    const p = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1080, height: 780 },
    });
    p.setDefaultTimeout(6000);
    const requests = [];
    const service = devices(requests);
    await p.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin === "http://127.0.0.1:9") {
        if (r.request().method() === "OPTIONS")
          return r.fulfill({
            status: 204,
            headers: {
              "Access-Control-Allow-Origin": "*",
              "Access-Control-Allow-Headers":
                "Range, Content-Type, If-Match, If-None-Match, X-AnyPath-Token",
              "Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, DELETE",
            },
          });
        const res = service(
          url,
          r.request().method(),
          r.request().postDataBuffer(),
        );
        // Play addresses carry their own signature instead of the token.
        if (!url.searchParams.has("p"))
          assert.equal(r.request().headers()["x-anypath-token"], "secret");
        return r.fulfill({
          ...res,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "X-AnyPath-Route",
            "X-AnyPath-Route": "direct",
          },
        });
      }
      if (url.origin !== "http://tauri.localhost") return r.abort();
      return r.fulfill({
        path:
          "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
      });
    });
    await p.addInitScript(
      ([fp, trusted, nas]) => {
        window.__ANYPATH_ARCH__ = "x86_64";
        window.__ANYPATH_OS__ = "linux";
        if (trusted) window.__ANYPATH_TEST_PUBLISHER__ = fp;
        window.calls = [];
        window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
        window.__TAURI_INTERNALS__ = {
          transformCallback: () => 1,
          metadata: { currentWindow: { label: "main" } },
          invoke: async (cmd, args) => {
            if (window !== top) throw Error("refused");
            window.calls.push([cmd, args]);
            if (cmd === "node_join" || cmd === "node_status")
              return {
                status: {
                  id: "b".repeat(32),
                  proxy: "http://127.0.0.1:9",
                  token: "secret",
                  mesh: "online",
                },
              };
            if (cmd === "plugins_space" || cmd === "plugins_state")
              return [
                {
                  id: "org.example.fileservice",
                  version: "1.0.0",
                  state: "failed",
                  error: "插件程序连续异常退出，已停止",
                },
              ];
            if (cmd === "plugin_local")
              return {
                status: 200,
                type: "application/json",
                body: "已保存 " + args.path,
              };
            if (cmd === "pick_directory") return "/home/me/视频";
            if (cmd === "service_save") return args.name;
            if (cmd === "play_address")
              return (
                "http://127.0.0.1:9/d/" +
                args.device +
                "/" +
                args.service +
                "/" +
                args.path.split("/").map(encodeURIComponent).join("/") +
                // Each address carries a fresh signature, as the client's do.
                "?p=" +
                (window.signed = (window.signed ?? 0) + 1) +
                ".sig"
              );
            if (cmd === "players") return [{ id: "vlc", name: "VLC" }];
            if (cmd === "play_with") return null;
            return null;
          },
        };
      },
      [fingerprint, trusted, nas],
    );
    await nativeSpace(p);
    // The space declares a device network.
    await p.route(nativeOrigin + "/workspace/info", (r) =>
      r.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" },
        json: { ...spaceInfo, mesh: true },
      }),
    );
    await p.addInitScript(() => {
      if (window !== top) return;
      const inner = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (cmd, args) =>
        cmd === "workspace_request" && args.path === "devices"
          ? {
              status: 200,
              body: JSON.stringify([
                {
                  id: "a".repeat(32),
                  name: "NAS",
                  platform: "server",
                  online: true,
                },
                {
                  id: "b".repeat(32),
                  name: "本机电脑",
                  platform: "linux",
                  online: true,
                },
              ]),
            }
          : inner(cmd, args);
    });
    await p.goto("http://tauri.localhost/");
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await click("插件中心");
    // 其他发布者
    await p.getByLabel("导入插件").setInputFiles(file(native));
    if (!trusted) {
      await p
        .getByText("原生插件只接受 AnyPath 官方发布者，已拒绝安装")
        .waitFor();
      assert.equal(
        await p.getByRole("button", { name: confirmInstall }).count(),
        0,
      );
      // 不支持的平台: no program for this device.
      await p.close();
      continue;
    }
    await p.getByText(/可以读写本机用户可访问的全部文件/).waitFor();
    await click(confirmInstall);
    await p.waitForFunction(() =>
      window.calls.some(
        ([c, a]) =>
          c === "plugins_space" &&
          a.plugins.length === 1 &&
          a.plugins[0].enabled &&
          a.plugins[0].package.signature,
      ),
    );
    // 程序崩溃: the plugin page shows the error reported by the device.
    await p
      .getByText(/插件程序连续异常退出，已停止/)
      .first()
      .waitFor();
    // 不支持的平台
    await p.getByLabel("导入插件").setInputFiles(
      file({
        ...native,
        id: "org.example.armonly",
        name: "仅 ARM",
        programs: { "linux-arm64": program("linux-arm64") },
      }),
    );
    await p.getByText("不支持本机").waitFor();
    // 服务名冲突
    await p
      .getByLabel("导入插件")
      .setInputFiles(
        file({ ...native, id: "org.example.second", name: "第二个" }),
      );
    await click(confirmInstall);
    await p.getByText(/服务名冲突：files/).waitFor();

    // The settings view reaches the plugin's local interface on this machine.
    await click(native.name);
    const view = p.frameLocator("iframe.web-view");
    await view.getByText("就绪 linux").waitFor();
    await view.getByRole("button", { name: "添加共享" }).click();
    await view.getByText("本机 200 已保存 shares").waitFor();
    const local = await p.evaluate(() =>
      window.calls.find(([c]) => c === "plugin_local"),
    );
    assert.deepEqual(local[1], {
      id: "org.example.fileservice",
      method: "PUT",
      path: "shares",
      kind: "application/json",
      body: '[{"name":"视频","path":"/v","mode":"ro"}]',
    });
    await view.getByRole("button", { name: "选择" }).click();
    await view.getByText("目录 /home/me/视频").waitFor();
    // Without the services permission a native plugin still reaches its own
    // program on this machine, and nothing else.
    const asked = requests.length;
    await view.getByRole("button", { name: "本机服务" }).click();
    await view.getByText("本机服务 本机电脑true 200").waitFor();
    await view.getByRole("button", { name: "保存文件" }).click();
    await view.getByText("已保存 a.mp4").waitFor();
    for (const name of ["别的设备", "别的服务"]) {
      await view.getByRole("button", { name }).click();
      await view.getByText(/^拒绝 /).waitFor();
      await view.getByRole("button", { name: "选择" }).click();
      await view.getByText("目录 /home/me/视频").waitFor();
    }
    assert.deepEqual(
      [...new Set(requests.slice(asked).map((r) => r.id))],
      ["b".repeat(32)],
    );
    await p.evaluate(() => {
      window.calls = window.calls.filter(([c]) => c !== "service_save");
    });
    // Its details name no permission and only the systems it runs on.
    await click("插件中心");
    await click("已安装");
    await click("详情 · " + native.name);
    const details = p.locator("dialog.plugin-details");
    assert.equal(await details.getByText("权限", { exact: true }).count(), 0);
    assert.equal(
      await details
        .locator(".plugin-fact", { hasText: "适用平台" })
        .locator("span")
        .last()
        .textContent(),
      "Linux",
    );
    await click("关闭详情");

    // A web view gets neither the local interface nor the folder picker,
    // and reaches devices through the local proxy without its token.
    await click("插件中心");
    await p.getByLabel("导入插件").setInputFiles(
      file({
        ...manager,
        html: manager.html
          .replace(
            '<button id="save">',
            '<button id="local">本机</button><button id="save">',
          )
          .replace(
            "</script></body>",
            'document.getElementById("local").onclick = () => anypath.local("x").then(() => show("越权成功"), (e) => show("拒绝 " + e.message));</script></body>',
          ),
      }),
    );
    await click(confirmInstall);
    await click(manager.name);
    const web = p.frameLocator("iframe.web-view");
    await web.getByText("就绪").waitFor();
    assert.deepEqual(
      JSON.parse(await web.locator("#log").textContent()).devices.map((d) => [
        d.name,
        d.services,
        d.route,
      ]),
      [
        ["NAS", ["files"], "direct"],
        ["本机电脑", [], "direct"],
      ],
    );
    await web.getByRole("button", { name: "本机" }).click();
    await web.getByText("拒绝 未授权").waitFor();
    await web.getByRole("button", { name: "运行" }).click();
    await web.getByText(/^完成/).waitFor();
    assert.match(
      await web.locator("#out").textContent(),
      /200 \{"size":3145728\} direct$/,
    );
    // 保存大文件: the host asks where and writes it; the plugin gets a name.
    await web.getByRole("button", { name: "保存" }).click();
    await web.getByText("已保存 big.mp4").waitFor();
    const save = await p.evaluate(() =>
      window.calls.find(([c]) => c === "service_save"),
    );
    assert.deepEqual(
      { ...save[1], id: 0 },
      {
        id: 0,
        device: nas,
        service: "files",
        path: "v1/视频/big.mp4",
        name: "big.mp4",
      },
    );
    // 播放: AnyPath's own player with a play address, never the token.
    await web.getByRole("button", { name: "播放", exact: true }).click();
    await web.getByText("已打开 v1/视频/片段.wav").waitFor();
    const player = p.getByRole("dialog", { name: "片段.wav" });
    await p.waitForFunction(
      () => document.querySelector("dialog audio")?.readyState >= 1,
    );
    const src = await player.locator("audio").getAttribute("src");
    assert.match(
      src,
      /^http:\/\/127\.0\.0\.1:9\/d\/a{32}\/files\/v1\/.*\?p=1\.sig$/,
    );
    assert.doesNotMatch(src, /secret/);
    await player.getByText("直连").waitFor();
    // The device status refreshes every few seconds; the player keeps its
    // address instead of reloading from the start.
    const polls = await p.evaluate(
      () => window.calls.filter(([c]) => c === "node_status").length,
    );
    await p.waitForFunction(
      (n) => window.calls.filter(([c]) => c === "node_status").length > n,
      polls,
      { timeout: 8000 },
    );
    await p.waitForTimeout(300);
    assert.equal(await player.locator("audio").getAttribute("src"), src);
    assert.equal(
      await p.evaluate(
        () => window.calls.filter(([c]) => c === "play_address").length,
      ),
      1,
    );
    await player.getByRole("button", { name: "用 VLC 打开" }).click();
    await player.getByText("已在 VLC 中打开").waitFor();
    assert.deepEqual(
      await p.evaluate(() =>
        window.calls.filter(([c]) => c === "play_with").map(([, a]) => a),
      ),
      [
        {
          player: "vlc",
          device: nas,
          service: "files",
          path: "v1/视频/片段.wav",
        },
      ],
    );
    await player.getByRole("button", { name: "复制播放地址" }).click();
    await player.getByText("已复制").waitFor();
    assert.deepEqual(
      await p.evaluate(() =>
        window.calls
          .filter(([c]) => c === "plugin:clipboard-manager|write_text")
          .map(([, a]) => a.text),
      ),
      [src],
    );
    await player.getByRole("button", { name: "关闭" }).click();
    // 格式不支持: says so and keeps the outside players.
    await web.getByRole("button", { name: "播放 MKV" }).click();
    const mkv = p.getByRole("dialog", { name: "电影.mkv" });
    await mkv.getByText(/无法在 AnyPath 内播放/).waitFor();
    await mkv.getByRole("button", { name: "用 VLC 打开" }).waitFor();
    await mkv.getByRole("button", { name: "关闭" }).click();
    // 文件不存在: the reason, not an empty player.
    await web.getByRole("button", { name: "播放已删除" }).click();
    const gone = p.getByRole("dialog", { name: "gone.mp4" });
    await gone.getByText("文件不存在或已被移走").waitFor();
    assert.equal(await gone.locator("video, audio").count(), 0);
    await gone.getByRole("button", { name: "关闭" }).click();
    // 未声明的服务: refused before anything is asked.
    const before = requests.length;
    await web.getByRole("button", { name: "播放其他服务" }).click();
    await web.getByText("拒绝 未声明服务 secrets").waitFor();
    assert.equal(requests.length, before);
    assert.equal(await p.getByRole("dialog").count(), 0);
    await p.close();
  }

  // ---- Android ----
  const a = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 400, height: 800 },
    userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36",
  });
  a.setDefaultTimeout(6000);
  await a.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await a.addInitScript((fp) => {
    window.__ANYPATH_ARCH__ = "aarch64";
    window.__ANYPATH_OS__ = "android";
    window.__ANYPATH_TEST_PUBLISHER__ = fp;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      metadata: { currentWindow: { label: "main" } },
      invoke: async () => null,
    };
  }, fingerprint);
  await nativeSpace(a);
  await a.goto("http://tauri.localhost/");
  await a
    .getByRole("button", { name: "打开导航" })
    .click()
    .catch(() => {});
  await a
    .getByRole("button", { name: "插件中心", exact: true })
    .first()
    .click();
  await a.getByLabel("导入插件").setInputFiles(
    file({
      ...native,
      programs: Object.fromEntries(
        ["windows-x64", "macos-arm64", "linux-x64", "linux-arm64"].map((t) => [
          t,
          program(t),
        ]),
      ),
    }),
  );
  await a.getByText("不支持本机").waitFor();
  assert.equal(
    await a.getByRole("button", { name: confirmInstall }).count(),
    0,
  );
  await a.close();
  console.log("services: ok");
} finally {
  await browser.close();
}
