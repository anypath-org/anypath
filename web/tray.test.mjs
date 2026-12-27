// Plugins in the tray menu (openspec/changes/tray-plugin-menu). A mock
// desktop shell records tray_plugins and fires tray-open as a menu choice.
import { nativeSpace } from "./test-space.mjs";
import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const signer = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
}).privateKey;
const plugin = (id, name) => ({
  apiVersion: 1,
  view: "web",
  id,
  name,
  version: "1.0.0",
  description: "托盘菜单测试",
  permissions: [],
  html: `<!doctype html><html><body><p>${name}页面</p></body></html>`,
});
const timer = plugin("org.example.timer", "番茄钟");
const files = plugin("org.example.files", "文件");
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, signer))),
});

const page = await browser.newPage({
  locale: "zh-CN",
  viewport: { width: 1000, height: 760 },
});
page.setDefaultTimeout(5000);
page.on("pageerror", (error) => {
  throw error;
});
await page.route("**/*", (r) => {
  const u = new URL(r.request().url());
  if (u.host !== "tauri.localhost") return r.abort();
  return r.fulfill({
    path: "web/dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
  });
});
await page.addInitScript(() => {
  if (window !== top) return;
  window.__ANYPATH_OS__ = "macos";
  window.menus = [];
  window.callbacks = {};
  window.listeners = {};
  let next = 1;
  window.choose = (id) =>
    window.callbacks[window.listeners["tray-open"]]?.({
      event: "tray-open",
      id: 1,
      payload: id,
    });
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" } },
    transformCallback(fn) {
      const id = next++;
      window.callbacks[id] = fn;
      return id;
    },
    invoke: async (cmd, args) => {
      switch (cmd) {
        case "plugin:event|listen":
          window.listeners[args.event] = args.handler;
          return args.handler;
        case "plugin:event|unlisten":
        case "plugin:deep-link|get_current":
        case "activate_shortcuts":
        case "plugins_space":
        case "hotkeys_set":
          return cmd === "hotkeys_set" ? [] : null;
        case "plugins_state":
          return [];
        case "plugin:app|version":
          return "1.0.0";
        case "update_progress":
          return { stage: "current", message: "已是最新版本" };
        case "tray_plugins":
          window.menus.push(args.plugins.map((p) => p.id + " " + p.name));
          return null;
        default:
          throw Error("unavailable");
      }
    },
  };
});
await nativeSpace(page);
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
const menu = () => page.evaluate(() => JSON.stringify(window.menus.at(-1)));
const expect = (list) =>
  page.waitForFunction(
    (want) => JSON.stringify(window.menus.at(-1)) === want,
    JSON.stringify(list),
  );
async function install(m) {
  await click("插件中心");
  await page.getByLabel("导入插件").setInputFiles(file(m));
  await click(confirmInstall);
  await page.getByRole("dialog").waitFor({ state: "detached" });
}
try {
  await page.goto("http://tauri.localhost/");
  await page.locator("header.bar h1").waitFor();
  // 没有插件时菜单只有原来两项
  await expect([]);

  // 安装后按侧栏顺序列出
  await install(timer);
  await install(files);
  await expect([
    "plugin:org.example.timer 番茄钟",
    "plugin:org.example.files 文件",
  ]).catch(async (e) => {
    console.log(await menu());
    throw e;
  });

  // 侧栏调整顺序后菜单跟着变
  await page
    .getByRole("group", { name: "插件" })
    .getByRole("button", { name: "文件" })
    .press("Alt+ArrowUp");
  await expect([
    "plugin:org.example.files 文件",
    "plugin:org.example.timer 番茄钟",
  ]);

  // 选择菜单项跳转到插件页
  await page.waitForFunction(() => window.listeners["tray-open"]);
  await page.evaluate(() => window.choose("plugin:org.example.timer"));
  await page.locator("header.bar h1").getByText("番茄钟").waitFor();
  await page
    .frameLocator("iframe.web-view:not(.background)")
    .getByText("番茄钟页面")
    .waitFor();
  console.log("Tray menu plugins passed");
} finally {
  await browser.close();
}
