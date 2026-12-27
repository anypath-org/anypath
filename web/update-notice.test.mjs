import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync(
  new URL("./src-tauri/src/update-notice.js", import.meta.url),
  "utf8",
);
const b = await chromium.launch();
try {
  for (const width of [1120, 360]) {
    const p = await b.newPage({
      locale: "zh-CN",
      viewport: { width, height: 720 },
    });
    p.setDefaultTimeout(2200);
    await p.route("https://tauri.localhost/**", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><style>:root{font-family:system-ui;color-scheme:light dark}</style><input autofocus>",
      }),
    );
    await p.addInitScript(() => {
      const attach = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function () {
        return attach.call(this, { mode: "open" });
      };
      window.answers = [];
      window.version = "0.2.0";
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "pending_update") return window.version;
          if (cmd !== "answer_update" || args.token !== "__NOTICE_SECRET__")
            throw Error(cmd);
          window.answers.push(args.install);
          if (window.fail) throw Error("failed");
          window.version = null;
        },
      };
    });
    await p.addInitScript({ content: source });
    await p.goto("https://tauri.localhost/");
    const later = p.getByRole("button", { name: "稍后" });
    const install = p.getByRole("button", { name: "安装并重启" });
    await later.waitFor();
    await p.locator("input").focus();
    await p.evaluate(() => window.dispatchEvent(new Event("anypath-update")));
    assert(
      await p.locator("input").evaluate((el) => el === document.activeElement),
    );
    assert.equal(await later.count(), 1);
    const box = await later.boundingBox();
    assert(box.x < width / 2 && box.y > 530);
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await install.evaluate((el) => el.click());
    assert.deepEqual(await p.evaluate(() => window.answers), []);
    await p.reload();
    await later.click();
    await later.waitFor({ state: "hidden" });
    assert.deepEqual(await p.evaluate(() => window.answers), [false]);
    await p.evaluate(() => {
      window.version = "0.2.1";
      window.fail = true;
      window.dispatchEvent(new Event("anypath-update"));
    });
    await p.getByText(/0.2.1/).waitFor();
    await install.click();
    await p.getByText(/安装失败/).waitFor();
    await p.evaluate(() => (window.fail = false));
    await install.click();
    await install.waitFor({ state: "hidden" });
    assert.deepEqual(await p.evaluate(() => window.answers), [
      false,
      true,
      true,
    ]);
    await p.evaluate(() => {
      window.version = "3.0.0";
      window.__pluginReview = async () => ({
        lines: ["旧插件 · 将暂停"],
        stage: () => {
          window.staged = true;
        },
      });
      window.dispatchEvent(new Event("anypath-update"));
    });
    await install.click();
    await p.getByText(/旧插件/).waitFor();
    assert.equal(await p.evaluate(() => window.answers.length), 3);
    await p.getByRole("button", { name: "继续升级" }).click();
    await p.waitForFunction(() => window.staged && window.answers.length === 4);
    await p.close();
  }
  // Android hands the package to the system installer, which does not relaunch.
  const android = await b.newPage({
    locale: "zh-CN",
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36",
  });
  android.setDefaultTimeout(2200);
  await android.route("https://tauri.localhost/**", (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><p>app</p>" }),
  );
  await android.addInitScript(() => {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function () {
      return attach.call(this, { mode: "open" });
    };
    window.answers = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === "pending_update") return "0.3.0";
        window.answers.push(args.install);
        throw "请允许 AnyPath 安装未知应用，返回后再次点击安装";
      },
    };
  });
  await android.addInitScript({ content: source });
  await android.goto("https://tauri.localhost/");
  await android.getByRole("button", { name: "安装", exact: true }).click();
  await android.getByText("请允许 AnyPath 安装未知应用").waitFor();
  assert.deepEqual(await android.evaluate(() => window.answers), [true]);
  await android.close();
  // macOS and Linux serve bundled pages from tauri://localhost.
  assert(source.includes('"tauri://localhost"'));
  console.log("Update notice passed");
} finally {
  await b.close();
}
