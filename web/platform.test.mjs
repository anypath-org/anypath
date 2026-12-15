import { seedLegacyPlugins } from "./legacy-plugins.mjs";
import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
// Signed snapshot of the retired org.anypath.notes 1.0.0 package.
const legacyNotes = {
  publisher:
    "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEeCQtUGo4IPc92GMEjBxQshgDnlTSUNatJbTUJ0f05hPI8/DM9YRtnqNVZPmWs2uHPV7Nt++3nWcuCbD8ekbA7Q==",
  payload:
    "eyJhcGlWZXJzaW9uIjoxLCJpZCI6Im9yZy5hbnlwYXRoLm5vdGVzIiwibmFtZSI6Iumaj+aJi+iusCIsImRlc2NyaXB0aW9uIjoi6ZqP5omL6K6w5b2V54G15oSf77yM5YaF5a655LuF5L+d5a2Y5Zyo5b2T5YmN6K6+5aSH44CCIiwidmVyc2lvbiI6IjEuMC4wIiwidmlldyI6Im5vdGUiLCJwZXJtaXNzaW9ucyI6WyJzdG9yYWdlIl19",
  signature:
    "dellD1GUAsU5jdoBFqe4+IXaEzb7gaSuIOqgZkeaHqMd5QhmF1ih5MqVfdt7FpjpnP01VMSjOd1bi0VHfRwIsA==",
};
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
  // A space without saved settings starts with no plugins; the bundled
  // packages are offered by the built-in market instead.
  const fresh = await b.newPage({ viewport: { width: 1050, height: 680 } });
  fresh.setDefaultTimeout(2500);
  await fresh.route("https://test.local/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.startsWith("/api/")) return r.abort();
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await fresh.goto("https://test.local/?local=1");
  const freshNav = fresh.locator("nav");
  await freshNav
    .getByRole("button", { name: "插件中心", exact: true })
    .waitFor();
  for (const name of ["PikPak", "本地文件", "下载任务", "数据看板", "文件同步"])
    assert.equal(await freshNav.locator(`[title="${name}"]`).count(), 0, name);
  assert.equal(await freshNav.getByRole("separator").count(), 0);
  await freshNav.getByRole("button", { name: "插件中心", exact: true }).click();
  await fresh
    .getByRole("button", { name: "安装 · 文件同步", exact: true })
    .waitFor();
  await fresh.reload();
  await freshNav
    .getByRole("button", { name: "插件中心", exact: true })
    .waitFor();
  assert.equal(await freshNav.locator('[title="文件同步"]').count(), 0);
  await fresh.close();
  await seedLegacyPlugins(p);
  await p.goto("https://test.local/?local=1");
  await p.getByLabel("服务地址").fill("http://example.org");
  await p.getByRole("button", { name: "连接", exact: true }).click();
  await p.getByRole("alert").waitFor();
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).first().click();
  await click("插件中心");
  const webNav = p.locator("nav");
  assert.equal(await webNav.locator('[title="按键重映射"]').count(), 0);
  await click("卸载 · 文件同步");
  await click("确认卸载");
  await p.reload();
  await click("插件中心");
  assert.equal(await btn("文件同步").count(), 0);
  assert.equal(await webNav.getByRole("separator").count(), 0);
  await click("安装 · 文件同步");
  await click("确认安装");
  await click("文件同步");
  await p.getByText("单向下发").waitFor();
  await click("插件中心");
  // The demo notes, counter and calculator plugins are no longer offered.
  for (const name of ["随手记", "计数器", "乘法计算器"])
    assert.equal(await btn("安装 · " + name).count(), 0, name);
  const key = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey;
  const upload = async (obj) =>
    p.getByLabel("导入插件").setInputFiles({
      name: "plugin.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(obj)),
    });
  await upload(
    pack(
      {
        id: "org.demo.memo",
        name: "备忘",
        view: "script",
        apiVersion: 1,
        version: "1.0.0",
        description: "示例",
        permissions: ["storage"],
        html: '<textarea name="memo"></textarea><button data-action="save">保存</button>',
        js: `const show = (v) => anypath.render("<b>已保存 " + anypath.escape(v) + "</b>");
if (anypath.storage.get()) show(anypath.storage.get());
anypath.on("save", ({ memo }) => { anypath.storage.set(memo); show(memo); });`,
      },
      key,
    ),
  );
  await click("确认安装");
  await click("备忘");
  await p.locator(".script-view textarea").fill("offline");
  await click("保存");
  await p.getByText("已保存 offline").waitFor();
  // Simulate an existing v1 space with a disabled module and a previously
  // installed notes plugin, whose view the host no longer supports.
  await p.evaluate((notes) => {
    const name = "anypath.v1.local",
      saved = JSON.parse(localStorage.getItem(name));
    localStorage.setItem(
      name,
      JSON.stringify({
        off: ["文件同步"],
        plugins: [
          ...saved.plugins.filter((p) => p.current.manifest.view !== "page"),
          {
            current: { source: notes },
            enabled: true,
            grants: ["storage"],
            data: "offline",
          },
        ],
      }),
    );
  }, legacyNotes);
  await p.reload();
  await click("插件中心");
  await click("启用 · 文件同步");
  assert.equal(await btn("随手记").count(), 0);
  const kept = await p.evaluate(() =>
    JSON.parse(localStorage.getItem("anypath.v1.local")),
  );
  assert.equal(kept.quarantine.at(-1).data, "offline");
  await click("备忘");
  await p.getByText("已保存 offline").waitFor();
  await click("插件中心");
  await click("撤销 · 备忘");
  await click("备忘");
  await p.getByText("权限已撤销，请在插件中心重新授权。").waitFor();
  await click("插件中心");
  await click("卸载 · 备忘");
  await click("确认卸载");
  assert.equal(await btn("备忘").count(), 0);
  const counter = (n) =>
    '<button data-action="inc">加一</button><b>计数 ' + n + "</b>";
  const meta = {
    id: "org.demo.count",
    name: "计步",
    apiVersion: 1,
    version: "1.2.0",
    description: "示例",
  };
  const example = {
    ...meta,
    view: "script",
    permissions: ["storage"],
    html: counter(0),
    js: `const show = () => anypath.render(${JSON.stringify(counter("@"))}.replace("@", Number(anypath.storage.get() || 0)));
show();
anypath.on("inc", () => { anypath.storage.set(Number(anypath.storage.get() || 0) + 1); show(); });`,
  };
  const file = pack(example, key);
  const guide = {
    ...meta,
    id: "org.example.guide",
    name: "操作指南",
    apiVersion: 1,
    view: "page",
    icon: "book",
    permissions: [],
    blocks: [{ type: "text", title: "目录", body: "第一版" }],
  };
  await upload(
    pack(
      { ...guide, id: "org.example.hidden", name: "辅助指南", sidebar: false },
      key,
    ),
  );
  await click("确认安装");
  await btn("停用 · 辅助指南").waitFor();
  assert.equal(
    await webNav.getByRole("button", { name: "辅助指南" }).count(),
    0,
  );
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
  await p.getByText("计数 1").waitFor();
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
  await p.getByText("计数 1").waitFor();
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
    // A self-hosted single-administrator server.
    if (path === "/workspace/info")
      return r.fulfill({ json: { application: "anypath", pairing: 1 } });
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await online.goto("https://test.local/");
  const hit = (name) =>
    online.getByRole("button", { name, exact: true }).first().click();
  // A remote space also starts empty; its plugins come from the market.
  await hit("插件中心");
  assert.equal(
    await online.locator("nav").getByRole("button", { name: "PikPak" }).count(),
    0,
  );
  for (const name of ["PikPak", "下载任务", "数据看板"]) {
    await hit("安装 · " + name);
    await hit("确认安装");
    await online.locator("nav").locator(`[title="${name}"]`).waitFor();
  }
  await hit("我的设备");
  assert.doesNotMatch(
    await online.locator("main").innerText(),
    /PikPak|自动下载目录/,
  );
  await hit("PikPak");
  await online.getByRole("tab", { name: "下载任务" }).click();
  await online.getByRole("tab", { name: "设置" }).click();
  assert.equal(await online.getByLabel("自动下载目录").count(), 0);
  await hit("插件中心");
  await hit("停用 · 下载任务");
  await hit("PikPak");
  assert.equal(await online.getByRole("tab", { name: "下载任务" }).count(), 0);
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
  await online.getByLabel("导入插件").setInputFiles({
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
  await seedLegacyPlugins(win);
  await win.addInitScript(() => {
    window.calls = [];
    let active = false;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (cmd === "read_shortcuts") {
          window.reads = (window.reads ?? 0) + 1;
          return {
            rules: window.rules ?? [
              { from: "Ctrl+Alt+A", to: "Win+Shift+S", enabled: true },
            ],
            error: "",
          };
        }
        if (cmd === "save_shortcuts") {
          if (window.conflict) throw "快捷键已被占用";
          window.rules = args.rules;
          return;
        }
        if (cmd === "device_running") return active;
        if (cmd === "manage_device") active = args.start ? args.server : null;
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
  const nav = win.locator("nav");
  const icon = (name) => nav.getByRole("button", { name, exact: true });
  const order = () =>
    nav.locator("button").evaluateAll((list) => list.map((el) => el.title));
  const core = ["首页", "我的设备", "插件中心"];
  const initial = [
    "PikPak",
    "本地文件",
    "下载任务",
    "数据看板",
    "文件同步",
    "按键重映射",
  ];
  await icon("首页").waitFor();
  assert.deepEqual(await order(), [...core, ...initial, "设置"]);
  assert.equal(await nav.getByRole("separator").count(), 1);
  const keys = icon("按键重映射");
  assert.equal(await keys.locator(".grip").isVisible(), false);
  const assertAligned = async () => {
    const main = await icon("首页").locator("svg").boundingBox();
    assert.equal((await keys.locator("svg").first().boundingBox()).x, main.x);
  };
  await assertAligned();
  await keys.dragTo(icon("PikPak"));
  const sorted = [...core, "按键重映射", ...initial.slice(0, -1), "设置"];
  assert.deepEqual(await order(), sorted);
  await win.getByRole("heading", { name: "本地空间" }).waitFor();
  await win.reload();
  await keys.waitFor();
  assert.deepEqual(await order(), sorted);
  await keys.press("Alt+ArrowDown");
  assert.equal((await order())[4], "按键重映射");
  await keys.press("Alt+ArrowUp");
  await win.setViewportSize({ width: 1050, height: 440 });
  const gear = icon("设置");
  const fixed = await gear.boundingBox();
  const home = await icon("首页").boundingBox();
  await icon("文件同步").scrollIntoViewIfNeeded();
  assert.deepEqual(await gear.boundingBox(), fixed);
  assert.deepEqual(await icon("首页").boundingBox(), home);
  assert.ok(
    await nav.locator(".plugin-list").evaluate((el) => el.scrollTop > 0),
  );
  await win.setViewportSize({ width: 1120, height: 760 });
  await gear.click();
  assert.equal(await win.locator("section .shortcuts").count(), 0);
  assert.equal(await win.evaluate(() => window.reads ?? 0), 0);
  await keys.click();
  await win.getByRole("heading", { name: "按键重映射", exact: true }).waitFor();
  assert.equal(await keys.getAttribute("aria-current"), "page");
  await win.getByRole("switch").click();
  await win.evaluate(() => (window.conflict = true));
  await nativeClick("保存映射");
  await win.getByText("快捷键已被占用").waitFor();
  await win.evaluate(() => (window.conflict = false));
  await nativeClick("保存映射");
  await win.getByText("已保存到本机").waitFor();
  assert.deepEqual(await win.evaluate(() => window.rules), [
    { from: "Ctrl+Alt+A", to: "Win+Shift+S", enabled: false },
  ]);
  await win.setViewportSize({ width: 360, height: 740 });
  await nativeClick("打开导航");
  await keys.locator(".grip").waitFor();
  await keys.locator(".grip").dragTo(icon("PikPak"));
  assert.equal((await order())[4], "按键重映射");
  await keys.locator(".grip").dragTo(icon("PikPak"));
  assert.deepEqual(await order(), sorted);
  await win.keyboard.press("Escape");
  await nativeClick("添加映射");
  await win.getByLabel("原快捷键主键").selectOption("B");
  await nativeClick("确定");
  assert.equal(await win.getByRole("switch").count(), 2);
  assert(
    await win.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await win.getByRole("button", { name: "删除映射" }).last().click();
  assert.equal(await win.getByRole("switch").count(), 1);
  await win.getByRole("switch").click();
  await nativeClick("保存映射");
  await win.waitForFunction(() => window.rules[0].enabled);
  await win.setViewportSize({ width: 1120, height: 760 });
  await nativeClick("插件中心");
  await nativeClick("停用 · 按键重映射");
  assert.equal(await keys.count(), 0);
  await nativeClick("启用 · 按键重映射");
  assert.deepEqual(await order(), sorted);
  await win.keyboard.press("Control+k");
  await win.getByPlaceholder("搜索页面").fill("按键");
  await win.keyboard.press("Enter");
  await win.getByRole("switch").waitFor();
  await win.getByRole("switch").click();
  await nativeClick("保存映射");
  await win.waitForFunction(() => window.rules[0].enabled);
  await nativeClick("插件中心");
  await nativeClick("停用 · PikPak");
  assert.equal(
    await win.locator("nav").getByRole("button", { name: "PikPak" }).count(),
    0,
  );
  await nativeClick("撤销 · 按键重映射");
  await win.waitForFunction(() => window.rules?.[0]?.enabled === false);
  const nativeReads = await win.evaluate(() => window.reads);
  await keys.click();
  await win.getByText(/权限已撤销/).waitFor();
  assert.equal(await win.evaluate(() => window.reads), nativeReads);
  await nativeClick("插件中心");
  await nativeClick("卸载 · 按键重映射");
  await nativeClick("确认卸载");
  await nativeClick("安装 · 按键重映射");
  await nativeClick("确认安装");
  await keys.click();
  await win.getByRole("switch").waitFor();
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
  assert.equal(await win.getByLabel("自动下载目录").count(), 0);
  assert.doesNotMatch(await win.locator("main").innerText(), /rclone|PikPak/);
  const secret = "mock-device-only".repeat(3);
  await win.getByLabel("设备密钥").fill(secret);
  await win.getByRole("button", { name: "启动设备" }).click();
  await win.getByRole("button", { name: "停止设备" }).click();
  await nativeClick("插件中心");
  await nativeClick("启用 · PikPak");
  await icon("PikPak").click();
  await win.getByRole("tab", { name: "设置" }).click();
  await win.getByLabel("自动下载", { exact: true }).click();
  await win.getByLabel("自动下载目录").fill("../bad");
  await nativeClick("保存设置");
  await win.getByRole("alert").waitFor();
  await win.getByLabel("自动下载目录").fill("inbox");
  await win.getByLabel("保存子目录").fill("archive");
  await nativeClick("保存设置");
  await win
    .getByText(/已保存/)
    .first()
    .waitFor();
  await icon("我的设备").click();
  await win.getByLabel("设备密钥").fill(secret);
  await nativeClick("启动设备");
  await nativeClick("插件中心");
  await nativeClick("停用 · PikPak");
  await win.waitForFunction(() =>
    window.calls.some(
      ([cmd, args]) => cmd === "configure_device" && args.profile === null,
    ),
  );
  const starts = await win.evaluate(() =>
    window.calls.filter(([cmd, args]) => cmd === "manage_device" && args.start),
  );
  assert.equal(starts[0][1].profile, null);
  assert.deepEqual(starts[1][1].profile, {
    account: "pikpak",
    auto: "inbox",
    folder: "archive",
  });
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
