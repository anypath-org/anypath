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
    seen.push(url.href);
    if (offline) return r.abort();
    return r.fulfill({
      json: { application: "anypath", pairing: 1 },
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.addInitScript(() => {
    window.opens = [];
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (cmd === "plugin:deep-link|get_current") {
          const links = JSON.parse(sessionStorage.getItem("launch") || "null");
          if (links) await new Promise((r) => setTimeout(r, 650));
          return links;
        }
        if (cmd === "open_workspace") window.opens.push(args);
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
  await page.getByRole("checkbox", { name: /自动配对/ }).check();
  await click("连接");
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
  await page.reload();
  await page.waitForFunction(() => window.opens.length === 1);
  assert.equal(
    await page.evaluate(() => window.opens[0].server),
    "https://b.example.org",
  );
  offline = true;
  await page.reload();
  await button("重试连接").waitFor();
  assert.deepEqual(await page.evaluate(() => window.opens), []);
  await page.setViewportSize({ width: 360, height: 740 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  offline = false;
  await click("重试连接");
  await page.waitForFunction(() => window.opens.length === 1);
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
