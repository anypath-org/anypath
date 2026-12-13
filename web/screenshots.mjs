import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const out = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
await mkdir(out, { recursive: true });
const b = await chromium.launch();
try {
  const p = await b.newPage({
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    viewport: { width: 1200, height: 720 },
  });
  const items = Array.from({ length: 128 }, (_, i) => ({
    Path: "demo-" + i + ".pdf",
    Size: 102400,
  }));
  const state = {
    cloud: Object.fromEntries(items.map((i) => [i.Path, i])),
    local: items.slice(0, 36),
    tasks: [
      ["冰岛 · 夏日影像.mp4", "下载中"],
      ["产品原型.fig", "等待中"],
      ["城市漫步路线.pdf", "已完成"],
      ["设计资源.zip", "已完成"],
    ].map(([Path, Status]) => ({
      Path,
      Status,
      Size: 104857600,
      Done:
        Status === "已完成" ? 104857600 : Status === "等待中" ? 0 : 60817408,
    })),
    warning: "",
    auto: "",
  };
  const rows = ["每周阅读摘录", "旅行灵感", "项目进度", "月度报告"].map(
    (dataset, id) => ({
      id,
      dataset,
      created: "2026-06-" + (18 - id) + "T10:00:00Z",
      data: {},
    }),
  );
  await p.routeWebSocket("**/api/events", () => {});
  await p.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.hostname !== "demo.test") return route.abort();
    if (u.pathname.startsWith("/api/"))
      return route.fulfill({
        json: u.pathname === "/api/state" ? state : rows,
      });
    return route.fulfill({
      path: fileURLToPath(
        new URL(
          "./dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
          import.meta.url,
        ),
      ),
    });
  });
  p.setDefaultTimeout(5000);
  await p.goto("https://demo.test/");
  await p.getByText("每周阅读摘录").waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: out + "overview.png" });
  await p.setViewportSize({ width: 1040, height: 708 });
  await p.emulateMedia({ colorScheme: "dark" });
  await p
    .getByRole("button", { name: "插件中心", exact: true })
    .first()
    .click();
  await p.getByText("安装 · 设备概况").waitFor();
  await p.screenshot({ path: out + "plugins.png" });
} finally {
  await b.close();
}
