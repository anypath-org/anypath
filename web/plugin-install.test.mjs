// A native plugin counts as installed once its program runs: the plugin
// center and the plugin's page show the download until then
// (openspec/changes/plugin-center-layout).
import { nativeSpace } from "./test-space.mjs";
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
const manifest = (id, name, version, extra) => ({
  apiVersion: 1,
  view: "native",
  id,
  name,
  version,
  description: "测试",
  permissions: [],
  html: "<!doctype html><html><head></head><body><p>就绪</p></body></html>",
  programs: {
    "linux-x64": {
      url: `https://releases.anypath.org/plugins/${id}/${version}/linux-x64`,
      size: 4_000_000,
      sha256: "0".repeat(64),
    },
  },
  ...extra,
});
const shot = manifest("org.example.shot", "截图", "1.0.0", {
  html: `<!doctype html><html><head></head><body><p id="s">读取中</p><script>
anypath.ready.then(() => anypath.local("state")).then(
  (r) => { document.getElementById("s").textContent = "就绪 " + r.body; },
  (e) => { document.getElementById("s").textContent = "失败 " + e.message; });
</script></body></html>`,
});
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, key))),
});
try {
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1080, height: 780 },
  });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e));
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await p.addInitScript((fp) => {
    window.__ANYPATH_ARCH__ = "x86_64";
    window.__ANYPATH_OS__ = "linux";
    window.__ANYPATH_TEST_PUBLISHER__ = fp;
    const callbacks = {},
      listeners = {};
    let n = 0;
    window.states = [];
    // What the device program reports, as an event to every listener.
    window.report = (...states) => {
      window.states = states;
      for (const h of listeners.plugins ?? [])
        callbacks[h]({ event: "plugins", id: h, payload: states });
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback: (f) => ((callbacks[++n] = f), n),
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (window !== top) throw Error("refused");
        if (cmd === "plugin:event|listen") {
          (listeners[args.event] ??= []).push(args.handler);
          return args.handler;
        }
        if (cmd === "plugins_state") return window.states;
        if (cmd === "plugin_local") {
          if (window.states[0]?.state !== "running")
            throw "插件程序正在下载，完成后即可使用";
          return { status: 200, type: "application/json", body: "好" };
        }
        return null;
      },
    };
  }, fingerprint);
  await nativeSpace(p);
  await p.route("https://plugins.anypath.org/**", (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: [pack(shot, key)],
    }),
  );
  await p.goto("http://tauri.localhost/");
  const report = (state, more) =>
    p.evaluate((s) => window.report(s), {
      id: shot.id,
      version: "1.0.0",
      state,
      ...more,
    });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const screen = (name) =>
    process.env.SHOTS &&
    p.screenshot({ path: process.env.SHOTS + "/" + name + ".png" });

  await click("插件中心");
  await p.getByLabel("导入插件").setInputFiles(file(shot));
  await p.getByRole("button", { name: confirmInstall }).click();
  await p.getByRole("dialog").waitFor({ state: "detached" });
  await p
    .locator(".plugin-tabs")
    .getByRole("button", { name: "发现", exact: true })
    .click();
  const card = p.locator(".plugin-cards li", { hasText: "截图" });
  // The size of the program for this device and the package with the page.
  await card.getByText("本机程序 · 1.0.0 · 4.0 MB", { exact: true }).waitFor();
  await card.click();
  const kilobytes = Math.round(JSON.stringify(pack(shot, key)).length / 1e3);
  await p
    .getByRole("dialog")
    .getByText(`4.0 MB（程序 4.0 MB，页面 ${kilobytes} KB）`, { exact: true })
    .waitFor();
  await screen("size");
  await p.getByRole("button", { name: "关闭详情" }).click();
  // Nothing is reported yet: not installed either.
  await card.getByText("正在安装", { exact: true }).waitFor();
  const size = 4_000_000;
  await report("downloading", { size });
  await card.getByText("正在下载 0%", { exact: true }).waitFor();
  await report("downloading", { size, received: 1_700_000 });
  await card.getByText("正在下载 42%", { exact: true }).waitFor();
  assert.equal(await card.getByText("已安装").count(), 0);
  await screen("center");

  // Its page waits, and opens by itself.
  await click("截图");
  await p.getByText("正在下载插件程序", { exact: true }).waitFor();
  const bar = p.getByRole("progressbar");
  assert.equal(await bar.getAttribute("value"), "1700000");
  await p.getByText("1.70 MB / 4.00 MB", { exact: true }).waitFor();
  assert.equal(await p.locator("iframe.web-view").count(), 0);
  await screen("page");
  await report("downloading", {
    size,
    received: 2e6,
    error: "无法下载插件程序：HTTP 503",
  });
  await p.getByText(/下载中断，正在重试.*HTTP 503/).waitFor();
  await report("starting");
  await p.getByText("正在启动插件程序", { exact: true }).waitFor();
  await report("running");
  const view = p.frameLocator("iframe.web-view");
  await view.getByText("就绪 好", { exact: true }).waitFor();
  // A restart later on does not take the page away.
  await report("starting", { error: "插件程序已退出" });
  await p.getByText("插件程序正在启动：插件程序已退出").waitFor();
  await view.getByText("就绪 好", { exact: true }).waitFor();
  await report("running");

  await click("插件中心");
  await p
    .locator(".plugin-tabs")
    .getByRole("button", { name: "发现", exact: true })
    .click();
  await card.getByText("已安装", { exact: true }).waitFor();
  await report("failed", { error: "插件程序校验失败，未安装" });
  await card.getByText("无法运行", { exact: true }).waitFor();
  // The page says why instead of waiting for ever.
  await click("截图");
  await p.getByRole("alert").getByText("插件程序校验失败，未安装").waitFor();
  assert.deepEqual(errors, []);
  console.log("plugin install ok");
} finally {
  await browser.close();
}
