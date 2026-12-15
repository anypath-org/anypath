import { generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { incompatibility } from "./src/platform/sdk.ts";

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
  const slot = "anypath.v1.local";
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
  await p.route("https://test.local/**", route);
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
  await p.goto("https://test.local/?local=1");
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
  await click("启用在线检查");
  await click("更新已授权插件");
  await p.getByText("回滚至 1.0.0").waitFor();
  const saved = await state();
  assert.equal(saved.plugins[0].current.manifest.version, "2.0.0");
  assert.equal(saved.plugins[0].data, "hello");
  assert.equal(saved.quarantine.length, 1);
  assert.equal(saved.plugins[1].data, "hello");
  await p.reload();
  await open();
  await click("回滚至 1.0.0");
  assert.equal((await state()).plugins[0].current.manifest.version, "1.0.0");
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await write([entry(make("1.0.0", { engines: { anypath: "<2.0.0" } }))]);
  await p.reload();
  await open();
  await click("启用在线检查");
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
  await p.getByText(/需要单独确认/).waitFor();
  assert.equal((await state()).plugins[0].grants.length, 0);
  await click("授权 · 版本测试");
  await p.reload();
  await open();
  await p.getByText("回滚至 1.0.0").waitFor();
  await click("回滚至 1.0.0");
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
  await p.getByText(/v2.2.0/).waitFor();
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
        slot,
        plugin: entry(
          make("1.0.0", { platforms: ["android"], architectures: ["arm64"] }),
        ),
      },
    );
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
  console.log("故障隔离、暂停、最高兼容版本、数据回滚和窄屏通过");
} finally {
  await b.close();
}
