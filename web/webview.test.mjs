import {
  browserSlot,
  nativeSlot,
  nativeSpace,
  serveSpace,
} from "./test-space.mjs";
import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// The confirm button names what happens: 安装, 升级到 x, 重新安装 or 降级到 x.
const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
// The page reports what it could and could not do; the host test reads it.
const page = (body) => `<!doctype html><html><head><meta charset="utf-8">
<base href="https://evil.test/"><meta http-equiv="refresh" content="0;url=https://evil.test/away">
<style>#out{color:rgb(1,2,3)}</style></head><body>
<p id="out">等待</p><pre id="log"></pre>
<button id="save">保存</button><button id="deny">越权</button>
<button id="copy">复制</button><button id="leave">离开</button>
<img src="https://evil.test/pixel" onerror="window.leak=1">
<script>${body}</script></body></html>`;
const checks = `(async () => {
  const r = {};
  const fails = (fn) => { try { fn(); return false; } catch { return true; } };
  r.parent = fails(() => parent.document.title);
  r.top = fails(() => top.localStorage.length);
  r.storage = fails(() => localStorage.length);
  r.native = typeof __TAURI_INTERNALS__;
  r.origin = origin;
  r.eval = fails(() => eval("1"));
  r.fn = fails(() => new Function("return 1")());
  const inline = document.createElement("script");
  inline.textContent = "window.injected = 1";
  document.head.append(inline);
  r.injected = window.injected;
  r.remote = await new Promise((done) => {
    const s = document.createElement("script");
    s.src = "https://evil.test/code.js";
    s.onload = () => done("ran");
    s.onerror = () => done("blocked");
    document.head.append(s);
  });
  r.worker = await new Promise((done) => {
    try {
      const w = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])));
      w.onmessage = () => done("ran");
      w.onerror = () => done("blocked");
    } catch { done("blocked"); }
  });
  r.module = await import("data:text/javascript,export default 1").then(() => "ran", () => "blocked");
  r.fetch = await fetch("https://rates.test/latest.json").then((x) => x.json()).then((x) => x.rate, (e) => String(e));
  r.insecure = await fetch("http://rates.test/latest.json").then(() => "ok", () => "blocked");
  await anypath.ready;
  r.theme = anypath.theme;
  r.saved = await anypath.storage.get();
  r.leak = window.leak;
  document.getElementById("log").textContent = JSON.stringify(r);
  document.getElementById("out").textContent = "完成";
  const show = (text) => (document.getElementById("out").textContent = text);
  document.getElementById("save").onclick = () =>
    anypath.storage.set("北京 100").then(() => show("已保存"));
  document.getElementById("deny").onclick = () =>
    anypath.request("clipboard.read").then(() => show("越权成功"), (e) => show("拒绝 " + e.message));
  document.getElementById("copy").onclick = () =>
    anypath.request("clipboard.write", "样本文字").then(() => show("已复制"), () => show("未复制"));
  document.getElementById("leave").onclick = () => (location.href = "https://tool.local/");
})();`;
// The plugin brings its own icon (openspec/changes/plugin-own-icons).
const drawing = "M4 4h16v16H4zM9 9h6v6H9z";
const tool = {
  id: "org.example.webtool",
  name: "网页工具",
  description: "隔离检查",
  version: "1.0.0",
  view: "web",
  apiVersion: 1,
  icon: drawing,
  permissions: ["storage", "clipboard.write"],
  html: page(checks),
};
try {
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1080, height: 780 },
  });
  p.setDefaultTimeout(6000);
  const requests = [];
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.href === "https://rates.test/latest.json")
      return r.fulfill({
        json: { rate: 7.25 },
        headers: { "access-control-allow-origin": "*" },
      });
    if (url.origin !== "https://tool.local") {
      requests.push(url.href);
      return r.abort();
    }
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await serveSpace(p, "https://tool.local");
  await p.goto("https://tool.local/");
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  async function upload(m, confirm = true) {
    await p.getByLabel("导入插件").setInputFiles({
      name: "plugin.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pack(m, key))),
    });
    if (confirm) await click(confirmInstall);
  }
  const view = p.frameLocator("iframe.web-view");
  const tap = (name) => view.getByRole("button", { name }).click();
  await click("插件中心");
  await p.emulateMedia({ colorScheme: "light" });
  await upload(tool, false);
  await p.getByText(/可显示任意界面并访问互联网/).waitFor();
  await click(confirmInstall);
  await click(tool.name);
  await view.getByText("完成").waitFor();
  const own = button(tool.name).locator("svg");
  assert.equal(await own.locator("path").getAttribute("d"), drawing);
  assert.deepEqual(
    await own.evaluate((e) => [e.children.length, e.getAttribute("fill")]),
    [1, "none"],
  );
  const frame = p.locator("iframe.web-view");
  assert.ok(
    await frame.evaluate((f) => document.activeElement === f),
    "the keyboard goes to the plugin",
  );
  assert.equal(await frame.getAttribute("sandbox"), "allow-scripts");
  const first = JSON.parse(await view.locator("#log").textContent());
  assert.deepEqual(first, {
    parent: true,
    top: true,
    storage: true,
    native: "undefined",
    origin: "null",
    eval: true,
    fn: true,
    remote: "blocked",
    worker: "blocked",
    module: "blocked",
    fetch: 7.25,
    insecure: "blocked",
    theme: "light",
    saved: "",
  });
  // The page follows the host theme and gets its colours; no second title.
  const root = await view.locator("html").evaluate((el) => ({
    scheme: el.style.colorScheme,
    bg: el.style.getPropertyValue("--anypath-bg"),
    accent: el.style.getPropertyValue("--anypath-accent"),
  }));
  assert.equal(root.scheme, "light");
  assert.equal(
    root.bg,
    await p.evaluate(() => {
      const i = document.createElement("i");
      i.style.color = "var(--bg)";
      document.body.append(i);
      const c = getComputedStyle(i).color;
      i.remove();
      return c;
    }),
  );
  assert.match(root.accent, /^rgb/);
  assert.equal(await p.locator("h2", { hasText: tool.name }).count(), 0);
  // Only the picture was requested: scripts, the base and the redirect never left.
  assert.deepEqual(requests, ["https://evil.test/pixel"]);
  assert.equal(
    await view.locator("#out").evaluate((el) => getComputedStyle(el).color),
    "rgb(1, 2, 3)",
  );
  await tap("越权");
  await view.getByText("拒绝 未授权").waitFor();
  await tap("复制");
  await p.getByRole("dialog").getByText("样本文字").waitFor();
  await click("取消");
  await view.getByText("未复制").waitFor();
  await tap("保存");
  await view.getByText("已保存").waitFor();
  // The list in localStorage names the package; the package is elsewhere.
  const stored = await p.evaluate(
    (slot) => localStorage.getItem(slot),
    browserSlot,
  );
  assert.match(stored, /"source":\{"ref":"[0-9a-f]{64}"\}/);
  assert(stored.length < 4000);
  await p.reload();
  await click(tool.name);
  await view.getByText("完成").waitFor();
  assert.equal(
    JSON.parse(await view.locator("#log").textContent()).saved,
    "北京 100",
  );
  // Upgrade replaces the package; it still lives outside the list.
  await click("插件中心");
  await upload({
    ...tool,
    version: "1.0.1",
    html: tool.html.replace("等待", "新版"),
  });
  await p.waitForFunction(
    ([slot, old]) => {
      const refs = localStorage.getItem(slot).match(/"ref":"[0-9a-f]{64}"/g);
      return refs?.length === 1 && refs[0] !== old;
    },
    [browserSlot, stored.match(/"ref":"[0-9a-f]{64}"/)[0]],
  );
  await p.reload();
  await click(tool.name);
  await view.getByText("完成").waitFor();
  assert.match(await frame.getAttribute("srcdoc"), /新版/);
  await tap("离开");
  await p.getByText("插件离开了自身页面，已停止运行").waitFor();
  assert.equal(await frame.count(), 0);
  await click("插件中心");
  await click("详情 · " + tool.name);
  await click("收回权限 · " + tool.name);
  await click("关闭详情");
  await click(tool.name);
  assert.equal(await frame.count(), 0);
  await click("插件中心");
  await click("详情 · " + tool.name);
  await click("卸载 · " + tool.name);
  await click("卸载");
  assert.equal(await button(tool.name).count(), 0);
  assert(
    !(
      await p.evaluate((slot) => localStorage.getItem(slot), browserSlot)
    ).includes("北京"),
  );
  await p.reload();
  await click("插件中心");
  await p.waitForFunction(
    () =>
      new Promise((done) => {
        const open = indexedDB.open("anypath-packages");
        open.onsuccess = () => {
          const all = open.result
            .transaction("packages")
            .objectStore("packages")
            .getAllKeys();
          all.onsuccess = () => (open.result.close(), done(!all.result.length));
        };
      }),
  );
  // Packages that reference a script file never install.
  await p
    .getByLabel("导入插件")
    .setInputFiles({
      name: "plugin.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify(
          pack(
            {
              ...tool,
              html: tool.html.replace(
                "<script>",
                '<script src="https://evil.test/x.js">',
              ),
            },
            key,
          ),
        ),
      ),
    })
    .catch(() => {});
  assert.equal(await button(confirmInstall).count(), 0);

  // The SDK example, built with the author tool, runs under the same policy.
  const out = join(mkdtempSync(join(tmpdir(), "anypath-web-")), "note.json");
  execFileSync(process.execPath, [
    "--experimental-strip-types",
    "packages/sdk-js/build.mjs",
    "examples/web-tool",
    out,
  ]);
  const demo = JSON.parse(readFileSync(out, "utf8"));
  await upload(demo);
  await click(demo.name);
  await view.locator("#text").fill("第一行");
  await tap("保存");
  await view.getByText("已保存").waitFor();
  await p.reload();
  await click(demo.name);
  await view.locator("#text").waitFor();
  await assert.doesNotReject(
    view.locator("#text").evaluate(
      (el) =>
        new Promise((done, fail) => {
          const end = Date.now() + 3000;
          (function poll() {
            if (el.value === "第一行") done();
            else if (Date.now() > end) fail(Error("value " + el.value));
            else setTimeout(poll, 50);
          })();
        }),
    ),
  );
  assert(requests.every((url) => url === "https://evil.test/pixel"));

  // Without IndexedDB there is nowhere to keep the package: nothing installs.
  const n = await browser.newPage({ locale: "zh-CN" });
  n.setDefaultTimeout(6000);
  await serveSpace(n, "https://tool.local");
  await n.addInitScript(() =>
    Object.defineProperty(window, "indexedDB", {
      get() {
        throw Error("disabled");
      },
    }),
  );
  await n.goto("https://tool.local/");
  await n
    .getByRole("button", { name: "插件中心", exact: true })
    .first()
    .click();
  await n.getByLabel("导入插件").setInputFiles({
    name: "plugin.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(pack(tool, key))),
  });
  await n.getByRole("button", { name: confirmInstall }).click();
  await n.getByText("此设备无法保存网页插件").waitFor();
  assert.equal(
    await n.getByRole("button", { name: tool.name, exact: true }).count(),
    0,
  );
  await n.close();

  // A client whose frames reach native commands refuses to load web views;
  // one whose frames are refused loads them.
  // "silent" hosts never answer a frame (Android): the host then asks the
  // native side whether the frame's command arrived.
  for (const reachable of [true, false, "silent-leaky", "silent"]) {
    const a = await browser.newPage({
      locale: "zh-CN",
      viewport: { width: 1080, height: 780 },
    });
    a.setDefaultTimeout(6000);
    await a.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== "http://tauri.localhost") return r.abort();
      return r.fulfill({
        path:
          "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
      });
    });
    await a.addInitScript(
      ([source, reachable, slot]) => {
        window.__ANYPATH_ARCH__ = "x86_64";
        window.__ANYPATH_OS__ = "linux";
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: "main" } },
          invoke: async (cmd) => {
            if (window !== top && !reachable) throw Error("refused");
            if (window !== top && String(reachable).startsWith("silent"))
              return new Promise(() => {});
            if (cmd === "isolation_seen") return reachable === "silent-leaky";
            return false;
          },
        };
        if (window === top)
          localStorage.setItem(
            slot,
            JSON.stringify({
              schema: 2,
              plugins: [
                {
                  current: { source },
                  enabled: true,
                  grants: ["storage", "clipboard.write"],
                },
              ],
            }),
          );
      },
      [pack(tool, key), reachable, nativeSlot],
    );
    await nativeSpace(a);
    await a.goto("http://tauri.localhost/");
    await a
      .getByRole("button", { name: tool.name, exact: true })
      .first()
      .click();
    if (reachable && reachable !== "silent") {
      await a.getByText("当前系统无法安全运行此类插件").waitFor();
      assert.equal(await a.locator("iframe.web-view").count(), 0);
    } else await a.frameLocator("iframe.web-view").getByText("完成").waitFor();
    await a.close();
  }
  console.log("webview: ok");
} finally {
  await browser.close();
}
