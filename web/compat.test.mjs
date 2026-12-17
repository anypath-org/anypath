import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { incompatibility } from "./src/platform/sdk.ts";
import {
  browserSlot,
  nativeSlot,
  nativeSpace,
  serveSpace,
} from "./test-space.mjs";

// A beta client satisfies plugin requirements of its upcoming stable release.
{
  const m = {
    apiVersion: 1,
    id: "org.example.beta",
    engines: { anypath: ">=1.0.10" },
  };
  const t = (version) => ({ platform: "windows", arch: "x64", version });
  assert.equal(incompatibility(m, t("1.0.10-beta.1")), "");
  assert.equal(incompatibility(m, t("1.0.10")), "");
  assert.equal(incompatibility(m, t("1.0.9")), "需要 AnyPath >=1.0.10");
  assert.equal(incompatibility(m, t("1.0.10-rc.1")), "无法识别客户端版本");
}

const b = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const p = await b.newPage({ viewport: { width: 360, height: 740 } });
  p.setDefaultTimeout(3000);
  const key = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey;
  const make = (version, patch = {}) =>
    pack(
      {
        id: "org.example.version",
        name: "版本测试",
        version,
        apiVersion: 1,
        permissions: ["storage"],
        view: "script",
        html: '<textarea name="note"></textarea>',
        js: 'anypath.on("noop", () => {})',
        description: "测试",
        ...patch,
      },
      key,
    );
  const slot = browserSlot;
  const entry = (source) => ({
    current: { source },
    enabled: true,
    grants: ["storage"],
    data: "hello",
  });
  const write = async (plugins) =>
    p.evaluate(
      ([slot, plugins]) =>
        localStorage.setItem(slot, JSON.stringify({ schema: 2, plugins })),
      [slot, plugins],
    );
  const state = () =>
    p.evaluate((k) => JSON.parse(localStorage.getItem(k)), slot);
  const market = "https://plugins.anypath.org/registry-v1.json";
  const route = async (r) =>
    r.fulfill({
      path:
        "web/dist" +
        (new URL(r.request().url()).pathname === "/"
          ? "/index.html"
          : new URL(r.request().url()).pathname),
    });
  await serveSpace(p, "https://test.local");
  await p.route(market, (r) =>
    r.fulfill({
      json: [
        make("3.0.0", { engines: { anypath: ">=3.0.0" } }),
        make("2.0.0"),
        make("2.1.0", { platforms: ["android"] }),
        { broken: true },
      ],
    }),
  );
  await p.goto("https://test.local/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const open = async () => {
    await click("打开导航");
    await click("插件中心");
  };
  await open();
  await write([
    { ...entry(make("1.0.0")), previous: { source: {} } },
    entry({}),
    entry(
      make("1.2.3", {
        id: "org.example.paused",
        name: "暂停测试",
        engines: { anypath: "<1.0.0" },
      }),
    ),
  ]);
  await p.reload();
  await open();
  await p.getByText(/隔离了/).waitFor();
  await p
    .getByText(/需要 AnyPath/)
    .first()
    .waitFor();
  // Every space checks the official market by default.
  await p.getByRole("button", { name: /全部更新|个已授权插件/ }).click();
  await click("详情 · 版本测试");
  await p.getByText("回滚至 1.0.0").waitFor();
  await click("关闭详情");
  const saved = await state();
  assert.equal(saved.plugins[0].current.manifest.version, "2.0.0");
  assert.equal(saved.plugins[0].data, "hello");
  assert.equal(saved.quarantine.length, 1);
  assert.equal(saved.plugins[1].data, "hello");
  await p.reload();
  await open();
  await click("详情 · 版本测试");
  await click("回滚至 1.0.0");
  await click("关闭详情");
  assert.equal((await state()).plugins[0].current.manifest.version, "1.0.0");
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await write([entry(make("1.0.0", { engines: { anypath: "<2.0.0" } }))]);
  await p.reload();
  await open();
  // Request preflight immediately, while the catalog may still be loading.
  const lines = await p.evaluate(async () => {
    const result = await window.__pluginReview("3.0.0");
    result.stage();
    return result.lines;
  });
  assert.match(lines.join(" "), /同步升级至 3.0.0/);
  assert.equal(
    (await state()).plugins[0].current.source.payload,
    make("1.0.0", { engines: { anypath: "<2.0.0" } }).payload,
  );
  await p.evaluate((k) => {
    const data = JSON.parse(localStorage.getItem(k));
    data.auto = true;
    data.plugins[0].grants = [];
    localStorage.setItem(k, JSON.stringify(data));
  }, slot);
  await p.reload();
  await open();
  await p.getByText(/重新确认权限/).waitFor();
  assert.equal((await state()).plugins[0].grants.length, 0);
  await click("详情 · 版本测试");
  await click("授权 · 版本测试");
  await click("关闭详情");
  await p.reload();
  await open();
  await click("详情 · 版本测试");
  await p.getByText("回滚至 1.0.0").waitFor();
  await click("回滚至 1.0.0");
  await click("关闭详情");
  await p.reload();
  await open();
  await p.getByText(/检查完成/).waitFor();
  assert.equal((await state()).plugins[0].current.manifest.version, "1.0.0");
  const version = JSON.parse(
    readFileSync(new URL("package.json", import.meta.url)),
  ).version;
  const staged = "plugin-stage:" + slot;
  await p.evaluate(
    ({ version, staged, item }) =>
      localStorage.setItem(staged, JSON.stringify({ version, items: [item] })),
    { version, staged, item: make("2.2.0") },
  );
  await p.reload();
  await open();
  await p
    .locator(".installed-rows li", { hasText: "版本测试" })
    .getByText("2.2.0", { exact: true })
    .waitFor();
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), staged), null);
  const broken = entry(make("2.3.0"));
  broken.previous = { source: make("2.2.0") };
  await write([broken]);
  await p.reload();
  await open();
  await p.evaluate(() => {
    const create = document.createElement.bind(document);
    document.createElement = (tag, ...other) => {
      if (tag === "textarea") throw Error("测试插件渲染失败");
      return create(tag, ...other);
    };
  });
  await click("打开导航");
  await click("版本测试");
  await p.getByText(/已恢复到上一版本/).waitFor();
  assert.equal((await state()).plugins[0].current.manifest.version, "2.2.0");
  for (const [userAgent, platform] of [
    ["Android", "android"],
    ["Windows", "windows"],
  ]) {
    const w = await b.newPage({
      userAgent,
      viewport: { width: 1024, height: 800 },
    });
    w.setDefaultTimeout(3000);
    await w.route("http://tauri.localhost/**", route);
    await w.addInitScript(
      ({ slot, plugin }) => {
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: "main" } },
          invoke: async (cmd, args) => {
            if (cmd === "activate_shortcuts") window.activated = args.enabled;
            return false;
          },
        };
        window.__ANYPATH_ARCH__ = "aarch64";
        localStorage.setItem(
          slot,
          JSON.stringify({ schema: 2, plugins: [plugin] }),
        );
      },
      {
        slot: nativeSlot,
        plugin: entry(
          make("1.0.0", { platforms: ["android"], architectures: ["arm64"] }),
        ),
      },
    );
    await nativeSpace(w);
    await w.goto("http://tauri.localhost/");
    await w
      .getByRole("button", { name: "插件中心", exact: true })
      .first()
      .click();
    if (platform === "android")
      await w
        .getByRole("button", { name: "版本测试", exact: true })
        .first()
        .click();
    else {
      await w.waitForFunction(() => window.activated === false);
      assert.equal(await w.locator('nav [title="版本测试"]').count(), 0);
    }
    await w.close();
  }
  // Plugins left in the removed local space move into the first empty space
  // this client opens, then the old copy is deleted. A space that already
  // has settings keeps them and the old copy waits for the next one.
  for (const existing of [true, false]) {
    const w = await b.newPage({ viewport: { width: 1024, height: 800 } });
    w.setDefaultTimeout(3000);
    await w.route("http://tauri.localhost/**", route);
    await w.addInitScript(
      ({ slot, plugin, existing }) => {
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: "main" } },
          invoke: async () => false,
        };
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem(
          "anypath.v1.local",
          JSON.stringify({ schema: 2, plugins: [plugin] }),
        );
        if (existing)
          localStorage.setItem(
            slot,
            JSON.stringify({ schema: 2, plugins: [] }),
          );
      },
      { slot: nativeSlot, plugin: entry(make("1.0.0")), existing },
    );
    await nativeSpace(w);
    await w.goto("http://tauri.localhost/");
    await w
      .getByRole("button", { name: "插件中心", exact: true })
      .first()
      .waitFor();
    const left = () =>
      w.evaluate(() => localStorage.getItem("anypath.v1.local"));
    if (existing) {
      assert.notEqual(await left(), null, "kept for another space");
      assert.equal(await w.locator('nav [title="版本测试"]').count(), 0);
    } else {
      await w.locator('nav [title="版本测试"]').waitFor();
      await w.waitForFunction(() => !localStorage.getItem("anypath.v1.local"));
    }
    await w.close();
  }
  console.log("故障隔离、暂停、最高兼容版本、数据回滚和窄屏通过");
} finally {
  await b.close();
}
