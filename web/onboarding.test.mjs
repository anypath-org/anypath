import { seedLegacyPlugins } from "./legacy-plugins.mjs";
import { officialMarket } from "./test-space.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await b.newPage({
    locale: "zh-CN",
    userAgent: "Windows",
    viewport: { width: 1120, height: 740 },
  });
  page.on("pageerror", (e) => {
    throw e;
  });
  page.setDefaultTimeout(4000);
  const seen = [];
  let offline = false;
  // What each space declares (docs/decisions/0012): a home server without
  // mail or device network, a work server with both, and an old server.
  const declared = {
    "a.example.org": {
      application: "anypath",
      accounts: 1,
      name: "家庭服务器",
      register: false,
      reset: false,
      mesh: false,
    },
    "b.example.org": {
      application: "anypath",
      accounts: 1,
      name: "工作服务器",
      register: true,
      reset: true,
      mesh: true,
      terms_url: "https://b.example.org/terms",
    },
    "c.example.org": { application: "anypath", pairing: 1 },
  };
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
      json: declared[url.hostname],
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await officialMarket(page);
  await seedLegacyPlugins(page);
  await page.addInitScript(() => {
    window.opens = [];
    // Leaving a space stops listening to device events.
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        (window.calls ||= []).push([cmd, args]);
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
          if (sessionStorage.getItem("offline")) throw "error sending request";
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
  async function signIn() {
    await page.getByLabel("邮箱").fill("user@example.org");
    await page.getByLabel("密码").fill("test");
    await click("登录");
  }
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
  // The login page follows the declaration: the space's name, and no
  // registration or password reset without mail.
  await page.getByRole("heading", { name: "登录" }).waitFor();
  await page.getByText("家庭服务器", { exact: true }).waitFor();
  assert.equal(await button("注册账号").count(), 0);
  assert.equal(await button("忘记密码").count(), 0);
  assert.equal(await page.getByLabel("用户名").count(), 0);
  await signIn();
  await page.getByRole("heading", { name: "首页" }).waitFor();
  assert.equal(page.url(), "http://tauri.localhost/");
  assert.equal(b.contexts()[0].pages().length, 1);
  // Devices still join and reach each other through the server.
  assert.equal(
    await page.locator("nav").getByRole("button", { name: "我的设备" }).count(),
    0,
  );
  await page
    .getByText("此空间未启用设备组网，设备之间经服务器转发。")
    .waitFor();
  assert.ok(
    await page.evaluate(() =>
      window.calls.some(([cmd]) => cmd === "node_join"),
    ),
  );
  await page.locator("nav").getByRole("button", { name: "设置" }).click();
  await page
    .getByText("此空间未配置发信，请联系空间管理员注销账号。")
    .waitFor();
  await page.locator(".account-summary").getByText("家庭服务器").waitFor();
  assert.equal(await page.evaluate(() => window.removed), undefined);
  assert.equal(
    await page
      .locator("header.bar")
      .getByRole("button", { name: "切换空间" })
      .count(),
    0,
  );
  await page.locator("nav").getByRole("button", { name: "设置" }).click();
  await click("切换空间");
  await page.waitForFunction(() => window.closedScope === "scope-1");
  // Leaving a space opens the server list; there is no local space.
  await button("打开 家庭").waitFor();
  assert.equal(await page.getByText(/本地空间|本地工具|本地模式/).count(), 0);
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
  // A space with mail offers registration and password reset.
  await button("注册账号").waitFor();
  await button("忘记密码").waitFor();
  await click("注册账号");
  await page
    .locator('a[href="https://b.example.org/terms"]')
    .getByText("用户协议")
    .waitFor();
  await click("返回登录");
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
  await click("切换空间");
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
  await page.setViewportSize({ width: 1120, height: 740 });
  // A space this client signed in to opens offline at start, with its
  // plugins and an offline notice instead of the connection error.
  await page.evaluate(() => {
    localStorage.setItem(
      "anypath.spaces.v1",
      JSON.stringify({
        spaces: [{ origin: "https://b.example.org", name: "工作" }],
        last: "https://b.example.org",
        resume: true,
      }),
    );
  });
  await page.reload();
  await signIn();
  await page.getByRole("heading", { name: "首页" }).waitFor();
  offline = true;
  await page.evaluate(() => sessionStorage.setItem("offline", "1"));
  await page.reload();
  await page.getByRole("heading", { name: "首页" }).waitFor();
  await page.locator("header.bar").getByText("离线").waitFor();
  await page.locator("nav").getByRole("button", { name: "插件中心" }).waitFor();
  offline = false;
  await page.evaluate(() => sessionStorage.removeItem("offline"));
  // Back online the server has forgotten this session, so the client asks
  // to sign in again. Signing out forgets the space, so the next offline
  // start does not enter it.
  await page.reload();
  await signIn();
  await page.getByRole("heading", { name: "首页" }).waitFor();
  assert.equal(await page.locator("header.bar").getByText("离线").count(), 0);
  await page.locator("nav").getByRole("button", { name: "设置" }).click();
  await click("退出登录");
  await page.getByLabel("邮箱").waitFor();
  offline = true;
  await page.evaluate(() => sessionStorage.setItem("offline", "1"));
  await page.reload();
  await button("重试连接").waitFor();
  assert.equal(await page.locator("nav").count(), 0);
  offline = false;
  await page.evaluate(() => sessionStorage.clear());
  // Servers from before the account mode cannot sign this client in.
  await page.evaluate(() => {
    localStorage.setItem(
      "anypath.spaces.v1",
      JSON.stringify({
        spaces: [{ origin: "https://c.example.org", name: "旧服务器" }],
        last: "https://c.example.org",
        resume: true,
      }),
    );
  });
  await page.reload();
  await page.getByText(/服务端版本过旧/).waitFor();
  await button("切换空间").waitFor();
  assert.equal(await page.getByLabel("密码").count(), 0);

  // Browsers have no local space either: /?local=1 is an ordinary address
  // and the login page offers no local entry.
  const web = await b.newPage({
    locale: "zh-CN",
    viewport: { width: 1120, height: 740 },
  });
  web.setDefaultTimeout(4000);
  await web.route("https://web.test/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/workspace/info")
      return r.fulfill({ json: declared["a.example.org"] });
    if (path.startsWith("/api/"))
      return r.fulfill({ status: 401, body: "请登录" });
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await web.goto("https://web.test/?local=1");
  await web.getByLabel("邮箱").waitFor();
  assert.equal(await web.getByRole("button", { name: "本地空间" }).count(), 0);
  assert.equal(await web.locator("nav").count(), 0);
  await web.close();
  console.log(
    "Workspace switching, offline recovery, QR, invitation and consent passed",
  );
} finally {
  await b.close();
}
