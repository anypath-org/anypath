// Installed plugins as cards: what needs the user first, what is off last,
// and nothing said about a plugin that simply works
// (openspec/changes/plugin-center-layout). With SHOTS set, saves pictures.
import { nativeSpace, nativeSlot } from "./test-space.mjs";
import { createHash, createPublicKey, generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const fingerprint = createHash("sha256")
  .update(createPublicKey(key).export({ format: "der", type: "spki" }))
  .digest("hex");
const make = (id, name, extra) => ({
  apiVersion: 1,
  view: "native",
  id: "org.example." + id,
  name,
  version: "1.0.0",
  description: name + "的介绍。后面还有很长的一段话。",
  permissions: [],
  html: "<!doctype html><html><head></head><body><p>就绪</p></body></html>",
  programs: {
    "linux-x64": {
      url: `https://releases.anypath.org/plugins/${id}/1.0.0/linux-x64`,
      size: 4_000_000,
      sha256: "0".repeat(64),
    },
  },
  ...extra,
});
const list = [
  make("drives", "网盘", {
    summary: "PikPak、S3、SMB 和 WebDAV",
    locales: { en: { name: "Drives", description: "Cloud drives. More." } },
  }),
  make("files", "文件"),
  make("shot", "截图"),
  make("mail", "邮箱", { permissions: ["storage"] }),
  make("rss", "阅读"),
  make("bar", "菜单栏"),
];
const newer = { ...list[4], version: "1.1.0" };
const offBar = { ...list[5], version: "1.1.0" };
const installed = (m) => ({
  current: { source: pack(m, key) },
  grants: m.name === "邮箱" ? [] : m.permissions,
  enabled: m.name !== "菜单栏",
  data: "",
});

const browser = await chromium.launch({ executablePath: process.env.CHROME });
async function open(locale, options = {}) {
  const p = await browser.newPage({
    locale,
    viewport: { width: 1080, height: 780 },
    ...options,
  });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await p.addInitScript(
    ({ fingerprint, slot, store, states }) => {
      window.__ANYPATH_ARCH__ = "x86_64";
      window.__ANYPATH_OS__ = "linux";
      window.__ANYPATH_TEST_PUBLISHER__ = fingerprint;
      if (window === top && !localStorage.getItem(slot))
        localStorage.setItem(slot, JSON.stringify(store));
      let n = 0;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => ++n,
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) =>
          cmd === "plugin:event|listen"
            ? args.handler
            : cmd === "plugins_state"
              ? states
              : null,
      };
    },
    {
      fingerprint,
      slot: nativeSlot,
      store: {
        schema: 2,
        sidebarOrder: ["plugin:org.example.files", "plugin:org.example.drives"],
        plugins: list.map(installed),
      },
      states: list.slice(0, 5).map((m) => ({
        id: m.id,
        version: m.version,
        ...(m.name === "截图"
          ? { state: "failed", error: "没有录屏权限" }
          : { state: "running" }),
      })),
    },
  );
  await nativeSpace(p);
  await p.route("https://plugins.anypath.org/**", (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: [pack(newer, key), pack(offBar, key)],
    }),
  );
  await p.goto("http://tauri.localhost/");
  return p;
}
const screen = (p, name) =>
  process.env.SHOTS &&
  p.screenshot({ path: process.env.SHOTS + "/installed-" + name + ".png" });
const groups = (p) =>
  p
    .locator(".installed-group")
    .evaluateAll((all) =>
      all.map((g) => [
        g.querySelector("h2").innerText.replace(/\s+/g, " "),
        ...[...g.querySelectorAll("li b")].map((b) => b.innerText),
      ]),
    );
const fits = (p) =>
  p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

try {
  const p = await open("zh-CN");
  const button = (name) => p.getByRole("button", { name, exact: true });
  const card = (name) => p.locator(".installed-rows > li", { hasText: name });
  await button("插件中心").first().click();
  await button("升级 · 阅读").waitFor();
  await p.getByText("没有录屏权限").waitFor();
  assert.deepEqual(await groups(p), [
    ["需要处理 3", "截图", "邮箱", "阅读"],
    ["使用中 2", "文件", "网盘"], // as in the sidebar
    ["已停用 1", "菜单栏"],
  ]);
  // One line, and no type, platform, state or version when all is well.
  const words = async (name) =>
    (await card(name).innerText()).split(/\s*\n\s*/).filter(Boolean);
  assert.deepEqual(await words("网盘"), ["网盘", "PikPak、S3、SMB 和 WebDAV"]);
  assert.deepEqual(await words("文件"), ["文件", "文件的介绍"]);
  assert.deepEqual(await words("菜单栏"), ["菜单栏", "有新版本 1.1.0", "更新"]);
  assert.equal((await words("截图")).at(-1), "没有录屏权限");
  await card("邮箱").getByText("未授权", { exact: true }).waitFor();
  await screen(p, "wide");

  // Switching off moves a card; the keyboard opens the details.
  await button("停用 · 文件").click();
  await p.getByText("已停用 2").waitFor();
  assert.deepEqual((await groups(p)).slice(1), [
    ["使用中 1", "网盘"],
    ["已停用 2", "文件", "菜单栏"],
  ]);
  await button("详情 · 网盘").focus();
  await p.keyboard.press("Enter");
  await p
    .getByRole("dialog")
    .getByText(/后面还有很长/)
    .waitFor();
  await button("关闭详情").click();
  await button("详情 · 文件").click();
  await p.getByRole("dialog").getByText("本机程序 · 已停用 · v1.0.0").waitFor();
  await button("关闭详情").click();
  await p.getByLabel("搜索插件").fill("网盘");
  assert.deepEqual(await groups(p), [["使用中 1", "网盘"]]);
  await p.getByLabel("搜索插件").fill("");

  await p.emulateMedia({ colorScheme: "dark" });
  await p.waitForTimeout(400); // colors fade over
  await screen(p, "dark");
  await p.emulateMedia({ colorScheme: "light" });
  await p.setViewportSize({ width: 360, height: 780 });
  assert(await fits(p));
  await screen(p, "phone");
  await p.close();

  // Without a translated line, the translated description speaks.
  const e = await open("en-US");
  await e.getByRole("button", { name: "Plugins" }).first().click();
  await e.getByText("Cloud drives", { exact: true }).waitFor();
  assert.deepEqual(
    (await groups(e)).map((g) => g[0]),
    ["Needs attention 3", "In use 2", "Off 1"],
  );
  await screen(e, "english");
  console.log("installed plugins: ok");
} finally {
  await browser.close();
}
