import { seedLegacyPlugins } from "./legacy-plugins.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await b.newPage({
    userAgent: "Windows",
    viewport: { width: 1120, height: 740 },
  });
  page.on("pageerror", (e) => {
    throw e;
  });
  page.setDefaultTimeout(4000);
  const seen = [];
  let offline = false;
  await page.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.hostname === "tauri.localhost")
      return r.fulfill({
        path:
          "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
      });
    if (
      url.origin === "http://127.0.0.1:39876" &&
      url.pathname === "/random/file"
    )
      return r.fulfill({ path: "web/src-tauri/icons/32x32.png" });
    seen.push(url.href);
    if (offline) return r.abort();
    return r.fulfill({
      json: { application: "anypath", pairing: 1 },
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await seedLegacyPlugins(page);
  await page.addInitScript(() => {
    window.opens = [];
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (cmd === "plugin:deep-link|get_current") {
          const links = JSON.parse(sessionStorage.getItem("launch") || "null");
          if (links) await new Promise((r) => setTimeout(r, 650));
          return links;
        }
        if (cmd === "open_workspace") {
          window.opens.push(args);
          return "scope-" + window.opens.length;
        }
        if (cmd === "workspace_events") {
          window.pushEvent = (data) => args.events.onmessage(data);
          return new Promise((resolve) => {
            window.closeStream = resolve;
          });
        }
        if (cmd === "close_workspace") {
          window.closeStream?.();
          window.closedScope = args.id;
        }
        if (cmd === "workspace_request") {
          (window.requests ||= []).push(args);
          if (args.path === "login") window.loggedIn = args.id;
          if (window.loggedIn !== args.id)
            return { status: 401, body: "请登录" };
          return { status: 204, body: "" };
        }
        if (
          ["workspace_files", "configure_device", "pair_workspace"].includes(
            cmd,
          )
        )
          window.removed = cmd;
        return false;
      },
    };
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const address = page.getByLabel("服务地址");
  const name = page.getByLabel("空间名称");
  await page.goto("http://tauri.localhost/");
  await address.fill("https://a.example.org/");
  await name.fill("家庭");
  // Connecting a space no longer offers to pair this computer.
  assert.equal(
    await page.getByRole("checkbox", { name: /自动配对/ }).count(),
    0,
  );
  await click("连接");
  await page.getByLabel("用户名").fill("user");
  await page.getByLabel("密码").fill("test");
  await click("登录");
  await page.getByRole("heading", { name: "空间概览" }).waitFor();
  assert.equal(page.url(), "http://tauri.localhost/");
  assert.equal(b.contexts()[0].pages().length, 1);
  assert.equal(
    await page.locator("nav").getByRole("button", { name: "我的设备" }).count(),
    0,
  );
  assert.equal(await page.evaluate(() => window.removed), undefined);
  assert.equal(
    await page.locator("header.bar").getByRole("button", { name: "切换空间" }).count(),
    0,
  );
  await page.locator("nav").getByRole("button", { name: "设置" }).click();
  await click("返回本地空间");
  await page.waitForFunction(() => window.closedScope === "scope-1");
  await click("分享 家庭");
  const qr = page.getByAltText("空间邀请二维码");
  await qr.waitFor();
  const image = Buffer.from(
    (await qr.getAttribute("src")).split(",")[1],
    "base64",
  );
  const link = await page.getByLabel("邀请链接").inputValue();
  assert(!link.includes("pair"));
  await click("关闭");
  await click("添加空间");
  await address.fill("https://b.example.org");
  await name.fill("公司");
  await click("保存");
  await click("编辑 公司");
  await name.fill("工作");
  await click("保存");
  await click("打开 工作");
  await page.waitForFunction(() => window.opens.length === 2);
  assert.deepEqual(await page.evaluate(() => window.opens), [
    { server: "https://a.example.org" },
    { server: "https://b.example.org" },
  ]);
  await page.getByLabel("用户名").waitFor();
  assert.ok(seen.every((url) => url.endsWith("/workspace/info")));
  await page.reload();
  await page.waitForFunction(() => window.opens.length === 1);
  assert.equal(
    await page.evaluate(() => window.opens[0].server),
    "https://b.example.org",
  );
  offline = true;
  await page.reload();
  await button("重试连接").waitFor();
  await button("打开 工作").waitFor();
  assert.deepEqual(await page.evaluate(() => window.opens), []);
  await page.setViewportSize({ width: 360, height: 740 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  offline = false;
  await click("打开 工作");
  await page.waitForFunction(() => window.opens.length === 1);
  await click("本地空间");
  await click("移除 家庭");
  await click("确认移除");
  await click("扫码加入");
  await page
    .getByLabel("二维码图片")
    .setInputFiles({ name: "space.png", mimeType: "image/png", buffer: image });
  await page.getByText(/请先核对邀请来源/).waitFor();
  assert.equal(await address.inputValue(), "https://a.example.org");
  assert.equal(await name.inputValue(), "家庭");
  const count = seen.length;
  await page.evaluate(
    (link) => sessionStorage.setItem("launch", JSON.stringify([link])),
    link,
  );
  await page.reload();
  await page.getByText(/请先核对邀请来源/).waitFor();
  await page.waitForTimeout(550);
  assert.equal(
    seen.length,
    count,
    "incoming link must suppress automatic reconnect",
  );
  assert.equal(await name.inputValue(), "家庭");
  await click("取消");
  await page.getByRole("checkbox", { name: /启动时/ }).uncheck();
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await button("打开 工作").waitFor();
  await page.waitForTimeout(500);
  assert.equal(seen.length, count);
  console.log(
    "Workspace switching, offline recovery, QR, invitation and consent passed",
  );
} finally {
  await b.close();
}
