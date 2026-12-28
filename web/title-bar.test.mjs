// A plugin page that covers the title bar row (openspec/changes/terminal-plugin).
import { nativeSpace } from "./test-space.mjs";
import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const make = (id, name, script) => ({
  id: "org.example." + id,
  name,
  description: "标题栏",
  version: "1.0.0",
  view: "web",
  apiVersion: 1,
  permissions: [],
  html: `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><button id="b" style="position:absolute;left:0;top:0;width:200px;height:40px">标签</button><p style="margin-top:80px">就绪</p><script>${script}</script></body></html>`,
});
const full = make(
  "full",
  "铺满",
  `anypath.titleBar(200, 5000); b.onclick = () => (b.textContent = "点到了")`,
);
// A tall dialog reaches into the title bar row, close button included.
const covered = make(
  "covered",
  "弹窗",
  `const d = document.createElement("dialog");
   d.style.cssText = "position:fixed;inset:0 auto auto 200px;margin:0;border:0;padding:0;width:300px;height:400px";
   const x = document.createElement("button");
   x.textContent = "×";
   x.style.cssText = "position:absolute;top:10px;right:10px;width:30px;height:30px";
   x.onclick = () => d.close();
   d.append(x);
   document.body.append(d);
   b.onclick = () => d.showModal();
   anypath.titleBar(200, 5000);`,
);
const plain = make("plain", "普通", "");
async function client(os, width) {
  const page = await browser.newPage({
    locale: "zh-CN",
    userAgent: "Windows",
    viewport: { width: 1100, height: 700 },
  });
  page.setDefaultTimeout(6000);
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
  await page.addInitScript((os) => {
    window.__ANYPATH_OS__ = os;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd) => {
        if (cmd === "plugin:app|version") return "1.0.11";
        if (cmd === "plugin:window|is_maximized") return false;
        if (
          cmd === "plugin:window|set_decorations" ||
          cmd === "plugin:deep-link|get_current"
        )
          return null;
        throw Error("unavailable");
      },
    };
  }, os);
  await nativeSpace(page);
  await page.goto("http://tauri.localhost/");
  await page.locator("header.bar h1").waitFor();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await click("插件中心");
  for (const m of [full, covered, plain]) {
    await page.getByLabel("导入插件").setInputFiles({
      name: "p.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pack(m, key))),
    });
    await click("安装");
    await page
      .locator("nav")
      .getByRole("button", { name: m.name, exact: true })
      .waitFor();
  }
  await page.setViewportSize({ width, height: 700 });
  const open = async (name) => {
    const menu = page.getByRole("button", { name: "打开导航" });
    if (await menu.isVisible()) await menu.click();
    await page
      .locator("nav")
      .getByRole("button", { name, exact: true })
      .click();
    await page.frameLocator("iframe.web-view").getByText("就绪").waitFor();
  };
  return { page, open };
}
const title = (page) =>
  page
    .frameLocator("iframe.web-view")
    .locator("html")
    .evaluate((e) =>
      ["height", "left", "right"].map((k) =>
        parseFloat(e.style.getPropertyValue("--anypath-title-" + k)),
      ),
    );
const box = (page) =>
  page.locator("section > .content > iframe").evaluate((f) => {
    const r = f.getBoundingClientRect(),
      s = f.closest("section").getBoundingClientRect();
    return {
      top: r.top,
      left: r.left - s.left,
      right: s.right - r.right,
      bottom: innerHeight - r.bottom,
      x: r.left,
      width: r.width,
      scroll: document.documentElement.scrollHeight - innerHeight,
    };
  });
// What a press at this point of the page reaches.
const at = (page, x, y) =>
  page.evaluate(
    ([x, y]) => {
      const e = document.elementFromPoint(x, y);
      return e.closest(".window-controls")
        ? "controls"
        : e.closest(".menu")
          ? "menu"
          : e.closest("[data-tauri-drag-region]")
            ? "drag"
            : e.tagName;
    },
    [x, y],
  );
async function covers(page) {
  // The height follows a frame later than the place.
  await page.waitForFunction(() => {
    const r = document
      .querySelector("section > .content > iframe")
      .getBoundingClientRect();
    return r.top === 0 && r.bottom === innerHeight;
  });
  const b = await box(page);
  assert.deepEqual(
    [b.top, b.left, b.right, b.bottom, b.scroll],
    [0, 0, 0, 0, 0],
  );
  assert.equal(await page.locator("header.bar h1").isVisible(), false);
  return b;
}
async function check(os, width) {
  const { page, open } = await client(os, width);
  await open("铺满");
  const b = await covers(page);
  const [height, left, right] = await title(page);
  assert.equal(height, 56);
  assert.equal(right, os === "windows" ? 138 : 8);
  if (width > 850) assert.equal(left, 0);
  else {
    // The traffic lights sit left of the menu button.
    assert.ok(
      left >= (os === "macos" ? 84 : 8) + 30 && left < 140,
      "left " + left,
    );
    assert.equal(await at(page, b.x + left - 12, 30), "menu");
  }
  if (os === "windows")
    assert.equal(await at(page, width - 20, 30), "controls");
  assert.equal(await at(page, b.x + Math.max(200, left) + 5, 10), "drag");
  assert.equal(await at(page, b.x + b.width - right - 5, 10), "drag");
  assert.equal(await at(page, b.x + left + 20, 30), "IFRAME");
  assert.equal(await at(page, b.x + 300, 70), "IFRAME");
  await page.mouse.click(b.x + left + 20, 30);
  await page.frameLocator("iframe").getByText("点到了").waitFor();
  // A file dropped by mistake replaces neither the app nor the plugin.
  for (const where of [
    page.locator("body"),
    page.frameLocator("iframe").locator("body"),
  ])
    for (const type of ["dragover", "drop"])
      assert.equal(
        await where.evaluate((e, type) => {
          const d = new DataTransfer();
          d.items.add(new File(["x"], "x.txt"));
          return e.dispatchEvent(
            new DragEvent(type, {
              dataTransfer: d,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, type),
        false,
      );
  // An open dialog takes the whole row: its close button can be pressed.
  if (width > 850) {
    await open("弹窗");
    const c = await covers(page);
    const frame = page.frameLocator("iframe.web-view");
    const row = (what) =>
      page.waitForFunction(
        ([x, what]) =>
          !!document
            .elementFromPoint(x, 25)
            .closest("[data-tauri-drag-region]") ===
          (what === "drag"),
        [c.x + 475, what],
      );
    await row("drag");
    await frame.getByRole("button", { name: "标签" }).click();
    await row("page");
    // The page may report its free part again meanwhile.
    await frame.locator("html").evaluate(() => anypath.titleBar(190, 5000));
    await row("page");
    await page.mouse.click(c.x + 475, 25);
    await frame.locator("dialog").waitFor({ state: "hidden" });
    await row("drag");
    assert.equal(await at(page, c.x + 195, 10), "drag");
  }
  // Another plugin keeps the title and the margins; back again it is full.
  await open("普通");
  assert.equal(await page.locator("header.bar h1").innerText(), "普通");
  assert.ok((await box(page)).top > 40);
  assert.deepEqual(await title(page), [0, 0, 0]);
  await open("铺满");
  await covers(page);
  // A notice above the page brings the title bar back.
  await page.locator(".content").evaluate((c) =>
    c.prepend(
      Object.assign(document.createElement("p"), {
        className: "notice",
        textContent: "提示",
      }),
    ),
  );
  await page.locator("header.bar h1").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector("section iframe").getBoundingClientRect().top > 40,
  );
  await page.waitForTimeout(100);
  assert.deepEqual(await title(page), [0, 0, 0]);
  await page.locator(".content > .notice").evaluate((n) => n.remove());
  await covers(page);
  assert.equal((await title(page))[0], 56);
  await page.close();
}
try {
  await Promise.all([
    check("windows", 1100),
    check("windows", 700),
    check("macos", 1100),
    check("macos", 700),
  ]);
  console.log("title bar: ok");
} finally {
  await browser.close();
}
