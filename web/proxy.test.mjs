// Client proxy before sign-in and the native probe of macOS
// (openspec/changes/mac-proxy).
import { officialMarket } from "./test-space.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const info = {
  application: "anypath",
  accounts: 1,
  name: "家庭服务器",
  register: false,
  reset: false,
  mesh: false,
};
const b = await chromium.launch({ executablePath: process.env.CHROME });
// A native client of `os`; `proxy` is what its host answers to read_proxy,
// or undefined for a host without the client proxy.
async function client(os, userAgent, proxy) {
  const context = await b.newContext({
    userAgent,
    viewport: { width: 1120, height: 740 },
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    throw e;
  });
  page.setDefaultTimeout(4000);
  const seen = [];
  await page.route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (url.hostname === "tauri.localhost")
      return r.fulfill({
        path:
          "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
      });
    seen.push(url.href);
    // The page of a macOS client must not probe the space itself.
    if (os === "macos") return r.abort();
    return r.fulfill({
      json: info,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await officialMarket(page);
  await page.addInitScript(
    ([os, proxy, info]) => {
      window.__ANYPATH_OS__ = os;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          (window.calls ||= []).push([cmd, args]);
          if (cmd === "read_proxy") {
            if (!proxy) throw "Command read_proxy not found";
            return proxy;
          }
          if (cmd === "save_proxy") {
            if (args.settings.address === "bad") throw "代理地址无效";
            return null;
          }
          if (cmd === "probe_workspace") {
            if (os !== "macos") throw "unexpected native probe";
            if (args.server === "https://other.example.org")
              return JSON.stringify({ application: "other" });
            return JSON.stringify(info);
          }
          if (cmd === "open_workspace") return "scope";
          if (cmd === "workspace_events") return new Promise(() => {});
          if (cmd === "workspace_request")
            return { status: 401, body: "请登录" };
          return false;
        },
      };
    },
    [os, proxy ?? null, info],
  );
  await page.goto("http://tauri.localhost/");
  const calls = (name) =>
    page.evaluate(
      (name) => (window.calls || []).filter(([c]) => c === name),
      name,
    );
  return { page, seen, calls, close: () => context.close() };
}
const entry = (page) =>
  page.getByRole("button", { name: "网络代理", exact: true });
async function connect(page, origin) {
  await page.getByLabel("服务地址").fill(origin);
  await page.getByLabel("空间名称").fill("家庭");
  await page.getByRole("button", { name: "连接", exact: true }).click();
}
try {
  // macOS: the entry is on the server list, saving goes to the host.
  {
    const { page, seen, calls, close } = await client(
      "macos",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      { enabled: false, address: "" },
    );
    await entry(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/系统代理/).waitFor();
    await dialog.getByRole("switch", { name: "启用 HTTP 代理" }).click();
    await dialog.getByLabel("代理地址").fill("bad");
    await dialog.getByRole("button", { name: "保存并重启" }).click();
    await dialog.getByText("代理地址无效").waitFor();
    await dialog.getByLabel("代理地址").fill("127.0.0.1:7890");
    await dialog.getByRole("button", { name: "保存并重启" }).click();
    await page.waitForFunction(
      () => window.calls.filter(([c]) => c === "save_proxy").length === 2,
    );
    assert.deepEqual((await calls("save_proxy"))[1][1], {
      settings: { enabled: true, address: "127.0.0.1:7890" },
    });
    await dialog.getByRole("button", { name: "关闭" }).click();
    // Not an AnyPath service: rejected from the host's answer.
    await connect(page, "https://other.example.org/");
    await page.getByText("此地址不是 AnyPath 服务").waitFor();
    // The host probes the space; the page sends nothing to it.
    await connect(page, "https://a.example.org/");
    await page.getByRole("heading", { name: "登录" }).waitFor();
    await page.getByText("家庭服务器", { exact: true }).waitFor();
    // Once when connecting, and again when the space opens.
    assert.deepEqual(
      [...new Set((await calls("probe_workspace")).map(([, a]) => a.server))],
      ["https://other.example.org", "https://a.example.org"],
    );
    assert.deepEqual(
      seen.filter((u) => u.includes("example.org")),
      [],
    );
    // The login page offers it too. Its fields do not submit the login form.
    await page.getByLabel("邮箱").fill("user@example.org");
    await page.getByLabel("密码").fill("test");
    await entry(page).click();
    await page.getByRole("dialog").getByText("HTTP 代理").waitFor();
    await page.getByRole("dialog").getByRole("switch").click();
    await page.getByRole("dialog").getByLabel("代理地址").press("Enter");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "关闭" })
      .click();
    assert.equal(
      (await calls("workspace_request")).filter(([, a]) => a.path === "login")
        .length,
      0,
    );
    await close();
  }
  // Windows: the same entry; the page still probes through its own proxy.
  {
    const { page, seen, calls, close } = await client("windows", "Windows", {
      enabled: true,
      address: "http://127.0.0.1:7890",
    });
    await entry(page).click();
    const dialog = page.getByRole("dialog");
    assert.equal(
      await dialog.getByLabel("代理地址").inputValue(),
      "http://127.0.0.1:7890",
    );
    assert.equal(await dialog.getByText(/系统代理/).count(), 0);
    await dialog.getByRole("button", { name: "关闭" }).click();
    await connect(page, "https://a.example.org/");
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert.ok(seen.includes("https://a.example.org/workspace/info"));
    assert.equal((await calls("probe_workspace")).length, 0);
    await entry(page).waitFor();
    await close();
  }
  // Linux has no client proxy: no entry before or after connecting.
  {
    const { page, calls, close } = await client("linux", "X11; Linux x86_64");
    await page.getByLabel("服务地址").waitFor();
    await page.waitForFunction(() =>
      (window.calls || []).some(([c]) => c === "read_proxy"),
    );
    assert.equal(await entry(page).count(), 0);
    await connect(page, "https://a.example.org/");
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert.equal(await entry(page).count(), 0);
    assert.equal((await calls("probe_workspace")).length, 0);
    await close();
  }
  console.log("proxy: ok");
} finally {
  await b.close();
}
