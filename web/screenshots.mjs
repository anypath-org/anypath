// Screenshots for the README: a desktop client with made-up devices and the
// plugins of the live market. Build web/dist first, then run at the root:
//   node web/screenshots.mjs
import { chromium } from "playwright";
import { nativeOrigin, spaceInfo } from "./test-space.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "*",
};
const day = 86_400_000;
const device = (key, name, platform, services, route, seen = 0) => ({
  id: key.repeat(32),
  name,
  platform,
  services,
  route,
  online: !seen,
  created: new Date(Date.now() - 90 * day).toISOString(),
  seen: new Date(Date.now() - seen * day).toISOString(),
});
const self = "b".repeat(32);
const devices = [
  device("b", "书房电脑", "windows", ["files"], "local"),
  device("e", "MacBook", "macos", ["files"], "direct"),
  device("9", "家里的服务器", "linux", ["files"], "direct"),
  device("a", "手机", "android", [], "relay"),
  device("d", "旧笔记本", "windows", [], "", 3),
];
const installed = [
  "文件",
  "网盘",
  "终端",
  "截图",
  "邮箱",
  "番茄钟",
  "云资源",
];

const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    viewport: { width: 1200, height: 740 },
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(20_000);
  await page.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.hostname === "plugins.anypath.org") return r.continue();
    if (url.origin === nativeOrigin)
      return r.fulfill({
        json: { ...spaceInfo, name: "我的空间", mesh: true, pluginData: true },
        headers: cors,
      });
    if (url.hostname === "127.0.0.1") {
      const d = devices.find((d) => url.pathname.includes(d.id));
      return d?.online
        ? r.fulfill({
            json: { id: d.id, services: d.services },
            headers: { ...cors, "X-AnyPath-Route": d.route },
          })
        : r.fulfill({ status: 502, headers: cors });
    }
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await page.addInitScript(
    ({ origin, devices, self }) => {
      if (window !== top) return;
      window.__ANYPATH_ARCH__ = "x86_64";
      window.__ANYPATH_OS__ = "windows";
      localStorage.setItem(
        "anypath.spaces.v1",
        JSON.stringify({
          spaces: [{ origin, name: "我的空间" }],
          last: origin,
          resume: true,
        }),
      );
      const list = devices.map(({ services, route, ...d }) => d);
      let native = [];
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          const ok = (v) => ({ status: 200, body: JSON.stringify(v) });
          const node = {
            status: {
              id: self,
              proxy: "http://127.0.0.1:9",
              token: "t",
              mesh: "online",
            },
          };
          switch (cmd) {
            case "probe_workspace":
              return (await fetch(args.server + "/workspace/info")).text();
            case "open_workspace":
              return "demo";
            case "workspace_events":
              return new Promise(() => {});
            case "node_join":
            case "node_status":
              return node;
            case "plugins_space":
              native = (args.plugins ?? []).map((p) => ({
                id: p.id,
                version: p.version,
                state: "running",
              }));
              return native;
            case "plugins_state":
              return native;
            case "workspace_request":
              if (args.path === "session") return { status: 204, body: "" };
              if (args.path === "account")
                return ok({ email: "you@example.com" });
              if (args.path === "devices") return ok(list);
              return { status: 404, body: "not found" };
          }
          return null;
        },
      };
    },
    { origin: nativeOrigin, devices, self },
  );
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.goto("http://tauri.localhost/");
  await page.getByRole("heading", { name: "首页" }).waitFor();
  await click("插件中心");
  const tab = (name) =>
    page
      .locator(".plugin-tabs")
      .getByRole("button", { name, exact: true })
      .click();
  await tab("发现");
  for (const name of installed) {
    await click("安装 · " + name);
    const confirm = page.locator(".plugin-confirm");
    await confirm.getByRole("button", { name: "安装", exact: true }).click();
    await confirm.waitFor({ state: "detached" });
  }
  await page.mouse.move(700, 5);
  const shot = async (name) => {
    await page.waitForTimeout(4000); // messages fade
    await page.screenshot({ path: `docs/screenshots/${name}.png` });
  };
  await click("首页");
  await page.getByText("直连").first().waitFor();
  await shot("overview");
  await page.emulateMedia({ colorScheme: "dark" });
  await click("插件中心");
  await tab("发现");
  await shot("plugins");
} finally {
  await browser.close();
}
