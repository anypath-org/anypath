import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const p = await b.newPage({ viewport: { width: 1050, height: 680 } });
  p.setDefaultTimeout(2500);
  const errors = [],
    api = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("https://test.local/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.startsWith("/api/")) {
      api.push(path);
      return r.abort();
    }
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await p.goto("https://test.local/?local=1");
  await p.getByLabel("服务地址").fill("http://example.org");
  await p.getByRole("button", { name: "连接", exact: true }).click();
  await p.getByRole("alert").waitFor();
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).first().click();
  await click("插件中心");
  await click("卸载 · 文件同步");
  await click("确认卸载");
  await p.reload();
  await click("插件中心");
  assert.equal(await btn("文件同步").count(), 0);
  await click("安装 · 文件同步");
  await click("确认安装");
  await click("文件同步");
  await p.getByText("单向下发").waitFor();
  await click("插件中心");
  await click("安装 · 随手记");
  await click("确认安装");
  await click("随手记");
  await p.getByLabel("笔记内容").fill("offline");
  // Simulate an existing v1 space with data and a disabled module.
  await p.evaluate(() => {
    const name = "anypath.v1.local",
      saved = JSON.parse(localStorage.getItem(name));
    localStorage.setItem(
      name,
      JSON.stringify({
        off: ["文件同步"],
        plugins: saved.plugins.filter(
          (p) => p.current.manifest.apiVersion === 1,
        ),
      }),
    );
  });
  await p.reload();
  await click("插件中心");
  await click("启用 · 文件同步");
  await click("随手记");
  assert.equal(await p.getByLabel("笔记内容").inputValue(), "offline");
  await click("插件中心");
  await click("撤销 · 随手记");
  await click("随手记");
  assert.equal(await p.getByLabel("笔记内容").count(), 0);
  await click("插件中心");
  await click("卸载 · 随手记");
  await click("确认卸载");
  assert.equal(await btn("随手记").count(), 0);
  await click("安装 · 乘法计算器");
  await click("确认安装");
  await click("乘法计算器");
  await p.getByLabel("参数二").fill("11");
  assert.equal(await p.locator("output").textContent(), "22");
  await click("插件中心");
  const key = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey;
  const example = {
    id: "org.demo.count",
    name: "计步",
    view: "counter",
    apiVersion: 1,
    version: "1.2.0",
    description: "示例",
    permissions: ["storage"],
  };
  const file = pack(example, key);
  const upload = async (obj) =>
    p.getByLabel("导入插件").setInputFiles({
      name: "plugin.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(obj)),
    });
  const guide = {
    ...example,
    id: "org.example.guide",
    name: "操作指南",
    apiVersion: 2,
    view: "page",
    icon: "book",
    permissions: [],
    blocks: [{ type: "text", title: "目录", body: "第一版" }],
  };
  await upload(pack(guide, key));
  await click("确认安装");
  await click("操作指南");
  await p.getByText("第一版").waitFor();
  await click("插件中心");
  await upload(
    pack(
      {
        ...guide,
        version: "1.2.1",
        blocks: [
          ...guide.blocks,
          { type: "text", title: "第二章", body: "新增内容" },
        ],
      },
      key,
    ),
  );
  await click("确认安装");
  await click("操作指南");
  await p.getByText("新增内容").waitFor();
  await click("插件中心");
  await click("回滚至 1.2.0");
  await click("操作指南");
  await p.getByText("第一版").waitFor();
  assert.equal(await p.getByText("新增内容").count(), 0);
  await click("插件中心");
  await upload(file);
  await click("确认安装");
  await click("计步");
  await click("加一");
  await click("插件中心");
  await upload({ ...file, signature: file.signature.slice(4) });
  await p.getByRole("alert").waitFor();
  await p.route("https://catalog.test/registry.json", (r) =>
    r.fulfill({
      json: [pack({ ...example, version: "1.3.0" }, key)],
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await p.getByText("切换注册表").click();
  await p.getByLabel("注册表地址").fill("https://catalog.test/registry.json");
  await click("读取市场");
  await click("升级 · 计步");
  await click("确认安装");
  await click("回滚至 1.2.0");
  await click("计步");
  assert.equal(await p.locator("output").textContent(), "1");
  await click("插件中心");
  await click("停用 · 文件同步");
  await p.reload();
  assert.equal(await btn("文件同步").count(), 0);
  await p.keyboard.press("Control+k");
  assert.equal(await btn("文件同步").count(), 0);
  await p.keyboard.press("Escape");
  await click("插件中心");
  await p.setViewportSize({ width: 360, height: 740 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  // Explicitly entering local mode must work even with a saved online space.
  const origin = "https://saved.example.org";
  await p.route(origin + "/**", (r) => {
    api.push(r.request().url());
    return r.abort();
  });
  await p.evaluate(
    (origin) =>
      localStorage.setItem(
        "anypath.spaces.v1",
        JSON.stringify({
          spaces: [{ origin, name: "示例", pair: false }],
          last: origin,
          resume: true,
        }),
      ),
    origin,
  );
  await p.reload();
  await btn("打开 示例").waitFor();
  await p.waitForTimeout(250);
  assert.deepEqual(api, []);
  assert.deepEqual(errors, []);
  // A separate browser space retains its own defaults and permissions.
  const online = await b.newPage({ viewport: { width: 1120, height: 760 } });
  online.setDefaultTimeout(3500);
  let reads = 0;
  await online.route("https://test.local/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/records") {
      reads++;
      return r.fulfill({
        json: [1, 2].map((id) => ({
          id,
          dataset: "记录" + id,
          created: "2026-01-01",
          data: {},
        })),
      });
    }
    if (path === "/api/state")
      return r.fulfill({
        json: {
          cloud: { a: { Path: "a.jpg", Size: 10 } },
          tasks: {},
          local: [],
        },
      });
    if (path.startsWith("/api/")) return r.fulfill({ json: {} });
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await online.goto("https://test.local/");
  const hit = (name) =>
    online.getByRole("button", { name, exact: true }).first().click();
  await hit("插件中心");
  await hit("撤销 · 数据看板");
  await hit("数据看板");
  await online.getByText(/权限已撤销/).waitFor();
  const before = reads;
  await online.reload();
  await hit("插件中心");
  assert.equal(reads, before);
  await hit("卸载 · PikPak");
  await hit("确认卸载");
  await online.reload();
  await hit("插件中心");
  assert.equal(
    await online.locator("nav").getByRole("button", { name: "PikPak" }).count(),
    0,
  );
  const readOnly = {
    ...guide,
    id: "org.example.reader",
    name: "只读空间",
    permissions: ["cloud.read", "records.read"],
    blocks: [
      { type: "records", limit: 1, empty: "无记录" },
      { type: "files", source: "cloud", actions: [], empty: "无文件" },
    ],
  };
  await online
    .getByLabel("导入插件")
    .setInputFiles({
      name: "reader.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pack(readOnly, key))),
    });
  await hit("确认安装");
  await hit("只读空间");
  await online.getByText("记录1").waitFor();
  await online.getByText("a.jpg").waitFor();
  assert.equal(await online.getByText("记录2").count(), 0);
  assert.equal(await online.getByText("下载到电脑").count(), 0);
  assert.equal(await online.getByText("刷新", { exact: true }).count(), 0);
  await online.close();
  const win = await b.newPage({
    userAgent: "Windows",
    viewport: { width: 1120, height: 760 },
  });
  win.setDefaultTimeout(2500);
  await win.route("http://tauri.localhost/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.startsWith("/api/")) throw Error("unexpected network");
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await win.route("https://demo.example.org/workspace/info", (r) =>
    r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { application: "anypath", pairing: 1 },
    }),
  );
  await win.addInitScript(() => {
    window.calls = [];
    let active = false;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (cmd === "read_shortcuts")
          return {
            rules: window.rules ?? [
              { from: "Ctrl+Alt+A", to: "Win+Shift+S", enabled: true },
            ],
            error: "",
          };
        if (cmd === "save_shortcuts") {
          window.rules = args.rules;
          return;
        }
        if (cmd === "device_running") return active;
        if (cmd === "manage_device") active = args.start;
        window.calls.push([cmd, args]);
        if (cmd === "open_workspace") return "demo";
        if (cmd === "workspace_request") return { status: 401, body: "请登录" };
        return false;
      },
    };
  });
  await win.goto("http://tauri.localhost/");
  const nativeClick = (name) =>
    win.getByRole("button", { name, exact: true }).first().click();
  await nativeClick("插件中心");
  await nativeClick("停用 · PikPak");
  assert.equal(
    await win.locator("nav").getByRole("button", { name: "PikPak" }).count(),
    0,
  );
  await nativeClick("撤销 · 按键重映射");
  await win.waitForFunction(() => window.rules?.[0]?.enabled === false);
  await nativeClick("设置");
  assert.equal(await win.getByText("按键重映射").count(), 0);
  await nativeClick("插件中心");
  await nativeClick("卸载 · 按键重映射");
  await nativeClick("确认卸载");
  await nativeClick("安装 · 按键重映射");
  await nativeClick("确认安装");
  await nativeClick("设置");
  await win.getByText("按键重映射").waitFor();
  assert.equal(await win.evaluate(() => window.rules[0].enabled), false);
  await nativeClick("首页");
  await win.getByLabel("服务地址").fill("https://demo.example.org/");
  await win.getByRole("button", { name: "连接", exact: true }).click();
  await win.getByRole("button", { name: "本地空间" }).click();
  await win.getByText("上次使用", { exact: true }).waitFor();
  await win.locator("nav").getByRole("button", { name: "我的设备" }).click();
  assert.equal(
    await win.getByLabel("服务地址").inputValue(),
    "https://demo.example.org",
  );
  const secret = "mock-device-only".repeat(3);
  await win.getByLabel("设备密钥").fill(secret);
  await win.getByRole("button", { name: "启动设备" }).click();
  await win.getByRole("button", { name: "停止设备" }).click();
  const calls = await win.evaluate(() => window.calls);
  assert.ok(
    calls.some(
      ([cmd, v]) =>
        cmd === "open_workspace" && v.server === "https://demo.example.org",
    ),
  );
  assert.ok(
    calls.some(
      ([cmd, v]) => cmd === "manage_device" && v.start && v.key === secret,
    ),
  );
  assert.ok(
    calls.some(([cmd, v]) => cmd === "manage_device" && !v.start && !v.key),
  );
  assert.ok(
    !(await win.evaluate(() => JSON.stringify(localStorage))).includes(secret),
  );
  console.log("Local workspace, marketplace and simulated desktop passed");
} finally {
  await b.close();
}
