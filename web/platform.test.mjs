import { seedLegacyPlugins } from "./legacy-plugins.mjs";
import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  browserSlot,
  nativeSlot,
  nativeSpace,
  officialMarket,
  serveSpace,
  spaceInfo,
} from "./test-space.mjs";
// The confirm button names what happens: 安装, 升级到 x, 重新安装 or 降级到 x.
const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
// Signed PikPak 1.0.1 package, as installed before the plugin was retired.
const retiredPackage = JSON.parse(
  readFileSync(new URL("./retired-plugin.json", import.meta.url), "utf8"),
);
const gone = [
  "PikPak",
  "本地文件",
  "下载任务",
  "数据看板",
  "文件同步",
  "设备概况",
  "导入统计",
];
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
  const p = await b.newPage({
    locale: "zh-CN",
    viewport: { width: 1050, height: 680 },
  });
  p.setDefaultTimeout(2500);
  const errors = [],
    api = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await serveSpace(p, "https://test.local", { api });
  // A space without saved settings starts with no plugins; the bundled
  // packages are offered by the built-in market instead.
  const fresh = await b.newPage({
    locale: "zh-CN",
    viewport: { width: 1050, height: 680 },
  });
  fresh.setDefaultTimeout(2500);
  await serveSpace(fresh, "https://test.local");
  await fresh.goto("https://test.local/");
  const freshNav = fresh.locator("nav");
  await freshNav
    .getByRole("button", { name: "插件中心", exact: true })
    .waitFor();
  for (const name of gone)
    assert.equal(await freshNav.locator(`[title="${name}"]`).count(), 0, name);
  assert.equal(await freshNav.getByRole("separator").count(), 0);
  await freshNav.getByRole("button", { name: "插件中心", exact: true }).click();
  // The retired plugins are not offered either. With nothing installed the
  // plugin center opens on the catalog, which has only two views.
  await fresh.getByLabel("插件设置").waitFor();
  assert.equal(
    await fresh
      .getByRole("button", { name: "发现" })
      .getAttribute("aria-pressed"),
    "true",
  );
  for (const name of ["全部", "插件市场", "可更新"])
    assert.equal(
      await fresh.getByRole("button", { name, exact: true }).count(),
      0,
      name,
    );
  for (const name of gone)
    assert.equal(
      await fresh.getByRole("button", { name: "安装 · " + name }).count(),
      0,
      name,
    );
  await fresh.close();
  await seedLegacyPlugins(p);
  await p.goto("https://test.local/");
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).first().click();
  await click("插件中心");
  const webNav = p.locator("nav");
  assert.equal(await webNav.locator('[title="按键重映射"]').count(), 0);
  // Migrating the old module switches no longer installs retired plugins.
  await p.getByLabel("插件设置").waitFor();
  await click("发现");
  for (const name of gone) {
    assert.equal(await btn(name).count(), 0, name);
    assert.equal(await btn("安装 · " + name).count(), 0, name);
  }
  assert.equal(await webNav.getByRole("separator").count(), 0);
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
  await upload(retiredPackage);
  await p.getByRole("alert").filter({ hasText: "已下架" }).waitFor();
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
  await click(confirmInstall);
  await click("备忘");
  await p.locator(".script-view textarea").fill("offline");
  await click("保存");
  await p.getByText("已保存 offline").waitFor();
  // Simulate an existing v1 space with a disabled module and a previously
  // installed notes plugin, whose view the host no longer supports.
  await p.evaluate(
    ([notes, name]) => {
      const saved = JSON.parse(localStorage.getItem(name));
      localStorage.setItem(
        name,
        JSON.stringify({
          off: [],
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
    },
    [legacyNotes, browserSlot],
  );
  await p.reload();
  await click("插件中心");
  await btn("停用 · 备忘").waitFor();
  assert.equal(await btn("随手记").count(), 0);
  const kept = await p.evaluate(
    (slot) => JSON.parse(localStorage.getItem(slot)),
    browserSlot,
  );
  assert.equal(kept.quarantine.at(-1).data, "offline");
  // An upgraded space drops a retired plugin without quarantining it, and
  // its package can no longer be imported.
  await p.evaluate(
    ([source, name]) => {
      const saved = JSON.parse(localStorage.getItem(name));
      saved.plugins.push({
        current: { source },
        enabled: true,
        grants: ["cloud.read", "cloud.refresh", "download.start", "files.open"],
        data: "",
      });
      localStorage.setItem(name, JSON.stringify(saved));
    },
    [retiredPackage, browserSlot],
  );
  await p.reload();
  await click("插件中心");
  await btn("停用 · 备忘").waitFor();
  assert.equal(await btn("PikPak").count(), 0);
  await p.waitForFunction(
    ([payload, slot]) => !localStorage.getItem(slot).includes(payload),
    [retiredPackage.payload, browserSlot],
  );
  assert.equal(
    await p.evaluate(
      (slot) => JSON.parse(localStorage.getItem(slot)).quarantine.length,
      browserSlot,
    ),
    kept.quarantine.length,
  );
  await click("备忘");
  await p.getByText("已保存 offline").waitFor();
  await click("插件中心");
  // Permissions, disabling and removal live in the plugin's details.
  await click("详情 · 备忘");
  await p
    .locator("dialog.plugin-details")
    .getByText("读写此插件在本机的私有数据")
    .waitFor();
  await click("收回权限 · 备忘");
  await click("关闭详情");
  await click("备忘");
  await p.getByText("权限已撤销，请在插件中心重新授权。").waitFor();
  await click("插件中心");
  await click("详情 · 备忘");
  await click("卸载 · 备忘");
  await click("卸载");
  assert.equal(await p.locator("dialog.plugin-details").count(), 0);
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
  await click(confirmInstall);
  await btn("停用 · 辅助指南").waitFor();
  assert.equal(
    await webNav.getByRole("button", { name: "辅助指南" }).count(),
    0,
  );
  await upload(pack(guide, key));
  await click(confirmInstall);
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
  await click(confirmInstall);
  await click("操作指南");
  await p.getByText("新增内容").waitFor();
  await click("插件中心");
  // There is no way back to the old version; disabling sits next to
  // uninstalling at the end of the details.
  await click("详情 · 操作指南");
  const details = p.locator("dialog.plugin-details");
  assert.equal(await details.getByText(/回滚/).count(), 0);
  assert.deepEqual(await details.locator(".plugin-actions").allInnerTexts(), [
    "停用\n卸载",
  ]);
  await details.getByRole("button", { name: "停用", exact: true }).click();
  await details.getByRole("button", { name: "启用", exact: true }).click();
  await details.getByRole("button", { name: "停用", exact: true }).waitFor();
  await click("关闭详情");
  await upload(file);
  await click(confirmInstall);
  await click("计步");
  await click("加一");
  await p.getByText("计数 1").waitFor();
  await click("插件中心");
  await upload({ ...file, signature: file.signature.slice(4) });
  await p.getByRole("alert").waitFor();
  await p.route("https://catalog.test/registry.json", (r) =>
    r.fulfill({
      json: [
        pack({ ...example, version: "1.3.0", changelog: "新增计时" }, key),
      ],
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
  await p.getByLabel("插件设置").click();
  await p.getByLabel("注册表地址").fill("https://catalog.test/registry.json");
  await click("读取市场");
  // The update shows on the installed row and is counted above the list;
  // the catalog does not offer a second upgrade.
  await p.getByText("1 个插件有新版本").waitFor();
  await click("发现");
  assert.equal(await btn("升级 · 计步").count(), 0);
  await p
    .locator(".plugin-cards li", { hasText: "计步" })
    .getByText("已安装")
    .waitFor();
  await click("已安装");
  // The plugin center's list styles stay off the sidebar's plugin group.
  assert.deepEqual(
    await webNav.locator(".plugin-list").evaluate((el) => {
      const c = getComputedStyle(el);
      return [c.borderTopWidth, c.borderRadius, c.backgroundColor];
    }),
    ["0px", "0px", "rgba(0, 0, 0, 0)"],
  );
  await click("升级 · 计步");
  // The confirmation names the upgrade, shows what changes and folds the
  // fingerprint away; focus does not ring the close button.
  const ask = p.getByRole("dialog", { name: "升级「计步」" });
  await ask.getByText("v1.2.0 → v1.3.0 · 脚本").waitFor();
  await ask.getByText("新增计时").waitFor();
  assert.equal(await ask.getByText("签名有效", { exact: true }).count(), 1);
  assert.ok(!(await ask.locator("details code").last().isVisible()));
  assert.equal(
    await p.evaluate(() => document.activeElement?.tagName),
    "DIALOG",
  );
  await ask.getByText("签名有效", { exact: true }).click();
  assert.ok(await ask.locator("details code").last().isVisible());
  await ask.getByText("签名有效", { exact: true }).click();
  // The warning about its kind is the first entry of the permission list.
  await ask
    .locator("section li")
    .first()
    .getByText("在隔离环境中运行")
    .waitFor();
  await ask.getByRole("button", { name: "升级到 1.3.0", exact: true }).click();
  await click("详情 · 计步");
  await p.locator(".plugin-version", { hasText: "1.3.0" }).waitFor();
  await click("关闭详情");
  await click("计步");
  await p.getByText("计数 1").waitFor();
  await click("插件中心");
  await click("停用 · 操作指南");
  await p.reload();
  assert.equal(await btn("操作指南").count(), 0);
  await p.keyboard.press("Control+k");
  assert.equal(await btn("操作指南").count(), 0);
  await p.keyboard.press("Escape");
  await click("插件中心");
  await p.setViewportSize({ width: 360, height: 740 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  // The home page lists the account's devices; plugins call nothing else.
  assert.deepEqual(
    api.filter((path) => path !== "/api/devices"),
    [],
  );
  assert.deepEqual(errors, []);
  // A separate browser space retains its own defaults and permissions.
  const online = await b.newPage({
    locale: "zh-CN",
    viewport: { width: 1120, height: 760 },
  });
  online.setDefaultTimeout(3500);
  const removed = [];
  await officialMarket(online);
  await online.route("https://test.local/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    // Nothing reads records or the download device any more.
    if (["/api/records", "/api/state", "/api/file"].includes(path))
      removed.push(path);
    if (path.startsWith("/api/")) return r.fulfill({ json: {} });
    // A signed-in self-hosted space.
    if (path === "/workspace/info") return r.fulfill({ json: spaceInfo });
    return r.fulfill({
      path: "web/dist" + (path === "/" ? "/index.html" : path),
    });
  });
  await online.goto("https://test.local/");
  const hit = (name) =>
    online.getByRole("button", { name, exact: true }).first().click();
  // A remote space also starts empty and is offered no retired plugin.
  await hit("插件中心");
  await online.getByLabel("插件设置").waitFor();
  for (const name of gone)
    assert.equal(
      await online.getByRole("button", { name: "安装 · " + name }).count(),
      0,
      name,
    );
  // Every space has accounts and their devices (docs/decisions/0012).
  await online.locator("nav").getByRole("button", { name: "首页" }).click();
  await online.getByRole("heading", { name: "我的设备" }).waitFor();
  await online.locator("nav").getByRole("button", { name: "插件中心" }).click();
  const importPage = (manifest) =>
    online.getByLabel("导入插件").setInputFiles({
      name: "reader.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pack(manifest, key))),
    });
  // File and record components were removed with their plugins.
  await importPage({
    ...guide,
    id: "org.example.reader",
    name: "只读空间",
    permissions: ["cloud.read", "records.read"],
    blocks: [
      { type: "records", limit: 1, empty: "无记录" },
      { type: "files", source: "cloud", actions: [], empty: "无文件" },
    ],
  });
  await online.getByRole("alert").filter({ hasText: "不兼容" }).waitFor();
  await importPage({ ...guide, id: "org.example.reader", name: "只读空间" });
  await hit(confirmInstall);
  await hit("只读空间");
  await online.getByText("第一版").waitFor();
  await online.reload();
  await hit("只读空间");
  await online.getByText("第一版").waitFor();
  assert.deepEqual(removed, []);
  await online.close();
  const win = await b.newPage({
    locale: "zh-CN",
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
        window.calls.push([cmd, args]);
        if (cmd === "plugin:event|listen" && args.event === "shortcut-recorded")
          window.recorded = (payload) => args.handler({ payload });
        if (cmd === "open_workspace") return "demo";
        if (cmd === "workspace_request") return { status: 401, body: "请登录" };
        return false;
      },
      transformCallback: (fn) => fn,
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  });
  await nativeSpace(win);
  await win.goto("http://tauri.localhost/");
  const nativeClick = (name) =>
    win.getByRole("button", { name, exact: true }).first().click();
  const nav = win.locator("nav");
  const icon = (name) => nav.getByRole("button", { name, exact: true });
  const order = () =>
    nav.locator("button").evaluateAll((list) => list.map((el) => el.title));
  const core = ["首页", "插件中心"];
  // Key remapping is the only built-in plugin left; imported pages fill the
  // rest of the sidebar, ordered ahead of it.
  const initial = [
    "指南一",
    "指南二",
    "指南三",
    "指南四",
    "指南五",
    "按键重映射",
  ];
  await icon("首页").waitFor();
  await nativeClick("插件中心");
  for (const [i, name] of initial.slice(0, -1).entries()) {
    await win.getByLabel("导入插件").setInputFiles({
      name: "page.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify(
          pack({ ...guide, id: "org.example.page" + i, name }, key),
        ),
      ),
    });
    await nativeClick(confirmInstall);
    await icon(name).waitFor();
  }
  await win.waitForFunction(
    (slot) => localStorage.getItem(slot)?.includes("org.example.page4"),
    nativeSlot,
  );
  await win.evaluate((name) => {
    const saved = JSON.parse(localStorage.getItem(name));
    saved.sidebarOrder = [
      ...[0, 1, 2, 3, 4].map((i) => "plugin:org.example.page" + i),
      "plugin:org.anypath.business.shortcuts",
    ];
    localStorage.setItem(name, JSON.stringify(saved));
  }, nativeSlot);
  await win.reload();
  await icon("首页").waitFor();
  assert.deepEqual(await order(), [...core, ...initial, "设置"]);
  // Plugins follow the built-in entries without a divider line.
  assert.equal(await nav.getByRole("separator").count(), 0);
  assert.equal(await nav.locator(".nav-divider").count(), 0);
  const keys = icon("按键重映射");
  assert.equal(await keys.locator(".grip").isVisible(), false);
  const assertAligned = async () => {
    const main = await icon("首页").locator("svg").boundingBox();
    assert.equal((await keys.locator("svg").first().boundingBox()).x, main.x);
  };
  await assertAligned();
  // Holding the mouse on an icon lifts it without opening the page.
  const before = await win.locator("h1").innerText();
  await keys.hover();
  await win.mouse.down();
  await win.waitForTimeout(650);
  assert.equal(await keys.getAttribute("data-dragging"), "true");
  await win.mouse.up();
  assert.equal(await win.locator("h1").innerText(), before);
  assert.equal(await keys.getAttribute("data-dragging"), null);
  await keys.dragTo(icon("指南一"));
  const sorted = [...core, "按键重映射", ...initial.slice(0, -1), "设置"];
  assert.deepEqual(await order(), sorted);
  await win.getByRole("heading", { name: "首页" }).waitFor();
  await win.reload();
  await keys.waitFor();
  assert.deepEqual(await order(), sorted);
  await keys.press("Alt+ArrowDown");
  assert.equal((await order())[core.length + 1], "按键重映射");
  await keys.press("Alt+ArrowUp");
  // Short enough that the plugins clearly overflow their area.
  await win.setViewportSize({ width: 1050, height: 340 });
  const gear = icon("设置");
  const fixed = await gear.boundingBox();
  const home = await icon("首页").boundingBox();
  await icon("指南五").scrollIntoViewIfNeeded();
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
  // Changes take effect at once. One that fails leaves the switch as it was.
  const enabled = (on) =>
    win.getByRole("switch", { checked: on }).first().waitFor();
  await win.evaluate(() => (window.conflict = true));
  await win.getByRole("switch").click();
  await win.getByText("快捷键已被占用").waitFor();
  await enabled(true);
  await win.evaluate(() => (window.conflict = false));
  await win.getByRole("switch").click();
  await enabled(false);
  assert.equal(await win.getByText("快捷键已被占用").count(), 0);
  assert.deepEqual(await win.evaluate(() => window.rules), [
    { from: "Ctrl+Alt+A", to: "Win+Shift+S", enabled: false },
  ]);
  await win.setViewportSize({ width: 360, height: 740 });
  await nativeClick("打开导航");
  await keys.locator(".grip").waitFor();
  await keys.locator(".grip").dragTo(icon("指南一"));
  assert.equal((await order())[core.length + 1], "按键重映射");
  await keys.locator(".grip").dragTo(icon("指南一"));
  assert.deepEqual(await order(), sorted);
  // Touch: a long press anywhere on an icon lifts it for dragging. A quick
  // swipe leaves the order alone, and a long press alone opens nothing.
  const cdp = await win.context().newCDPSession(win);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  const spot = async (l) => {
    const r = await l.boundingBox();
    return { x: r.x + r.width / 3, y: r.y + r.height / 2 };
  };
  const touch = (type, point) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point ? [point] : [],
    });
  const press = async (from, to, wait) => {
    const a = await spot(from),
      z = await spot(to);
    await touch("touchStart", a);
    await win.waitForTimeout(wait);
    for (let i = 1; i <= 8; i++)
      await touch("touchMove", { x: a.x, y: a.y + ((z.y - a.y) * i) / 8 });
    await touch("touchEnd");
    await win.waitForTimeout(100);
  };
  const shown = await win.locator("h1").innerText();
  await press(keys, icon("指南一"), 60);
  assert.deepEqual(await order(), sorted);
  await press(keys, keys, 650);
  assert.deepEqual(await order(), sorted);
  assert.equal(await win.locator("h1").innerText(), shown);
  await press(keys, icon("指南一"), 650);
  assert.equal((await order())[core.length + 1], "按键重映射");
  assert.equal(await win.locator("h1").innerText(), shown);
  await press(keys, icon("指南一"), 650);
  assert.deepEqual(await order(), sorted);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await win.keyboard.press("Escape");
  await nativeClick("添加映射");
  const source = win.getByRole("button", { name: /^录入原快捷键/ });
  const target = win.getByRole("button", { name: /^录入目标快捷键/ });
  const waiting = win.getByText("请按下按键，Esc 取消");
  const recording = () =>
    win.evaluate(
      () => window.calls.findLast(([c]) => c === "record_shortcuts")?.[1].on,
    );
  const ok = win.getByRole("button", { name: "确定", exact: true });
  const enter = async (field, keys, shown = keys) => {
    await field.click();
    await waiting.waitFor();
    assert.equal(await recording(), true);
    await win.keyboard.press(keys);
    await waiting.waitFor({ state: "detached" });
    assert.equal(await field.innerText(), shown);
    assert.equal(await recording(), false);
  };
  await enter(target, "Space");
  await enter(target, "Enter");
  await enter(target, "Control+Slash", "Ctrl+/");
  await enter(target, "Tab");
  await enter(target, "ArrowLeft", "Left");
  assert.equal(await ok.isEnabled(), true);
  await enter(source, "Q");
  await win.getByText(/^原快捷键须包含修饰键/).waitFor();
  assert.equal(await ok.isEnabled(), false);
  await enter(source, "PrintScreen");
  await enter(source, "F8");
  assert.equal(await ok.isEnabled(), true);
  await enter(source, "Control+Alt+Delete", "Ctrl+Alt+Delete");
  assert.equal(await ok.isEnabled(), false);
  await enter(source, "F8");
  // Escape and a click elsewhere end the recording, not the dialog.
  for (const stop of [
    () => win.keyboard.press("Escape"),
    () => win.getByRole("heading", { name: "添加映射" }).click(),
  ]) {
    await source.click();
    await waiting.waitFor();
    await stop();
    await waiting.waitFor({ state: "detached" });
    assert.equal(await source.innerText(), "F8");
  }
  // Win combinations the system takes over leave a way to go on.
  await source.click();
  await win.keyboard.down("Meta");
  await win.evaluate(() => dispatchEvent(new Event("blur")));
  await win.keyboard.up("Meta");
  await win.getByText(/^系统占用了这组按键/).waitFor();
  // A mapping that is on is reported by the shell.
  await source.click();
  await waiting.waitFor();
  await win.evaluate(() => window.recorded("Ctrl+Alt+A"));
  await waiting.waitFor({ state: "detached" });
  assert.equal(await source.innerText(), "Ctrl+Alt+A");
  await win.getByRole("button", { name: "手动选择原快捷键" }).click();
  await win.getByLabel("原快捷键主键").selectOption("B");
  assert.equal(await source.innerText(), "Ctrl+Alt+B");
  if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT });
  // A key that is taken is told in the dialog, which stays open.
  await win.evaluate(() => (window.conflict = true));
  await nativeClick("确定");
  await win.getByRole("dialog").getByText("快捷键已被占用").waitFor();
  await win.evaluate(() => (window.conflict = false));
  await nativeClick("确定");
  await win.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(await win.getByRole("switch").count(), 2);
  assert.deepEqual(await win.evaluate(() => window.rules[1]), {
    from: "Ctrl+Alt+B",
    to: "Left",
    enabled: true,
  });
  assert(
    await win.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await win.getByRole("button", { name: "删除映射" }).last().click();
  await win.waitForFunction(() => window.rules.length === 1);
  assert.equal(await win.getByRole("switch").count(), 1);
  await win.getByRole("switch").click();
  await win.waitForFunction(() => window.rules[0].enabled);
  await win.setViewportSize({ width: 1120, height: 760 });
  await nativeClick("插件中心");
  await nativeClick("停用 · 按键重映射");
  assert.equal(await keys.count(), 0);
  // Key remapping follows the plugin in whichever space is open.
  await win.waitForFunction(
    () =>
      window.calls.findLast(([cmd]) => cmd === "activate_shortcuts")?.[1]
        .enabled === false,
  );
  await nativeClick("启用 · 按键重映射");
  assert.deepEqual(await order(), sorted);
  await win.keyboard.press("Control+k");
  assert.equal(await win.getByPlaceholder(/搜索页面/).count(), 0);
  await nativeClick("首页");
  await win.getByRole("button", { name: "打开 按键重映射" }).click();
  await win.getByRole("switch").waitFor();
  await win.getByRole("switch").click();
  await win.waitForFunction(() => window.rules[0].enabled);
  await nativeClick("插件中心");
  await nativeClick("详情 · 按键重映射");
  await nativeClick("收回权限 · 按键重映射");
  await nativeClick("关闭详情");
  await win.waitForFunction(() => window.rules?.[0]?.enabled === false);
  const nativeReads = await win.evaluate(() => window.reads);
  await keys.click();
  await win.getByText(/权限已撤销/).waitFor();
  assert.equal(await win.evaluate(() => window.reads), nativeReads);
  await nativeClick("插件中心");
  await nativeClick("详情 · 按键重映射");
  await nativeClick("卸载 · 按键重映射");
  await nativeClick("卸载");
  await nativeClick("发现");
  await nativeClick("安装 · 按键重映射");
  await nativeClick(confirmInstall);
  await keys.click();
  await win.getByRole("switch").waitFor();
  assert.equal(await win.evaluate(() => window.rules[0].enabled), false);
  // Every space lists the account's devices (docs/decisions/0012).
  await nativeClick("首页");
  await win.getByRole("heading", { name: "我的设备" }).waitFor();
  await nativeClick("设置");
  await win.getByRole("button", { name: /返回本地空间|切换空间/ }).click();
  await win.getByText("上次使用", { exact: true }).waitFor();
  const calls = await win.evaluate(() => window.calls);
  assert.ok(
    calls.some(
      ([cmd, v]) =>
        cmd === "open_workspace" && v.server === "https://demo.example.org",
    ),
  );
  // Connecting no longer pairs this computer or starts a built-in device.
  assert.ok(
    calls.every(
      ([cmd, v]) =>
        !["manage_device", "pair_workspace", "configure_device"].includes(
          cmd,
        ) && v?.pair === undefined,
    ),
  );
  console.log("Local workspace, marketplace and simulated desktop passed");
} finally {
  await b.close();
}
