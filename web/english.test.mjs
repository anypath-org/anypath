// The client in English (openspec/changes/english-interface): walks through
// its pages and finds no Chinese left on them. With SHOTS set, saves pictures.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { pack } from "../packages/sdk-js/sign.mjs";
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
  device("b", "Desk PC", "windows", ["files"], "local"),
  device("e", "MacBook", "macos", ["files"], "direct"),
  device("9", "Home server", "linux", ["files"], "direct"),
  device("a", "Phone", "android", [], "relay"),
  device("d", "Old laptop", "windows", [], "", 3),
];

const signer = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
}).privateKey;
const plugin = {
  apiVersion: 1,
  view: "web",
  id: "org.example.reader",
  name: "阅读",
  version: "1.0.0",
  description: "读订阅的文章",
  changelog: "第一版",
  permissions: ["storage", "sync", "hotkeys", "background"],
  hotkeys: [{ id: "open", title: "打开阅读", key: "Ctrl+Alt+R" }],
  html: `<!doctype html><html><head><script>
    document.addEventListener("DOMContentLoaded", () => {
      document.body.textContent = "Speaks " + anypath.language;
      anypath.local("x").catch((e) => {
        document.body.append(" · " + (e.message === "未授权") + " · " + e.text);
      });
    })</script></head><body></body></html>`,
  locales: {
    en: {
      name: "Reader",
      description: "Reads the articles you follow",
      changelog: "First version",
      hotkeys: { open: "Open reader" },
    },
  },
};
const market = [pack(plugin, signer)];
// Plugins shipped with the client say what their packages say.
const shipped = JSON.parse(
  readFileSync(new URL("./src/platform/catalog.json", import.meta.url)),
).flatMap(({ payload }) => {
  const m = JSON.parse(Buffer.from(payload, "base64url"));
  return m.locales?.en ? [] : [m.name, m.description, m.changelog];
});
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 1200, height: 740 },
  });
  page.setDefaultTimeout(5000);
  await page.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.hostname === "plugins.anypath.org")
      return r.fulfill({ json: market, headers: cors });
    if (url.origin === nativeOrigin)
      return r.fulfill({
        json: { ...spaceInfo, name: "My space", mesh: true, pluginData: true },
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
          spaces: [{ origin, name: "My space" }],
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
          (window.calls ??= []).push([cmd, args]);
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
            case "read_desktop":
              return { autostart: false, tray: true };
            case "read_proxy":
              return { enabled: false, address: "" };
            case "read_update_source":
              return {
                settings: { mode: "official", server: "", pubkey: "" },
                official: "https://release.example.org",
                officialKey: "test",
                installer: null,
              };
            case "update_progress":
              return { stage: "current", message: "已是最新版本" };
            case "plugin:app|version":
              return "1.0.12";
            case "plugins_state":
              return native;
            case "workspace_request":
              if (args.path === "session")
                return { status: window.name === "out" ? 401 : 204, body: "" };
              if (args.path === "account")
                return ok({ email: "you@example.com" });
              if (args.path === "login")
                return { status: 401, body: "邮箱或密码错误" };
              if (args.path === "devices") return ok(list);
              return { status: 404, body: "not found" };
          }
          return null;
        },
      };
    },
    { origin: nativeOrigin, devices, self },
  );
  const chinese = /[\u4e00-\u9fff].*/g;
  let n = 0;
  // Everything a person can read or a screen reader says.
  const look = async (where) => {
    await page.waitForTimeout(250);
    if (process.env.SHOTS)
      await page.screenshot({
        path: `${process.env.SHOTS}/${String(++n).padStart(2, "0")}-${where}.png`,
      });
    const found = await page.evaluate(() => {
      const out = [document.title, document.body.innerText];
      for (const el of document.querySelectorAll("*"))
        for (const name of ["title", "aria-label", "placeholder", "alt"])
          if (el.getAttribute(name)) out.push(el.getAttribute(name));
      return out.join("\n").replaceAll("简体中文", "");
    });
    const left = (found.match(chinese) ?? []).filter(
      (text) => !shipped.includes(text),
    );
    assert.deepEqual(left, [], where);
  };
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.goto("http://tauri.localhost/");
  await page.getByRole("heading", { name: "Home" }).waitFor();
  await page.getByText("Direct").first().waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  const told = await page.evaluate(() =>
    window.calls
      .filter(([c]) => c === "tray_plugins")
      .map(([, a]) => a.english),
  );
  assert(told.length && told.every(Boolean), "the shell follows");
  await look("home");
  await page.getByLabel("More for Home server").click();
  await look("device-menu");
  await click("Check connection to Home server");
  await page.getByRole("dialog").waitFor();
  await look("connection");
  await page.keyboard.press("Escape");
  await click("Plugins");
  const tab = (name) =>
    page
      .locator(".plugin-tabs")
      .getByRole("button", { name, exact: true })
      .click();
  await look("plugins");
  await tab("Discover");
  await look("discover");
  await page.getByPlaceholder("Search plugins").fill("阅读");
  await page.getByText("Reader", { exact: true }).first().click();
  await look("details");
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Search plugins").fill("");
  await click("Install · Reader");
  const confirm = page.locator(".plugin-confirm");
  await confirm.getByText("Open reader").waitFor();
  await look("install");
  await confirm.getByRole("button", { name: "Install", exact: true }).click();
  await confirm.waitFor({ state: "detached" });
  await page.getByLabel("Plugin settings").first().click();
  await look("plugin-settings");
  await click("Reader");
  await page
    .frameLocator("section iframe")
    .getByText("Speaks en · true · Not allowed")
    .waitFor();
  await look("plugin");
  await click("Settings");
  await look("settings");
  // Everything that opens on this page.
  for (const name of ["Change password", "Network proxy"]) {
    await page.getByRole("button", { name }).first().click();
    await look(name.toLowerCase().replace(" ", "-"));
    await page.keyboard.press("Escape");
  }
  await page.getByText("Update channel", { exact: true }).click();
  for (const name of ["Beta", "Self-hosted", "No updates"]) {
    await page.getByText(name, { exact: true }).first().click();
    await look("updates-" + name.toLowerCase().replace(" ", "-"));
  }
  await page.setViewportSize({ width: 390, height: 780 });
  await look("settings-phone");
  await page.setViewportSize({ width: 1200, height: 740 });
  // Choosing a language redraws the page in it.
  await click("简体中文");
  await page.getByRole("button", { name: "插件中心" }).first().waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.lang),
    "zh-CN",
  );
  await page.getByRole("button", { name: "设置", exact: true }).first().click();
  await click("English");
  await page.getByRole("button", { name: "Plugins" }).first().waitFor();
  // Signed out: errors of the space are translated too.
  await page.evaluate(() => {
    window.name = "out";
  });
  await page.reload();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await look("sign-in");
  await page.getByLabel("Email").fill("you@example.com");
  await page.getByLabel("Password").fill("wrong password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Wrong email or password").waitFor();
  await look("wrong-password");
  await click("Switch space");
  await look("spaces");
  console.log("english ok");
} finally {
  await browser.close();
}
