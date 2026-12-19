// Launch at login and tray residency settings (openspec/changes/tray-autostart).
import { nativeSpace } from "./test-space.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
// A client on `os`; `desktop` is what read_desktop answers, or null when the
// host has no such command.
async function client(os, desktop, viewport = { width: 1060, height: 790 }) {
  const page = await browser.newPage({ userAgent: "Windows", viewport });
  page.setDefaultTimeout(3500);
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
  await page.addInitScript(
    ([os, desktop]) => {
      window.__ANYPATH_OS__ = os;
      window.saved = [];
      window.refuse = "";
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          switch (cmd) {
            case "plugin:deep-link|get_current":
              return null;
            case "activate_shortcuts":
              return;
            case "plugin:app|version":
              return "1.0.0";
            case "update_progress":
              return { stage: "current", message: "已是最新版本" };
            case "read_desktop":
              if (!desktop) throw "Command read_desktop not found";
              return desktop;
            case "save_desktop":
              await new Promise((r) => setTimeout(r, 50));
              if (window.refuse) throw window.refuse;
              window.saved.push(args.settings);
              return args.settings;
            default:
              throw Error("unavailable");
          }
        },
      };
    },
    [os, desktop],
  );
  await nativeSpace(page);
  await page.goto("http://tauri.localhost/");
  await page.locator("header.bar h1").waitFor();
  const menu = page.getByRole("button", { name: "打开导航" });
  if (await menu.isVisible()) await menu.click();
  await page.locator("nav").getByRole("button", { name: "设置" }).click();
  await page.getByText("已是最新版本").waitFor();
  return page;
}
const toggle = (page, name) => page.getByRole("switch", { name, exact: true });
try {
  // Windows: defaults, saving each switch, and rollback when the system refuses.
  const win = await client("windows", { autostart: false, tray: true });
  await win.getByRole("heading", { name: "桌面" }).waitFor();
  const autostart = toggle(win, "开机启动");
  const tray = toggle(win, "关闭窗口时保留在托盘");
  assert.equal(await autostart.getAttribute("aria-checked"), "false");
  assert.equal(await tray.getAttribute("aria-checked"), "true");
  await autostart.click();
  await win.waitForFunction(() => window.saved.length === 1);
  assert.deepEqual(await win.evaluate(() => window.saved[0]), {
    autostart: true,
    tray: true,
  });
  assert.equal(await autostart.getAttribute("aria-checked"), "true");
  await tray.click();
  await win.waitForFunction(() => window.saved.length === 2);
  assert.deepEqual(await win.evaluate(() => window.saved[1]), {
    autostart: true,
    tray: false,
  });
  await win.evaluate(() => (window.refuse = "无法更改开机启动：拒绝访问"));
  await autostart.click();
  await win
    .getByRole("alert")
    .getByText("无法更改开机启动：拒绝访问")
    .waitFor();
  assert.equal(await autostart.getAttribute("aria-checked"), "true");
  assert.equal(await win.evaluate(() => window.saved.length), 2);
  await win.close();

  // macOS names the menu bar and fits a 360 pixel window.
  const mac = await client(
    "macos",
    { autostart: false, tray: true },
    { width: 360, height: 760 },
  );
  await toggle(mac, "关闭窗口时保留在菜单栏").waitFor();
  await mac.getByText(/只显示菜单栏图标/).waitFor();
  assert.equal(await mac.getByText(/托盘/).count(), 0);
  assert.ok(
    await mac.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await mac.close();

  // Hosts without the command (Android) show no desktop section.
  const android = await client("android", null);
  assert.equal(await android.getByRole("heading", { name: "桌面" }).count(), 0);
  assert.equal(
    await android.getByRole("switch", { name: "开机启动" }).count(),
    0,
  );
  await android.close();
  console.log("Desktop launch at login and tray settings passed");
} finally {
  await browser.close();
}
