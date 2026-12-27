// Native plugins that use the internet choose their own proxy
// (openspec plugin-proxy).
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
      size: 10,
      sha256: "0".repeat(64),
    },
  },
  ...extra,
});
const everywhere = ["web", "windows", "macos", "linux", "android"];
const drive = (version) =>
  manifest("org.example.drive", "网盘", version, {
    network: true,
    platforms: everywhere,
  });
const quiet = manifest("org.example.quiet", "安静", "1.0.0");
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, key))),
});
async function client(context, os, proxy) {
  const p = await context.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await p.addInitScript(
    ([fp, os, proxy]) => {
      window.__ANYPATH_ARCH__ = "x86_64";
      window.__ANYPATH_OS__ = os;
      window.__ANYPATH_TEST_PUBLISHER__ = fp;
      window.calls = [];
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          if (window !== top) throw Error("refused");
          window.calls.push([cmd, args]);
          if (cmd === "read_proxy") {
            if (!proxy) throw "Command read_proxy not found";
            return proxy;
          }
          if (cmd === "plugins_state") return [];
          return null;
        },
      };
    },
    [fingerprint, os, proxy ?? null],
  );
  await nativeSpace(p);
  await p.goto("http://tauri.localhost/");
  return p;
}
async function center(p) {
  if (p.viewportSize().width < 851)
    await p.getByRole("button", { name: "打开导航" }).click();
  await p
    .getByRole("button", { name: "插件中心", exact: true })
    .first()
    .click();
}
async function add(p, m) {
  await p.getByLabel("导入插件").setInputFiles(file(m));
  const ok = p.getByRole("button", { name: confirmInstall });
  await ok.waitFor();
  const text = await p.getByRole("dialog").innerText();
  await ok.click();
  // The button reads 处理中… while the package is stored.
  await p.getByRole("dialog").waitFor({ state: "detached" });
  return text;
}
async function details(p, name) {
  await p
    .locator(".plugin-tabs")
    .getByRole("button", { name: "已安装", exact: true })
    .click();
  await p.getByRole("button", { name: "详情 · " + name }).click();
  return p.getByRole("dialog");
}
// What the device program was last told, by plugin.
const told = (p) =>
  p.evaluate(() =>
    Object.fromEntries(
      window.calls
        .filter(([c]) => c === "plugins_space")
        .at(-1)[1]
        .plugins.map((x) => [
          JSON.parse(atob(x.package.payload).replace(/[^\x20-\x7e]/g, "")).id,
          x.network ?? null,
        ]),
    ),
  );
const size = { width: 1080, height: 780 };

try {
  // ---- The address is saved, AnyPath itself connects directly ----
  const context = await browser.newContext({ locale: "zh-CN", viewport: size });
  let p = await client(context, "linux", {
    enabled: false,
    address: "http://127.0.0.1:7890",
  });
  await center(p);
  assert.match(await add(p, drive("1.0.0")), /程序会访问互联网/);
  assert.doesNotMatch(await add(p, quiet), /程序会访问互联网/);
  let d = await details(p, "安静");
  assert.equal(await d.getByRole("radio").count(), 0, "uses no internet");
  await d.getByRole("button", { name: "关闭详情" }).click();
  d = await details(p, "网盘");
  assert.ok(await d.getByRole("radio", { name: "跟随 AnyPath" }).isChecked());
  await d.getByText("AnyPath 当前直连").waitFor();
  await d.getByRole("radio", { name: "走代理" }).click();
  await d.getByText("http://127.0.0.1:7890").waitFor();
  // Only the choice goes out; the host fills in the address.
  assert.deepEqual(await told(p), {
    "org.example.drive": "proxy",
    "org.example.quiet": null,
  });
  await d.getByRole("button", { name: "关闭详情" }).click();
  // An update and a restart keep the choice.
  await add(p, drive("1.1.0"));
  assert.equal((await told(p))["org.example.drive"], "proxy");
  await p.close();
  p = await client(context, "linux", {
    enabled: true,
    address: "http://127.0.0.1:7890",
  });
  await center(p);
  d = await details(p, "网盘");
  assert.ok(await d.getByRole("radio", { name: "走代理" }).isChecked());
  assert.equal((await told(p))["org.example.drive"], "proxy");
  await d.getByRole("radio", { name: "直连" }).click();
  assert.equal((await told(p))["org.example.drive"], "direct");
  await d.getByRole("radio", { name: "跟随 AnyPath" }).click();
  await d.getByText("AnyPath 当前使用代理 http://127.0.0.1:7890").waitFor();
  assert.equal((await told(p))["org.example.drive"], null);
  await context.close();

  // ---- 没有代理地址 ----
  const bare = await browser.newContext({ locale: "zh-CN", viewport: size });
  p = await client(bare, "linux", { enabled: false, address: "" });
  await center(p);
  await add(p, drive("1.0.0"));
  d = await details(p, "网盘");
  assert.ok(await d.getByRole("radio", { name: "走代理" }).isDisabled());
  await d.getByText(/「设置」的「网络代理」/).waitFor();
  await bare.close();

  // ---- Android runs only the view: nothing to choose ----
  const phone = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 400, height: 800 },
    userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36",
  });
  p = await client(phone, "android");
  await center(p);
  assert.doesNotMatch(await add(p, drive("1.0.0")), /程序会访问互联网/);
  d = await details(p, "网盘");
  assert.equal(await d.getByRole("radio").count(), 0);
  await phone.close();
  console.log("plugin-proxy: ok");
} finally {
  await browser.close();
}
