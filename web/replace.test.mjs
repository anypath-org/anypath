// One plugin replacing others, and native plugins that install as a view
// alone where they ship no program (openspec merge-file-plugins).
import { nativeSpace } from "./test-space.mjs";
import { createHash, createPublicKey, generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
// The confirm button names what happens: 安装, 升级到 x, 重新安装 or 降级到 x.
const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;

const browser = await chromium.launch({ executablePath: process.env.CHROME });
const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const fingerprint = createHash("sha256")
  .update(createPublicKey(key).export({ format: "der", type: "spki" }))
  .digest("hex");
const nas = "a".repeat(32);
const program = (id, version, target) => ({
  url: `https://releases.anypath.org/plugins/${id}/${version}/${target}`,
  size: 10,
  sha256: "0".repeat(64),
});
const page = (body) =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body><p id="out">等待</p><pre id="log"></pre>${body}</body></html>`;
const service = {
  apiVersion: 1,
  view: "native",
  id: "org.example.fileservice",
  name: "文件服务",
  version: "1.0.0",
  description: "旧的共享插件",
  permissions: [],
  html: page("<p>旧设置</p>"),
  services: ["files"],
  programs: {
    "linux-x64": program("org.example.fileservice", "1.0.0", "linux-x64"),
  },
};
const manager = {
  apiVersion: 1,
  view: "web",
  id: "org.example.files",
  name: "文件管理",
  version: "1.0.0",
  description: "旧的浏览插件",
  permissions: ["storage", "services"],
  services: ["files"],
  html: page(`<button id="write">写入</button><script>
anypath.ready.then(() => (document.getElementById("out").textContent = "旧版就绪"));
document.getElementById("write").onclick = () =>
  anypath.storage.set("旧数据").then(() => (document.getElementById("out").textContent = "已写入"));
</script>`),
};
const merged = {
  apiVersion: 1,
  view: "native",
  id: "org.example.files",
  name: "文件",
  version: "2.0.0",
  description: "浏览账号内设备的文件，并在电脑上共享本机文件夹",
  permissions: ["storage", "services"],
  platforms: ["web", "windows", "macos", "linux", "android"],
  replaces: ["org.example.fileservice"],
  services: ["files"],
  html: page(`<button id="run">运行</button><button id="local">本机</button><button id="data">数据</button><script>
const show = (t) => (document.getElementById("out").textContent = t);
anypath.ready.then((info) => {
  document.getElementById("log").textContent = JSON.stringify(info);
  show("就绪");
});
document.getElementById("run").onclick = () =>
  anypath.devices()
    .then((list) => anypath.call(list[0].id, "files", "v1/"))
    .then((r) => show("完成 " + r.status), (e) => show("错误 " + e.message));
document.getElementById("local").onclick = () =>
  anypath.local("shares").then((r) => show("本机 " + r.status), (e) => show("拒绝 " + e.message));
document.getElementById("data").onclick = () =>
  anypath.storage.get().then((v) => show("数据 " + v));
</script>`),
  programs: {
    "linux-x64": program("org.example.files", "2.0.0", "linux-x64"),
    "windows-x64": program("org.example.files", "2.0.0", "windows-x64"),
  },
};
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, key))),
});
// The market lists the merged plugin next to the one it replaces.
const market = (p) =>
  p.route("https://plugins.anypath.org/**", (r) =>
    r.fulfill({
      json: [pack(merged, key), pack(service, key)],
      headers: { "Access-Control-Allow-Origin": "*" },
    }),
  );
const tab = (p, name) =>
  p.locator(".plugin-tabs").getByRole("button", { name, exact: true });
const row = (p, name) =>
  p.locator(".installed-rows > li", {
    has: p.locator("b", { hasText: new RegExp("^" + name + "$") }),
  });

try {
  // ---- Desktop: both old plugins installed, then the update ----
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1080, height: 780 },
  });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin === "http://127.0.0.1:9") {
      const cors = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Expose-Headers": "X-AnyPath-Route",
      };
      if (r.request().method() === "OPTIONS")
        return r.fulfill({ status: 204, headers: cors });
      if (url.pathname.endsWith("/svc/info") || url.pathname.endsWith("/info"))
        return r.fulfill({
          json: { id: nas, services: ["files"] },
          headers: cors,
        });
      return r.fulfill({
        json: [],
        headers: { ...cors, "X-AnyPath-Route": "direct" },
      });
    }
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await p.addInitScript((fp) => {
    window.__ANYPATH_ARCH__ = "x86_64";
    window.__ANYPATH_OS__ = "linux";
    window.__ANYPATH_TEST_PUBLISHER__ = fp;
    window.calls = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (window !== top) throw Error("refused");
        window.calls.push([cmd, args]);
        if (cmd === "node_join" || cmd === "node_status")
          return {
            status: {
              id: "b".repeat(32),
              proxy: "http://127.0.0.1:9",
              token: "secret",
              mesh: "online",
            },
          };
        if (cmd === "plugins_state") return [];
        if (cmd === "plugin_local")
          return { status: 200, type: "application/json", body: "[]" };
        return null;
      },
    };
  }, fingerprint);
  await nativeSpace(p);
  await market(p);
  await p.route("https://demo.example.org/workspace/info", (r) =>
    r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        application: "anypath",
        accounts: 1,
        name: "演示空间",
        register: false,
        reset: false,
        mesh: true,
      },
    }),
  );
  await p.addInitScript((nas) => {
    if (window !== top) return;
    const inner = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (cmd, args) =>
      cmd === "workspace_request" && args.path === "devices"
        ? {
            status: 200,
            body: JSON.stringify([
              { id: nas, name: "NAS", platform: "server", online: true },
            ]),
          }
        : inner(cmd, args);
  }, nas);
  await p.goto("http://tauri.localhost/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await click("插件中心");
  await p.getByLabel("导入插件").setInputFiles(file(service));
  await p.getByText(/可以读写本机用户可访问的全部文件/).waitFor();
  await click(confirmInstall);
  // 只装了文件服务: the row points to the plugin that replaces it, and the
  // market offers only that one.
  await tab(p, "已安装").click();
  await row(p, "文件服务").getByText("已并入「文件」").waitFor();
  await tab(p, "发现").click();
  await p.locator(".plugin-cards li", { hasText: "文件" }).first().waitFor();
  assert.equal(
    await p.locator(".plugin-cards li", { hasText: "文件服务" }).count(),
    0,
    "the replaced plugin is not offered",
  );

  await p.getByLabel("导入插件").setInputFiles(file(manager));
  await click(confirmInstall);
  await click("文件管理");
  const old = p.frameLocator("iframe.web-view");
  await old.getByText("旧版就绪").waitFor();
  await old.getByRole("button", { name: "写入" }).click();
  await old.getByText("已写入").waitFor();

  // 电脑上从两个插件升级
  await click("插件中心");
  await tab(p, "已安装").click();
  await row(p, "文件管理")
    .getByRole("button", { name: "升级 · 文件管理" })
    .click();
  await p.getByText(/可以读写本机用户可访问的全部文件/).waitFor();
  await click(confirmInstall);
  await row(p, "文件").waitFor();
  await row(p, "文件服务").waitFor({ state: "detached" });
  assert.equal(await p.locator(".installed-rows > li").count(), 1);
  const natives = await p.evaluate(
    () => window.calls.filter(([c]) => c === "plugins_space").at(-1)[1].plugins,
  );
  assert.equal(natives.length, 1, "only the new plugin runs");
  assert.equal(
    await p.evaluate(
      () => window.calls.filter(([c]) => c === "plugin_uninstall").length,
    ),
    0,
    "the replaced plugin's data is handed over, not deleted",
  );
  await click("文件");
  const view = p.frameLocator("iframe.web-view");
  await view.getByText("就绪").waitFor();
  assert.equal(
    JSON.parse(await view.locator("#log").textContent()).local,
    true,
  );
  await view.getByRole("button", { name: "数据" }).click();
  await view.getByText("数据 旧数据").waitFor();
  await view.getByRole("button", { name: "本机" }).click();
  await view.getByText("本机 200").waitFor();
  await view.getByRole("button", { name: "运行" }).click();
  await view.getByText("完成 200").waitFor();
  await p.close();

  // ---- Android: the same plugin installs as a view ----
  const a = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 400, height: 800 },
    userAgent: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36",
  });
  a.setDefaultTimeout(6000);
  a.on("pageerror", (e) => {
    throw e;
  });
  await a.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== "http://tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await a.addInitScript((fp) => {
    window.__ANYPATH_ARCH__ = "aarch64";
    window.__ANYPATH_OS__ = "android";
    window.__ANYPATH_TEST_PUBLISHER__ = fp;
    window.calls = [];
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      metadata: { currentWindow: { label: "main" } },
      invoke: async (cmd, args) => {
        if (window !== top) throw Error("refused");
        window.calls.push([cmd, args]);
        return null;
      },
    };
  }, fingerprint);
  await nativeSpace(a);
  await market(a);
  await a.goto("http://tauri.localhost/");
  const nav = async (name) => {
    await a
      .getByRole("button", { name: "打开导航" })
      .click()
      .catch(() => {});
    await a.getByRole("button", { name, exact: true }).first().click();
  };
  await nav("插件中心");
  await tab(a, "发现").click();
  await a.getByRole("button", { name: "安装 · 文件" }).click();
  await a.getByRole("button", { name: confirmInstall }).waitFor();
  assert.equal(
    await a.getByText(/可以读写本机用户可访问的全部文件/).count(),
    0,
    "nothing runs on this phone",
  );
  await a.getByRole("button", { name: confirmInstall }).click();
  await nav("文件");
  const phone = a.frameLocator("iframe.web-view");
  await phone.getByText("就绪").waitFor();
  assert.equal(
    JSON.parse(await phone.locator("#log").textContent()).local,
    false,
  );
  await phone.getByRole("button", { name: "本机" }).click();
  await phone.getByText(/^拒绝/).waitFor();
  assert.deepEqual(
    await a.evaluate(() =>
      window.calls.flatMap(([c]) => (/^plugins?_/.test(c) ? [c] : [])),
    ),
    [],
    "no program is asked for",
  );
  await a.close();
  console.log("replace: ok");
} finally {
  await browser.close();
}
