import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({
    userAgent: "Windows",
    viewport: { width: 1060, height: 790 },
  });
  page.setDefaultTimeout(3500);
  const requests = [];
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.host !== "tauri.localhost") {
      requests.push(u.href);
      return r.abort();
    }
    return r.fulfill({
      path: "web/dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
    });
  });
  await page.addInitScript(() => {
    window.saved = [];
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        const settings = JSON.parse(
          sessionStorage.getItem("source") || '{"mode":"official"}',
        );
        switch (cmd) {
          case "plugin:deep-link|get_current":
            return null;
          case "plugin:app|version":
            return "1.0.0";
          case "read_proxy":
            return { enabled: false, address: "" };
          case "read_update_source":
            return {
              settings,
              official: "https://release.example.org",
              officialKey: "testPublic",
              installer: null,
            };
          case "update_progress":
            return settings.mode === "disabled"
              ? { stage: "disabled", message: "已禁用更新" }
              : { stage: "current", message: "已是最新版本" };
          case "save_update_source":
            if (args.settings.pubkey === "bad")
              throw "公钥与清单签名的密钥标识不一致";
            window.saved.push(args.settings);
            sessionStorage.setItem("source", JSON.stringify(args.settings));
            return;
          default:
            throw Error("unavailable");
        }
      },
    };
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const choose = (name) =>
    page.getByRole("radio", { name, exact: true }).check();
  const save = button("保存来源并重启");
  async function open() {
    await button("切换外观").click();
    await page.getByRole("heading", { name: "软件更新" }).waitFor();
  }
  await page.goto("http://tauri.localhost/");
  await open();
  assert(await page.getByRole("radio", { name: "官方更新" }).isChecked());
  await choose("自托管");
  assert(await save.isDisabled());
  await page.getByLabel("更新服务器地址").fill("https://mirror.example.org");
  await page.getByLabel("签名公钥", { exact: true }).fill("bad");
  await page.getByLabel(/信任此/).check();
  await save.click();
  await page.getByText(/密钥标识不一致/).waitFor();
  await button("填入官方公钥").click();
  assert(await save.isDisabled());
  await page.setViewportSize({ width: 360, height: 760 });
  await page.getByLabel(/信任此/).check();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await save.click();
  await page.waitForFunction(() => window.saved.length === 1);
  assert.deepEqual(await page.evaluate(() => window.saved[0]), {
    mode: "custom",
    server: "https://mirror.example.org",
    pubkey: "testPublic",
  });
  await page.reload();
  await open();
  assert.equal(
    await page.getByLabel("更新服务器地址").inputValue(),
    "https://mirror.example.org",
  );
  await choose("禁用更新");
  await save.click();
  await page.waitForFunction(() => window.saved.length === 1);
  assert.deepEqual(await page.evaluate(() => window.saved[0]), {
    mode: "disabled",
  });
  await page.reload();
  await open();
  await page.getByText("已禁用更新", { exact: true }).waitFor();
  assert.equal(await button("检查更新").count(), 0);
  await choose("官方更新");
  await save.click();
  await page.waitForFunction(() => window.saved.length === 1);
  assert.deepEqual(await page.evaluate(() => window.saved[0]), {
    mode: "official",
  });
  await page.reload();
  await open();
  await choose("测试版");
  await page.getByText(/切回官方更新不会降级/).waitFor();
  await save.click();
  await page.waitForFunction(() => window.saved.length === 1);
  assert.deepEqual(await page.evaluate(() => window.saved[0]), {
    mode: "beta",
  });
  await page.reload();
  await open();
  assert(await page.getByRole("radio", { name: "测试版" }).isChecked());
  assert.deepEqual(requests, []);
  console.log("Update source selection, recovery and disabled mode passed");
} finally {
  await browser.close();
}
