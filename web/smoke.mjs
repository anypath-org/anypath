import { seedLegacyPlugins } from "./legacy-plugins.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const capture = await browser.newPage({
    recordVideo: { dir: process.env.DOWNLOAD_DIR },
  });
  await capture.goto("http://127.0.0.1:8080/");
  await capture.waitForTimeout(2500);
  const video = capture.video();
  await capture.close();
  await video.saveAs(process.env.DOWNLOAD_DIR + "/movie.webm");
  await video.delete();
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  page.setDefaultTimeout(12000);
  page.on("pageerror", console.error);
  await seedLegacyPlugins(page);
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
  for (const endpoint of ["/api/events", "/ws/agent"]) {
    const denied = await page.request.get("http://127.0.0.1:8080" + endpoint, {
      headers: { Authorization: "Bearer " + process.env.WRITE_KEY },
    });
    assert.equal(denied.status(), 401);
  }
  if (process.env.ANYPATH_TEST_CHALLENGE) {
    await page.addInitScript(
      (challenge) =>
        Object.defineProperty(window, "__ANYPATH_PAIR__", { value: challenge }),
      process.env.ANYPATH_TEST_CHALLENGE,
    );
  }
  await page.goto("http://127.0.0.1:8080/");
  await page.locator("form").waitFor();
  assert.equal(await page.locator("[role=alert]").innerText(), "");
  assert.equal(await page.locator("input[name=username]").count(), 1);
  await page.fill("input[name=username]", process.env.ADMIN_USERNAME);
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
  await heading("空间概览");
  if (process.env.ANYPATH_TEST_CHALLENGE)
    await page
      .getByText("设备 在线", { exact: true })
      .first()
      .waitFor({ timeout: 5000 });
  const status = await page.request.get("http://127.0.0.1:8080/api/state");
  assert.equal(status.status(), 200);
  assert.equal(
    status.headers()["x-anypath-transport"],
    process.env.SERVER_URL ? undefined : "poll",
  );
  await navigate("数据看板");
  await page.getByText("测试数据").waitFor();
  const write = async (text) => {
    const response = await page.request.post(
      "http://127.0.0.1:8080/api/records/live",
      {
        headers: { Authorization: "Bearer " + process.env.WRITE_KEY },
        data: { 摘要: text },
      },
    );
    assert.equal(response.status(), 201);
  };
  await write("即时通知");
  await page.getByText("即时通知").waitFor({ timeout: 2500 });
  assert(events >= 2);
  const disconnected = page.waitForResponse((r) =>
    r.url().endsWith("/api/records"),
  );
  await page.evaluate(() => {
    window.blockEvents = true;
    window.liveSocket.close();
  });
  await disconnected;
  await write("离线补读");
  await page.getByText("离线补读").waitFor({ timeout: 6500 });
  await page.evaluate(() => {
    window.blockEvents = false;
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForFunction(
    () => window.liveSocket.readyState === WebSocket.OPEN,
  );
  await write("恢复推送");
  await page.getByText("恢复推送").waitFor({ timeout: 2500 });
  await navigate("设置");
  await page
    .getByRole("button", { name: "退出登录" })
    .waitFor({ timeout: 1500 });
  assert.equal(await page.getByText("检查更新").count(), 0);
  assert.equal(await page.getByText("按键重映射").count(), 0);
  assert.equal(await page.getByText("HTTP 代理").count(), 0);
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
  await page.getByText("HTTP 代理", { exact: true }).waitFor({ timeout: 1500 });
  await page.getByText(/25%/).waitFor();
  await page.getByRole("switch", { name: "启用 HTTP 代理" }).click();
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
  await heading("空间概览");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await navigate("PikPak");
  await page.getByText("测试 图片.png").waitFor();
  if (await page.getByText("下载到电脑").count()) await click("下载到电脑");
  await navigate("本地文件");
  await page.getByText("测试 图片.png").waitFor();
  await page
    .locator(".row")
    .filter({ hasText: "测试 图片.png" })
    .getByText("预览")
    .click();
  await page.waitForFunction(
    () => document.querySelector("img")?.naturalWidth > 0,
  );
  await click("关闭");
  await page
    .locator(".row")
    .filter({ hasText: "movie.webm" })
    .getByText("预览")
    .click();
  await page.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0,
  );
  await page.evaluate(
    () => (document.querySelector("video").currentTime = 1.5),
  );
  await page.waitForFunction(
    () =>
      document.querySelector("video")?.currentTime >= 1.5 &&
      !document.querySelector("video").seeking,
  );
  await click("关闭");
  const r = await page.request.get(
    "http://127.0.0.1:8080/api/file?path=测试%20图片.png",
    { headers: { Range: "bytes=0-19" } },
  );
  assert.equal(r.status(), 206);
  assert.equal((await r.body()).length, 20);
  for (const tab of [
    "首页",
    "PikPak",
    "本地文件",
    "下载任务",
    "我的设备",
    "文件同步",
    "设置",
    "数据看板",
  ]) {
    await navigate(tab);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page.getByText("测试数据").waitFor();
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
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder("搜索页面").waitFor();
  await page.keyboard.insertText("设备");
  await page.keyboard.press("Enter");
  await heading("我的设备");
  await page.route("**/api/state", (route) =>
    route.fulfill({ status: 503, body: "offline" }),
  );
  await page.reload();
  await page.getByText("设备 未连接", { exact: true }).first().waitFor();
  await navigate("数据看板");
  await page.getByText("测试数据").waitFor();
  await navigate("设置");
  assert.equal(await gear.getAttribute("aria-current"), "page");
  await navigate("插件中心");
  await click("停用 · 数据看板");
  await page.reload();
  await heading("空间概览");
  assert.equal(await page.getByText("近期记录", { exact: true }).count(), 0);
  assert.equal(
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "数据看板" })
      .count(),
    0,
  );
  await navigate("插件中心");
  await click("启用 · 数据看板");
  await navigate("数据看板");
  await page.getByText("测试数据").waitFor();
  await navigate("设置");
  await click("退出登录");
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
  const mac = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await seedLegacyPlugins(mac);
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
  await mac.goto("http://127.0.0.1:8080/?local=1");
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
  // macOS and Linux update in the app; there is no proxy setting there.
  await mac.locator('nav [title="设置"]').click();
  await mac.getByText("AnyPath 1.0.7").waitFor();
  await mac.getByRole("heading", { name: "软件更新" }).waitFor();
  await mac.getByText("已是最新版本").waitFor();
  assert.equal(await mac.getByText("HTTP 代理").count(), 0);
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
