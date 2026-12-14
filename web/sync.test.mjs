import { seedLegacyPlugins } from "./legacy-plugins.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const win = await browser.newPage({
    userAgent: "Windows",
    viewport: { width: 1120, height: 760 },
  });
  win.setDefaultTimeout(3000);
  await win.route("http://tauri.localhost/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await seedLegacyPlugins(win);
  await win.addInitScript(() => {
    window.ops = [];
    let paused = false;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (cmd !== "sync_engine") return false;
        const { op } = args.action;
        window.ops.push(args.action);
        if (op === "pause") paused = args.action.paused;
        if (op === "remove" && window.fail) throw "清理失败";
        if (op === "start" && window.offline) throw "下载失败";
        if (op === "conflicts")
          return {
            files: ["notes.sync-conflict-20260101.txt"],
            partial: false,
          };
        return {
          running: !["remove", "stop"].includes(op),
          version: "v2.2.0",
          id: "A".repeat(63),
          received: 25,
          sent: 1024,
          peers: [{ id: "B".repeat(63), name: "工作电脑", online: true }],
          folders: [
            {
              id: "documents",
              mode: "sendreceive",
              path: "D:\\files",
              state: "syncing",
              paused,
              total: 1000,
              remaining: 180,
              peer: "B".repeat(63),
            },
          ],
        };
      },
    };
  });
  const button = (name) =>
    win.getByRole("button", { name, exact: true }).first();
  const click = (name) => button(name).click();
  await win.goto("http://tauri.localhost/");
  await click("文件同步");
  assert.deepEqual(await win.evaluate(() => window.ops), []);
  await click("启用本机同步");
  await win.getByText("82%", { exact: true }).waitFor();
  await click("暂停");
  await click("恢复");
  await click("检查冲突");
  await win.getByText("notes.sync-conflict-20260101.txt").waitFor();
  await win.setViewportSize({ width: 360, height: 760 });
  assert.ok(
    await win.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await win.setViewportSize({ width: 1120, height: 760 });
  await win.reload();
  await win.waitForFunction(() => window.ops.some((a) => a.op === "start"));
  await click("插件中心");
  await click("停用 · 文件同步");
  await click("启用 · 文件同步");
  await click("卸载 · 文件同步");
  await win.evaluate(() => (window.fail = true));
  await click("确认卸载");
  await win.getByText("清理失败", { exact: true }).waitFor();
  await win.evaluate(() => (window.fail = false));
  await click("卸载 · 文件同步");
  await click("确认卸载");
  await button("安装 · 文件同步").waitFor();
  assert.deepEqual(
    await win.evaluate(() =>
      window.ops.filter((a) => a.op !== "status").map((a) => a.op),
    ),
    ["start", "stop", "start", "remove", "remove"],
  );
  assert.equal(
    await win.evaluate(() => window.ops.find((a) => a.op === "remove").purge),
    false,
  );
  await win.evaluate(() => (window.offline = true));
  await click("安装 · 文件同步");
  await click("确认安装");
  await click("文件同步");
  await win.getByText("下载失败", { exact: true }).first().waitFor();
  await win.evaluate(() => (window.offline = false));
  await click("重试");
  await button("暂停").waitFor();
  await click("插件中心");
  await click("卸载 · 文件同步");
  await win.getByLabel("同时清除本机配对和同步规则").check();
  await click("确认卸载");
  await button("安装 · 文件同步").waitFor();
  assert.equal(await win.evaluate(() => window.ops.at(-1).purge), true);
  console.log("Managed sync lifecycle passed (simulated desktop)");
} finally {
  await browser.close();
}
