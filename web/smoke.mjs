import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { officialMarket } from "./test-space.mjs";
// The confirm button names what happens: 安装, 升级到 x, 重新安装 or 降级到 x.
// scripts/local.sh starts the test space on ANYPATH_PORT.
const base = `http://127.0.0.1:${process.env.ANYPATH_PORT || 8080}`;
const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 360, height: 740 },
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", console.error);
  await officialMarket(page);
  let events = 0;
  page.on("websocket", (ws) => {
    if (ws.url().endsWith("/api/events"))
      ws.on("framereceived", () => events++);
  });
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        if (window.blockEvents) throw new Error("simulated offline");
        super(...args);
        window.liveSocket = this;
      }
    };
  });
  // Signed-out requests get nothing, and the removed interfaces are gone.
  for (const endpoint of ["/api/events", "/api/session"]) {
    const denied = await page.request.get(base + endpoint);
    assert.equal(denied.status(), 401);
  }
  await page.goto(base + "/");
  await page.locator("form").waitFor();
  assert.equal(await page.locator("[role=alert]").innerText(), "");
  // Account mode without mail: sign in only (docs/decisions/0012).
  await page.getByText("本机测试空间", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "注册账号" }).count(), 0);
  await page.fill("input[name=email]", process.env.TEST_EMAIL);
  await page.fill("input[name=password]", process.env.TEST_PASSWORD);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("登录");
  const heading = (name) =>
    page
      .getByRole("heading", { name, exact: true, level: 1 })
      .waitFor({ timeout: 4000 });
  const navigate = async (name) => {
    const menu = page.getByRole("button", { name: "打开导航" });
    if (await menu.isVisible()) await menu.click();
    await page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
  };
  await heading("首页");
  // Records, downloads and device pairing were removed with their plugins.
  for (const [method, path] of [
    ["post", "/api/records/news"],
    ["post", "/api/download?path=a"],
    ["post", "/api/refresh"],
    ["post", "/api/device/pair"],
  ]) {
    const gone = await page.request[method](base + path, {
      data: {},
    });
    assert.ok([404, 405].includes(gone.status()), path + " " + gone.status());
  }
  assert.equal((await page.request.get(base + "/api/session")).status(), 204);
  await page.waitForFunction(
    () => window.liveSocket?.readyState === WebSocket.OPEN,
  );
  // An imported page plugin works in a self-hosted space.
  const key = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey;
  await navigate("插件中心");
  await page.getByLabel("导入插件").setInputFiles({
    name: "plugin.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify(
        pack(
          {
            apiVersion: 1,
            id: "org.example.smoke",
            name: "测试指南",
            description: "冒烟测试",
            version: "1.0.0",
            view: "page",
            icon: "book",
            permissions: [],
            blocks: [{ type: "text", title: "目录", body: "测试数据" }],
          },
          key,
        ),
      ),
    ),
  });
  await click(confirmInstall);
  await navigate("测试指南");
  await page.getByText("测试数据").waitFor();
  // The event stream reconnects after an interruption.
  assert(events >= 1);
  await page.evaluate(() => {
    window.blockEvents = true;
    window.liveSocket.close();
  });
  await page.evaluate(() => {
    window.blockEvents = false;
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForFunction(
    () => window.liveSocket.readyState === WebSocket.OPEN,
  );
  await navigate("设置");
  await page
    .getByRole("button", { name: "退出登录" })
    .waitFor({ timeout: 1500 });
  assert.equal(await page.getByText("检查更新").count(), 0);
  assert.equal(await page.getByText("按键重映射").count(), 0);
  assert.equal(await page.getByRole("button", { name: "网络代理" }).count(), 0);
  await page.evaluate(() => {
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === "read_proxy" && window.modern)
          return { enabled: false, address: "" };
        if (command === "save_proxy") {
          window.proxy = args.settings;
          throw "代理连接失败，请检查地址和端口";
        }
        if (command === "update_progress" && window.modern)
          return window.statusMock;
        if (command === "plugin:app|version") return "0.0.7";
        if (command === "check_updates") {
          await new Promise((resolve) => setTimeout(resolve, 350));
          return "已是最新版本";
        }
        throw Error(command);
      },
    };
  });
  await navigate("首页");
  await navigate("设置");
  await page.getByText("AnyPath 0.0.7").waitFor({ timeout: 1800 });
  await click("检查更新");
  assert(await page.getByRole("button", { name: "检查中…" }).isDisabled());
  await page.getByText("已是最新版本").waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  // Adding a bridge after an ordinary web page loads must not grant native capabilities.
  assert.equal(await page.locator('nav [title="按键重映射"]').count(), 0);
  await page.evaluate(() => {
    window.modern = true;
    window.statusMock = {
      stage: "download",
      received: 1048576,
      total: 4194304,
      version: "0.9.0",
    };
  });
  await navigate("首页");
  await navigate("设置");
  await page
    .getByRole("button", { name: "网络代理", exact: true })
    .click({ timeout: 1500 });
  await page.getByText(/25%/).waitFor();
  await page.getByRole("switch", { name: "AnyPath 使用此代理" }).click();
  await page.getByLabel("代理地址").fill("127.0.0.1:7890");
  await click("保存并重启");
  await page.getByText(/代理连接失败/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.proxy), {
    enabled: true,
    address: "127.0.0.1:7890",
  });
  await page.evaluate(
    () =>
      (window.statusMock = { stage: "failed", message: "下载超时，请重试" }),
  );
  await page.getByText(/下载超时/).waitFor();
  assert(
    await page.getByRole("button", { name: "重试", exact: true }).isEnabled(),
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await click("深色");
  await page.reload();
  await heading("首页");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  for (const tab of ["首页", "测试指南", "插件中心", "设置"]) {
    await navigate(tab);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.ok((await page.locator("aside").boundingBox()).width <= 72);
  assert.equal(
    await page.locator("nav button").first().getAttribute("title"),
    "首页",
  );
  assert.equal(await page.locator(".window-controls").count(), 0);
  assert.equal(await page.locator('aside [title="退出"]').count(), 0);
  const gear = page.locator('nav [title="设置"]');
  assert.ok((await gear.boundingBox()).y > 730);
  const before = await gear.boundingBox();
  await page.evaluate(() =>
    document.body.append(document.createElement("anypath-update-notice")),
  );
  assert.deepEqual(await gear.boundingBox(), before);
  await page.locator("anypath-update-notice").evaluate((el) => el.remove());
  // Quick navigation is gone: the shortcut opens nothing, and the home page
  // lists devices and every enabled feature.
  await navigate("首页");
  await page.keyboard.press("Control+k");
  assert.equal(await page.getByPlaceholder(/搜索页面/).count(), 0);
  assert.equal(await page.locator("aside .find").count(), 0);
  assert.equal(
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "我的设备" })
      .count(),
    0,
  );
  await page.getByRole("heading", { name: "我的设备" }).waitFor();
  await page.getByRole("button", { name: "打开 测试指南" }).click();
  await heading("测试指南");
  await navigate("设置");
  assert.equal(await gear.getAttribute("aria-current"), "page");
  await navigate("插件中心");
  await click("停用 · 测试指南");
  await page.reload();
  await heading("首页");
  // With nothing enabled the home page says so and still links the plugin
  // center; there is no separate "add" card.
  await page.getByText("还没有启用功能，可在插件中心安装。").waitFor();
  assert.equal(await page.locator(".features li").count(), 0);
  await page.getByRole("button", { name: "管理插件" }).waitFor();
  assert.equal(
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "测试指南" })
      .count(),
    0,
  );
  await navigate("设置");
  // Signing out reloads the page itself; wait for that before reloading.
  await Promise.all([page.waitForEvent("load"), click("退出登录")]);
  await page.locator("form").waitFor();
  await page.addInitScript(() => {
    window.calls = [];
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        window.calls.push([cmd, args?.value]);
        return false;
      },
    };
  });
  await page.reload();
  await click("最小化");
  await click("最大化");
  await click("关闭窗口");
  const calls = await page.evaluate(() => window.calls);
  assert.ok(
    calls.some(
      ([cmd, value]) =>
        cmd === "plugin:window|set_decorations" && value === false,
    ),
  );
  for (const action of ["minimize", "toggle_maximize", "close"])
    assert.ok(calls.some(([cmd]) => cmd === "plugin:window|" + action));
  const mac = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1280, height: 800 },
  });
  await officialMarket(mac);
  await mac.addInitScript(() => {
    window.calls = [];
    window.updateStatus = { stage: "current", message: "已是最新版本" };
    window.__ANYPATH_OS__ = "macos";
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd) => {
        window.calls.push(cmd);
        if (cmd === "plugin:app|version") return "1.0.7";
        if (cmd === "read_update_source")
          return {
            settings: { mode: "official" },
            official: "https://releases.anypath.org",
            officialKey: "key",
            installer: null,
          };
        if (cmd === "update_progress") return window.updateStatus;
        if (cmd === "check_updates") return "正在检查更新";
        if (cmd === "read_proxy") throw Error("unavailable");
        return false;
      },
    };
  });
  await mac.goto(base + "/");
  await mac.fill("input[name=email]", process.env.TEST_EMAIL);
  await mac.fill("input[name=password]", process.env.TEST_PASSWORD);
  await mac.getByRole("button", { name: "登录", exact: true }).click();
  await mac.locator("aside nav").waitFor();
  assert.ok(
    await mac.evaluate(() =>
      document.documentElement.classList.contains("mac"),
    ),
  );
  assert.equal(await mac.locator(".window-controls").count(), 0);
  assert.equal(
    await mac.locator('aside[data-tauri-drag-region="deep"]').count(),
    1,
  );
  assert.equal(
    await mac.locator('header.bar[data-tauri-drag-region="deep"]').count(),
    1,
  );
  assert.ok((await mac.locator("aside .brand").boundingBox()).y >= 50);
  assert.ok(
    !(await mac.evaluate(() => window.calls)).includes(
      "plugin:window|set_decorations",
    ),
  );
  // A host that does not answer read_proxy shows no proxy setting.
  await mac.locator('nav [title="设置"]').click();
  await mac.getByText("AnyPath 1.0.7").waitFor();
  await mac.getByRole("heading", { name: "软件更新" }).waitFor();
  await mac.getByText("已是最新版本").waitFor();
  assert.equal(await mac.getByRole("button", { name: "网络代理" }).count(), 0);
  await mac.getByRole("button", { name: "检查更新" }).click();
  await mac.waitForFunction(() => window.calls.includes("check_updates"));
  // A DEB install only learns about the release and links to the website.
  await mac.evaluate(() => {
    window.updateStatus = {
      stage: "manual",
      version: "1.0.10",
      message: "有新版本可用，请从官网下载安装包",
    };
  });
  await mac.getByText("有新版本可用，请从官网下载安装包").waitFor();
  assert.equal(
    await mac.getByRole("link", { name: "前往官网下载" }).getAttribute("href"),
    "https://anypath.org/#downloads",
  );
  await mac.close();
  console.log("Smoke passed");
} finally {
  await browser.close();
}
