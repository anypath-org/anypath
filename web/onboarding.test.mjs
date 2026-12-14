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
          if (args.path === "records") return { status: 200, body: "[]" };
          if (args.path === "state")
            return {
              status: 200,
              body: JSON.stringify({
                local: [{ Path: "picture.png", Size: 3 }],
                tasks: {},
                cloud: {},
              }),
            };
          return { status: 204, body: "" };
        }
        if (cmd === "workspace_files")
          return "http://127.0.0.1:39876/random/file";
        if (cmd === "configure_device") {
          (window.configs ||= []).push(args);
          return true;
        }
        if (cmd === "pair_workspace") {
          window.paired = args.id;
          window.initial = args.profile;
        }
        return false;
      },
    };
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const address = page.getByLabel("服务地址");
  const name = page.getByLabel("空间名称");
  await page.goto("http://tauri.localhost/");
  await page.evaluate(() =>
    localStorage.setItem(
      "anypath.cloud.v1.https://a.example.org",
      JSON.stringify({
        account: "family",
        folder: "home",
        auto: "inbox",
        automatic: true,
      }),
    ),
  );
  await address.fill("https://a.example.org/");
  await name.fill("家庭");
  await page.getByRole("checkbox", { name: /自动配对/ }).check();
  await click("连接");
  await page.getByLabel("用户名").fill("user");
  assert.equal(await page.evaluate(() => window.paired), undefined);
  await page.getByLabel("密码").fill("test");
  await click("登录");
  await page.waitForFunction(() => window.paired === "scope-1");
  const cloud = page.locator('nav [title="PikPak"]');
  const files = page.locator('nav [title="本地文件"]');
  const firstPlugin = page.locator(".plugin-list button").first();
  assert.deepEqual(await page.evaluate(() => window.initial), {
    account: "family",
    folder: "home",
    auto: "inbox",
  });
  await cloud.click();
  await page.getByRole("tab", { name: "设置" }).click();
  assert.equal(await page.getByLabel("自动下载目录").inputValue(), "inbox");
  assert(await address.isDisabled());
  await page.getByLabel("保存子目录").fill("saved");
  await click("保存设置");
  await page.waitForFunction(() =>
    window.configs.some(
      (a) => a.owner === "scope-1" && a.profile?.folder === "saved",
    ),
  );
  await click("插件中心");
  await click("撤销 · PikPak");
  await page.waitForFunction(() =>
    window.configs.some((a) => a.owner === "scope-1" && a.profile === null),
  );
  await click("授权 · PikPak");
  await page.waitForFunction(
    () => window.configs.at(-1).profile?.folder === "saved",
  );
  await files.dragTo(cloud);
  assert.equal(await firstPlugin.getAttribute("title"), "本地文件");
  await files.click();
  await click("预览");
  await page
    .locator(
      'img[alt="picture.png"][src^="http://127.0.0.1:39876/random/file?path="]',
    )
    .waitFor();
  await page.waitForFunction(
    () => document.querySelector('img[alt="picture.png"]')?.naturalWidth > 0,
  );
  await page.keyboard.press("Escape");
  const n = await page.evaluate(() => window.requests.length);
  await page.evaluate(() => window.pushEvent("records"));
  await page.waitForFunction(
    (n) => window.requests.slice(n).some((v) => v.path === "records"),
    n,
  );
  assert.equal(page.url(), "http://tauri.localhost/");
  assert.equal(b.contexts()[0].pages().length, 1);
  await click("我的设备");
  await click("关闭自动配对");
  await click("确认断开并返回本地");
  assert.equal(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("anypath.spaces.v1")).spaces[0].pair,
    ),
    false,
  );
  await page.waitForFunction(() => window.closedScope === "scope-1");
  await cloud.waitFor();
  assert.equal(await firstPlugin.getAttribute("title"), "PikPak");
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
    { server: "https://a.example.org", pair: true },
    { server: "https://b.example.org", pair: false },
  ]);
  await page.getByLabel("用户名").waitFor();
  assert.equal(await page.locator('img[alt="picture.png"]').count(), 0);
  assert.equal(await page.evaluate(() => window.paired), "scope-1");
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
  await page.locator("nav").getByRole("button", { name: "数据看板" }).click();
  await button("连接空间").waitFor();
  await click("连接空间");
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
  assert.equal(
    await page.getByRole("checkbox", { name: /自动配对/ }).isChecked(),
    false,
  );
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
