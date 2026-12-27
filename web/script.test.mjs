import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import { readFileSync } from "node:fs";
import {
  browserSlot,
  nativeSlot,
  nativeSpace,
  serveSpace,
} from "./test-space.mjs";
// The confirm button names what happens: 安装, 升级到 x, 重新安装 or 降级到 x.
const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1080, height: 780 },
  });
  p.setDefaultTimeout(4500);
  const key = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey;
  const requests = [],
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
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
  const tool = {
    id: "org.example.toolbox",
    name: "测试工具",
    description: "隔离检查",
    version: "1.0.0",
    view: "script",
    apiVersion: 1,
    permissions: ["storage", "file.pick", "clipboard.write"],
    html: '<textarea name="data"></textarea><button data-action="go">换算</button><button data-action="read">选文件</button><button data-action="deny">未授权操作</button><button data-action="copy">复制测试</button><img src="https://blocked.test/img"><script>window.leak=1</script>',
    css: ".ok { color: #176352; font-weight: 700; background-image: url(https://blocked.test/css); }",
    js: `if ([typeof window,typeof fetch,typeof document,typeof localStorage,typeof postMessage,typeof __TAURI_INTERNALS__].some(s=>s!=='undefined'))throw Error('not isolated');
 if(anypath.storage.get())anypath.render('<b>已恢复 '+anypath.escape(anypath.storage.get())+'</b>');
 anypath.on('go',({data})=>{anypath.storage.set(data);anypath.render('<p class="ok" onclick="window.leak=1">结果 '+anypath.escape(data)+'</p>')});
 anypath.on('read',()=>anypath.request('file.pick','',value=>anypath.render('<p>读取 '+anypath.escape(value)+'</p>')));
 anypath.on('copy',()=>anypath.request('clipboard.write','样本文字',()=>{}));
 anypath.on('deny',()=>anypath.request('clipboard.read','',()=>{}));`,
  };
  async function upload(m) {
    await p.getByLabel("导入插件").setInputFiles({
      name: "plugin.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pack(m, key))),
    });
    await click(confirmInstall);
  }
  await click("插件中心");
  await upload(tool);
  await click(tool.name);
  await click("选文件");
  await p.getByLabel("选择文本文件").setInputFiles({
    name: "private.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("alpha"),
  });
  await p.getByText("读取 alpha").waitFor();
  await click("首页");
  await click(tool.name);
  await click("未授权操作");
  await p.getByText("未授权的插件操作").waitFor();
  await click("首页");
  await click(tool.name);
  await click("复制测试");
  await p.getByRole("dialog").getByText("样本文字").waitFor();
  await click("取消");
  await p.locator(".script-view textarea").fill("北京<1>");
  await click("换算");
  const result = p.getByText("结果 北京<1>");
  await result.waitFor();
  assert.equal(
    await result.evaluate((el) => getComputedStyle(el).color),
    "rgb(23, 99, 82)",
  );
  assert.equal(await p.evaluate(() => window.leak), undefined);
  assert.deepEqual(requests, []);
  await p.reload();
  await click(tool.name);
  await p.getByText("已恢复 北京<1>").waitFor();
  await click("插件中心");
  await click("详情 · " + tool.name);
  await click("收回权限 · " + tool.name);
  await click("关闭详情");
  await click(tool.name);
  assert.equal(await p.locator(".script-view").count(), 0);
  await click("插件中心");
  await click("详情 · " + tool.name);
  await click("授权 · " + tool.name);
  await click("关闭详情");
  await upload({ ...tool, version: "1.0.1", js: "while(true){}" });
  await click(tool.name);
  await p.getByText("插件暂时无法运行").waitFor();
  assert.match(
    await p.evaluate((slot) => localStorage.getItem(slot), browserSlot),
    /北京/,
  );
  await click("插件中心");
  await click("详情 · " + tool.name);
  await click("卸载 · " + tool.name);
  await click("卸载");
  assert.equal(await button(tool.name).count(), 0);
  assert(
    !(await p.evaluate(
      (slot) => localStorage.getItem(slot).includes("北京"),
      browserSlot,
    )),
  );
  const dir = new URL("../examples/text-tool/", import.meta.url);
  const src = (f) => readFileSync(new URL(f, dir), "utf8");
  const demo = {
    ...JSON.parse(src("manifest.json")),
    html: src("index.html"),
    css: src("style.css"),
    js: src("main.js"),
  };
  await upload(demo);
  await click(demo.name);
  await click("识别二维码");
  await p.getByLabel("选择二维码图片").setInputFiles({
    name: "sample.png",
    mimeType: "image/png",
    buffer: await QRCode.toBuffer("QR-123"),
  });
  await p.getByText("已导入，请确认后再保存").waitFor();
  assert.equal(await p.locator(".script-view textarea").inputValue(), "QR-123");
  await click("保存草稿");
  await p.getByText("草稿已保存").waitFor();
  await p.reload();
  await click(demo.name);
  await p.getByText("已恢复草稿").waitFor();
  assert.equal(await p.locator(".script-view textarea").inputValue(), "QR-123");
  await click("插件中心");
  // run(a, b) = a * b, the restricted i32 module accepted by script views.
  const wasm = "AGFzbQEAAAABBwFgAn9/AX8DAgEABwcBA3J1bgAACgkBBwAgACABbAs=";
  await upload({
    ...tool,
    wasm,
    permissions: [],
    js: 'anypath.render("<b>计算 "+anypath.calculate(6,7)+"</b>")',
  });
  await click(tool.name);
  await p.getByText("计算 42").waitFor();
  assert.deepEqual(requests, []);
  const a = await browser.newPage({
    locale: "zh-CN",
    userAgent: "Android",
    viewport: { width: 360, height: 760 },
  });
  a.setDefaultTimeout(4500);
  await a.route("http://tauri.localhost/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await a.addInitScript(
    ({ source, slot }) => {
      window.activity = [];
      window.__ANYPATH_ARCH__ = "aarch64";
      window.__ANYPATH_OS__ = "android";
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          if (cmd.startsWith("plugin:clipboard-manager|")) {
            window.activity.push([cmd, args?.text]);
            return "Android 文字";
          }
          return false;
        },
      };
      localStorage.setItem(
        slot,
        JSON.stringify({
          schema: 2,
          plugins: [
            {
              current: { source },
              enabled: true,
              grants: [
                "storage",
                "file.pick",
                "clipboard.read",
                "clipboard.write",
                "qr.scan",
              ],
            },
          ],
        }),
      );
    },
    { source: pack(demo, key), slot: nativeSlot },
  );
  await nativeSpace(a);
  await a.goto("http://tauri.localhost/");
  const tap = (name) =>
    a.getByRole("button", { name, exact: true }).first().click();
  await tap("打开导航");
  await tap(demo.name);
  await tap("粘贴");
  assert.deepEqual(await a.evaluate(() => window.activity), []);
  await tap("允许读取");
  await a.getByText("已导入，请确认后再保存").waitFor();
  await tap("复制");
  await tap("确认复制");
  await a.getByText("已复制").waitFor();
  assert.deepEqual(await a.evaluate(() => window.activity), [
    ["plugin:clipboard-manager|read_text", undefined],
    ["plugin:clipboard-manager|write_text", "Android 文字"],
  ]);
  assert(
    await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await a.close();
  console.log("脚本视图、隔离、授权、文件、存储、超时停止和卸载通过");
} finally {
  await browser.close();
}
