// The page shown while a space opens (openspec/changes/workspace-onboarding).
// Set SHOTS to a directory to keep screenshots of every state.
import { nativeSpace } from "./test-space.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
// `mode` decides how the space answers the session check: hang, fail or ok.
async function client(mode, options = {}) {
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 360, height: 760 },
    ...options,
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.clock.install();
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.host !== "tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
    });
  });
  await page.addInitScript(() => {
    window.__ANYPATH_OS__ = "android";
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd) => {
        if (cmd === "plugin:deep-link|get_current") return null;
        throw Error("unavailable");
      },
    };
  });
  await nativeSpace(page);
  await page.addInitScript((mode) => {
    window.mode = mode;
    window.checks = 0;
    const inner = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd === "workspace_request" && args.path === "session") {
        window.checks++;
        if (window.mode === "hang") return new Promise(() => {});
        if (window.mode === "fail") throw "offline";
      }
      return inner(cmd, args);
    };
  }, mode);
  await page.goto("http://tauri.localhost/");
  return page;
}
const shot = (page, name) =>
  process.env.SHOTS &&
  page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const top = async (page) =>
  (await page.locator(".connecting img").boundingBox()).y;
try {
  const slow = await client("hang");
  await slow.getByRole("heading", { name: "演示空间" }).waitFor();
  await slow.getByRole("progressbar", { name: "正在连接" }).waitFor();
  assert.equal(await slow.getByRole("button").count(), 0);
  const before = await top(slow);
  await shot(slow, "start");
  await slow.clock.runFor(4100);
  await slow.getByText("连接时间较长，请稍候").waitFor();
  assert.equal(await top(slow), before, "the logo stays in place");
  await shot(slow, "slow");
  await button(slow, "切换空间").click();
  await button(slow, "打开 演示空间").waitFor();
  await slow.close();

  const down = await client("fail", { colorScheme: "dark" });
  await down.getByRole("alert").getByText("无法连接空间").waitFor();
  assert.equal(await down.getByRole("progressbar").count(), 0);
  await button(down, "切换空间").waitFor();
  assert.equal(await top(down), before);
  assert.ok(
    await down.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await shot(down, "failed-dark");
  // 重试立即再检查一次，不等自动重试
  const checks = await down.evaluate(() => {
    window.mode = "hang";
    return window.checks;
  });
  await button(down, "重试").click();
  await down.getByRole("progressbar").waitFor();
  assert.equal(await down.evaluate(() => window.checks), checks + 1);
  await down.close();

  const back = await client("fail", {
    viewport: { width: 1060, height: 700 },
  });
  await button(back, "重试").waitFor();
  await shot(back, "failed-desktop");
  // 网络恢复后自动进入
  await back.evaluate(() => (window.mode = "ok"));
  await back.clock.runFor(4100);
  await back.locator("header.bar h1").waitFor();
  await back.close();
  console.log("Connecting page passed");
} finally {
  await browser.close();
}
