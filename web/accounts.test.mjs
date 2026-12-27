// Official account mode: browser same-origin pages and the native official
// build, which opens the account space at start (docs/decisions/0008).
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const official = "https://space.test";
const nativeDist = mkdtempSync(join(tmpdir(), "anypath-accounts-"));
execFileSync(
  "pnpm",
  [
    "exec",
    "vite",
    "build",
    "--outDir",
    nativeDist,
    "--emptyOutDir",
    "--logLevel",
    "error",
  ],
  {
    cwd: "web",
    env: { ...process.env, VITE_ACCOUNTS_URL: official },
    stdio: "inherit",
  },
);

// One in-memory account server shared by both transports.
function server() {
  const s = {
    user: "",
    codes: [],
    key: false,
    deleted: false,
    devices: [],
    revoked: [],
    renamed: [],
    states: 0,
  };
  s.handle = (method, path, body) => {
    const json = body ? JSON.parse(body) : {};
    const ok = (status, data = "") => ({
      status,
      body: typeof data === "string" ? data : JSON.stringify(data),
    });
    if (path === "account/code") {
      s.codes.push(json.purpose);
      return ok(204);
    }
    if (path === "account/register") {
      if (!json.agree) return ok(400, "请先阅读并同意用户协议和隐私政策");
      if (json.code !== "123456") return ok(400, "验证码错误或已过期");
      s.user = json.email;
      return ok(201, { email: json.email });
    }
    if (path === "login") {
      if (json.password !== "long enough") return ok(401, "邮箱或密码错误");
      s.user = json.email;
      return ok(200, { email: json.email });
    }
    if (path === "account/reset") return ok(204);
    if (!s.user) return ok(401, "请登录");
    if (path === "logout") {
      s.user = "";
      return ok(200);
    }
    if (path === "account") return ok(200, { email: s.user });
    if (path === "account/delete") {
      s.user = "";
      s.deleted = true;
      return ok(204);
    }
    if (path === "devices") {
      if (s.down) return { abort: true };
      return ok(200, s.devices);
    }
    const revoke = path.match(/^devices\/([a-f0-9]{32})\/revoke$/);
    if (revoke && method === "POST") {
      s.revoked.push(revoke[1]);
      s.devices = s.devices.filter((d) => d.id !== revoke[1]);
      return ok(204);
    }
    const rename = path.match(/^devices\/([a-f0-9]{32})\/name$/);
    if (rename && method === "POST") {
      const d = s.devices.find((d) => d.id === rename[1]);
      if (!d) return ok(404, "not found");
      if (!json.name || json.name.trim() !== json.name)
        return ok(400, "设备名称需为 1–48 个字符");
      s.renamed.push([d.id, json.name]);
      d.name = json.name;
      return ok(204);
    }
    // Devices report the services of their native plugins.
    const info = path.match(/^devices\/([a-f0-9]{32})\/svc\/info$/);
    if (info && s.devices.some((d) => d.id === info[1] && d.online))
      return ok(200, {
        id: info[1],
        services: info[1] === "a".repeat(32) ? ["files"] : [],
      });
    // Browser authorization of headless devices.
    if (path === "device/lookup" || path === "device/decide") {
      const code = String(json.code || "")
        .toUpperCase()
        .replace(/[^A-Z]/g, "");
      const g = s.grants?.[code];
      if (!g) return ok(404, "确认码无效或已过期");
      if (g.decided) return ok(409, "该请求已处理");
      if (path === "device/decide") {
        g.decided = json.allow ? "allow" : "deny";
        s.decisions.push([code, json.allow]);
        return ok(204);
      }
      return ok(200, {
        code: g.code,
        name: g.name,
        platform: "linux",
        ip: g.ip,
        created: 1_800_000_000,
        expires: 1_800_000_600,
      });
    }
    if (path === "session") return ok(204);
    // Records, device state and write tokens were removed.
    if (["state", "records", "account/write-key"].includes(path)) s.states++;
    return ok(404, "not found");
  };
  return s;
}

const mark = (page, slot) =>
  page.evaluate((k) => {
    const s = JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k, JSON.stringify({ ...s, sidebarOrder: ["marker"] }));
  }, slot);
const marked = async (page, slot) =>
  /marker/.test(
    (await page.evaluate((k) => localStorage.getItem(k), slot)) || "",
  );

const b = await chromium.launch({ executablePath: process.env.CHROME });
try {
  // ---- Browsers on a space server ----
  // The official space and a self-hosted space with the same configuration
  // pass the same checks; only name, address and links differ
  // (docs/decisions/0012-space-boundary.md).
  const declared = (name, terms) => ({
    application: "anypath",
    accounts: 1,
    name,
    register: true,
    reset: true,
    mesh: true,
    terms_url: terms + "/terms",
    privacy_url: terms + "/privacy",
  });
  for (const [origin, info] of [
    [official, declared("AnyPath 官方空间", "https://anypath.org")],
    ["https://self.test", declared("示例团队空间", "https://self.test")],
  ]) {
    const api = server();
    const page = await b.newPage({
      locale: "zh-CN",
      viewport: { width: 1120, height: 760 },
    });
    page.on("pageerror", (e) => {
      throw e;
    });
    page.setDefaultTimeout(5000);
    await page.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname === "/workspace/info") return r.fulfill({ json: info });
      if (url.pathname.startsWith("/api/")) {
        const path = url.pathname.slice(5) + url.search;
        const res = api.handle(
          r.request().method(),
          path,
          r.request().postData(),
        );
        if (res.abort) return r.abort();
        return r.fulfill({
          status: res.status,
          body: res.status === 204 ? undefined : res.body,
        });
      }
      return r.fulfill({
        path:
          "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
      });
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    await page.goto(origin + "/");
    await page.getByRole("heading", { name: "登录" }).waitFor();
    await page.getByText(info.name, { exact: true }).waitFor();
    assert.equal(
      await button("本地空间").count(),
      0,
      "no signed-out local space",
    );
    assert.equal(
      await button("使用自建服务器").count(),
      0,
      "browser stays on this server",
    );
    assert.equal(await page.getByLabel("用户名").count(), 0);

    await button("注册账号").click();
    await page.getByRole("heading", { name: "注册账号" }).waitFor();
    await page.getByLabel("邮箱").fill("Alice@Example.org");
    await button("获取验证码").click();
    await page.getByRole("button", { name: /秒后重发/ }).waitFor();
    assert.deepEqual(api.codes, ["register"]);
    await page.getByLabel("验证码").fill("123456");
    await page.getByLabel("密码").fill("long enough");
    assert.equal(await page.locator(`a[href="${info.terms_url}"]`).count(), 1);
    assert.equal(
      await page.locator(`a[href="${info.privacy_url}"]`).count(),
      1,
    );
    await button("注册").click();
    assert.equal(api.user, "", "agreement is required before submitting");
    await page.getByRole("checkbox").check();
    await button("注册").click();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem("anypath.account." + location.origin),
      ),
      "alice@example.org",
    );
    assert.notEqual(
      await page.evaluate(() => localStorage.getItem("anypath.v1.remote")),
      null,
    );

    // The browser reports no device in the bar.
    assert.doesNotMatch(await page.locator("header.bar").innerText(), /设备/);
    assert.equal(api.states, 0, "removed interfaces are not called");

    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await page.getByText("alice@example.org").waitFor();
    assert.equal(await page.getByText(/写入密钥/).count(), 0);

    // Devices of the account: listed with the services they publish, removed.
    const nas = "a".repeat(32);
    api.devices = [
      {
        id: "c".repeat(32),
        name: "Mac",
        platform: "macos",
        online: true,
        created: 1,
        seen: 1,
      },
      {
        id: nas,
        name: "NAS",
        platform: "server",
        online: true,
        created: 1,
        seen: 1,
      },
    ];
    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await page.locator("nav").getByRole("button", { name: "首页" }).click();
    await page.getByText("NAS").waitFor();
    await page.getByText("2 台，2 台在线").waitFor();
    assert.equal(
      await page.getByText("工作空间设备").count(),
      0,
      "account spaces list account devices only",
    );
    const row = (name) => page.locator(".device-list li", { hasText: name });
    assert.equal(await page.getByText(/下载设备/).count(), 0);
    // Desktop and phone tiles carry the system logo; servers keep a glyph.
    await row("Mac").locator('.device-icon [data-logo="apple"]').waitFor();
    assert.equal(
      await row("NAS").locator(".device-icon [data-logo]").count(),
      0,
    );
    // A refresh that fails says so; the next one that works clears it.
    api.down = true;
    await page.evaluate(() => dispatchEvent(new Event("anypath-devices")));
    const alert = page.locator(".account-devices [role=alert]");
    await alert.filter({ hasText: /\S/ }).waitFor();
    api.down = false;
    await page.evaluate(() => dispatchEvent(new Event("anypath-devices")));
    await page.waitForFunction(
      () =>
        !document.querySelector(".account-devices [role=alert]").textContent,
    );
    // Renaming happens in the card; Escape leaves the name unchanged.
    const field = page.getByLabel("设备名称");
    await page.getByLabel("更多 NAS").click();
    // Only native clients can check how they reach a device.
    assert.equal(
      await page.getByRole("button", { name: "检测连接 NAS" }).count(),
      0,
    );
    await page.getByRole("button", { name: "重命名 NAS" }).click();
    await field.fill("临时");
    await field.press("Escape");
    await field.waitFor({ state: "detached" });
    await row("NAS").locator("b", { hasText: /^NAS$/ }).waitFor();
    await page.getByLabel("更多 NAS").click();
    await page.getByRole("button", { name: "重命名 NAS" }).click();
    await page.getByRole("button", { name: "取消" }).click();
    await field.waitFor({ state: "detached" });
    assert.deepEqual(api.renamed, [], "cancelling sends nothing");
    await page.getByLabel("更多 NAS").click();
    await page.getByRole("button", { name: "重命名 NAS" }).click();
    await field.fill("   ");
    assert(
      await page.getByRole("button", { name: "保存" }).isDisabled(),
      "an empty name cannot be saved",
    );
    await field.fill("  家里的 NAS  ");
    await field.press("Enter");
    await row("家里的 NAS")
      .locator("b", { hasText: /^家里的 NAS$/ })
      .waitFor();
    assert.deepEqual(api.renamed, [[nas, "家里的 NAS"]]);
    page.once("dialog", (d) => d.accept());
    await page.getByLabel("更多 Mac").click();
    await page.getByRole("button", { name: "移除 Mac" }).click();
    await row("Mac").waitFor({ state: "detached" });
    await row("家里的 NAS")
      .locator(".device-services", { hasText: "files" })
      .waitFor();
    assert.equal(await button("浏览").count(), 0, "no built-in file browser");
    page.once("dialog", (d) => d.accept());
    await page.getByLabel("更多 家里的 NAS").click();
    await page.getByRole("button", { name: "移除 家里的 NAS" }).click();
    await page.getByText("还没有设备加入此账号。").waitFor();
    assert.deepEqual(api.revoked, ["c".repeat(32), nas]);
    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await button("分享邀请").waitFor();

    // Logging out removes this account's data from the device.
    await mark(page, "anypath.v1.remote");
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert(!(await marked(page, "anypath.v1.remote")));
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem("anypath.account." + location.origin),
      ),
      null,
    );

    // A different account never sees the previous account's plugins.
    await page.evaluate(() => {
      localStorage.setItem(
        "anypath.account." + location.origin,
        "alice@example.org",
      );
      localStorage.setItem(
        "anypath.v1.remote",
        '{"schema":2,"plugins":[],"sidebarOrder":["left-over"]}',
      );
    });
    await page.getByLabel("邮箱").fill("bob@example.org");
    await page.getByLabel("密码").fill("long enough");
    await button("登录").click();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem("anypath.account." + location.origin),
      ),
      "bob@example.org",
    );
    assert.doesNotMatch(
      (await page.evaluate(() => localStorage.getItem("anypath.v1.remote"))) ||
        "",
      /left-over/,
    );

    // Deleting the account needs an e-mailed code and signs out.
    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await button("注销账号").click();
    await button("获取验证码").click();
    await page.getByRole("button", { name: /秒后重发/ }).waitFor();
    assert.equal(api.codes.at(-1), "delete");
    await page.getByLabel("注销验证码").fill("123456");
    await mark(page, "anypath.v1.remote");
    await button("确认注销").click();
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert(api.deleted);
    assert(!(await marked(page, "anypath.v1.remote")));
    await page.close();
  }

  // ---- Authorizing a headless device in the browser ----
  {
    const api = server();
    api.decisions = [];
    api.grants = {
      BCDFGHJK: { code: "BCDF-GHJK", name: "vps", ip: "203.0.113.9" },
      LMNPQRST: { code: "LMNP-QRST", name: "build-box", ip: "198.51.100.7" },
    };
    const info = {
      application: "anypath",
      accounts: 1,
      name: "AnyPath 官方空间",
      register: true,
      reset: true,
      mesh: true,
    };
    const page = await b.newPage({
      locale: "zh-CN",
      viewport: { width: 1120, height: 760 },
    });
    page.on("pageerror", (e) => {
      throw e;
    });
    page.setDefaultTimeout(5000);
    await page.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== official) return r.abort();
      if (url.pathname === "/workspace/info") return r.fulfill({ json: info });
      if (url.pathname.startsWith("/api/")) {
        const res = api.handle(
          r.request().method(),
          url.pathname.slice(5),
          r.request().postData(),
        );
        return r.fulfill({
          status: res.status,
          body: res.status === 204 ? undefined : res.body,
        });
      }
      // The space serves the app for /device links.
      return r.fulfill({
        path:
          "web/dist" +
          (url.pathname === "/" || url.pathname === "/device"
            ? "/index.html"
            : url.pathname),
      });
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const card = page.locator(".device-grant");
    // Signed out: sign in first, then the request shows.
    await page.goto(official + "/device?code=bcdf-ghjk");
    await page.getByRole("heading", { name: "登录" }).waitFor();
    await page.getByLabel("邮箱").fill("alice@example.org");
    await page.getByLabel("密码").fill("long enough");
    await button("登录").click();
    await page.getByRole("heading", { name: "授权设备登录" }).waitFor();
    await card.getByText("vps").waitFor();
    const text = await card.innerText();
    for (const want of [
      "vps",
      "Linux",
      "203.0.113.9",
      "BCDF-GHJK",
      "只确认你自己刚在终端里发起的请求",
    ])
      assert.match(text, new RegExp(want.replace(/[.]/g, "\\.")), want);
    assert.equal(await page.getByRole("heading", { name: "首页" }).count(), 0);
    await button("允许").click();
    await card.getByText("已允许").waitFor();
    assert.deepEqual(api.decisions, [["BCDFGHJK", true]]);
    assert.equal(await button("允许").count(), 0);
    await button("返回 AnyPath").click();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/");

    // A used or wrong code says so and lets the user type another one.
    await page.goto(official + "/device?code=BCDF-GHJK");
    await card.getByText("该请求已处理").waitFor();
    await page.goto(official + "/device");
    const field = page.getByLabel("确认码");
    await field.fill("ZZZZ-ZZZZ");
    await button("查看").click();
    await card.getByText("确认码无效或已过期").waitFor();
    await field.fill("lmnp qrst");
    await button("查看").click();
    await card.getByText("build-box").waitFor();
    await card.getByText("198.51.100.7").waitFor();
    await button("拒绝").click();
    await card.getByText("已拒绝").waitFor();
    assert.deepEqual(api.decisions.at(-1), ["LMNPQRST", false]);
    // Narrow screens keep the card readable.
    await page.setViewportSize({ width: 360, height: 720 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "no horizontal overflow",
    );
    await page.close();
  }

  // ---- Native official build ----
  {
    const page = await b.newPage({
      locale: "zh-CN",
      userAgent: "Windows",
      viewport: { width: 1120, height: 760 },
    });
    page.on("pageerror", (e) => {
      throw e;
    });
    page.setDefaultTimeout(5000);
    // Milliseconds the local proxy takes to answer, by device ID or "*".
    const slowProxy = new Map();
    // Connection checks of the local proxy, by device ID, and how many
    // were asked.
    let netCalls = 0;
    const checks = new Map([
      [
        "e".repeat(32),
        {
          mesh: "online",
          peer: true,
          online: true,
          route: "relay",
          relay: "sg",
          latency: 80,
          lan: true,
          peerTun: true,
        },
      ],
    ]);
    await page.route("**/*", async (r) => {
      const url = new URL(r.request().url());
      if (url.hostname === "tauri.localhost")
        return r.fulfill({
          path:
            nativeDist + (url.pathname === "/" ? "/index.html" : url.pathname),
        });
      // The local proxy: another PC is reached directly, the NAS only
      // through a relay.
      if (url.origin === "http://127.0.0.1:9") {
        const cors = {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "*",
          "Access-Control-Expose-Headers": "X-AnyPath-Route",
        };
        if (r.request().method() === "OPTIONS")
          return r.fulfill({ status: 204, headers: cors });
        const id = url.pathname.split("/")[2];
        const wait = slowProxy.get(id) ?? slowProxy.get("*");
        if (wait) await new Promise((done) => setTimeout(done, wait));
        if (url.pathname.startsWith("/net/")) {
          netCalls++;
          return r.fulfill({ json: checks.get(id), headers: cors });
        }
        // The NAS runs Windows without the firewall rule.
        if (id === "e".repeat(32) && url.pathname.endsWith("/info"))
          return r.fulfill({
            json: { id, services: [], firewall: "missing" },
            headers: { ...cors, "X-AnyPath-Route": "relay" },
          });
        return r.fulfill({
          json: { id, services: [] },
          headers: {
            ...cors,
            "X-AnyPath-Route": id === "e".repeat(32) ? "relay" : "direct",
          },
        });
      }
      if (url.href === "https://plugins.anypath.org/registry-v1.json") {
        market.push(r.request().headers().cookie ?? "");
        return r.fulfill({
          json: JSON.parse(readFileSync("web/src/platform/catalog.json")),
          headers: { "Access-Control-Allow-Origin": "*" },
        });
      }
      return r.fulfill({
        json: declared("AnyPath 官方空间", "https://anypath.org"),
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    });
    const api = server();
    const market = [];
    await page.exposeFunction("accountApi", (method, path, body) =>
      api.handle(method, path, body),
    );
    await page.addInitScript(() => {
      window.opens = [];
      window.nodes = [];
      window.natives = [];
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          if (cmd === "open_workspace") {
            window.opens.push(args);
            return "scope-" + window.opens.length;
          }
          if (cmd === "workspace_request") {
            if (sessionStorage.getItem("offline"))
              throw "error sending request";
            const method = ["session", "account", "devices"].includes(args.path)
              ? "GET"
              : "POST";
            return window.accountApi(method, args.path, args.body);
          }
          if (cmd === "workspace_events") return new Promise(() => {});
          if (cmd === "activate_shortcuts") window.shortcuts = args.enabled;
          // The host registers the device; the page never sees its credential.
          if (cmd === "node_join" || cmd === "node_status") {
            if (cmd === "node_join")
              window.nodes.push(["join", args.id, args.publish]);
            return window.nodeGone
              ? null
              : {
                  status: {
                    id: "b".repeat(32),
                    proxy: "http://127.0.0.1:9",
                    token: "t",
                    mesh: window.meshState ?? "online",
                  },
                };
          }
          if (cmd === "plugins_space") {
            window.natives.push(args);
            return [];
          }
          if (cmd === "node_stop") {
            window.nodes.push(["stop", args.forget]);
            sessionStorage.setItem("node-stop", JSON.stringify(args.forget));
            window.nodeGone = true;
            return null;
          }
          if (["node_cloud", "pair_workspace"].includes(cmd))
            window.removed = cmd;
          return null;
        },
      };
    });
    // An upgrading client has local plugins before its first start. Adding
    // them after the page opened races with the empty list it then saves.
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("anypath.v1.local", '{"off":[],"plugins":[]}');
    });
    await page.goto("http://tauri.localhost/");
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.opens.at(-1)), {
      server: official,
    });
    assert.equal(
      await page.getByRole("button", { name: "本地空间", exact: true }).count(),
      0,
    );
    await page.getByLabel("邮箱").fill("carol@example.org");
    await page.getByLabel("密码").fill("long enough");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    const slot = "anypath.v1.space." + official;
    const migrated = await page.evaluate((k) => localStorage.getItem(k), slot);
    // Of the old built-in modules only key remapping is still offered.
    assert.match(
      migrated || "",
      /"schema":2/,
      "local plugins move into the account space",
    );
    assert.equal(JSON.parse(migrated).plugins.length, 1);
    assert.equal(
      await page.evaluate(() => localStorage.getItem("anypath.v1.local")),
      null,
    );
    // Official builds never start in a local space, so the saved key
    // mappings are restored in the account space.
    assert.equal(
      await page.evaluate(() => window.shortcuts),
      true,
      "key mappings are active after a restart",
    );
    // Offline at start, the signed-in account space still opens with its
    // plugins and key mappings, and says it is offline.
    await page.evaluate(() => sessionStorage.setItem("offline", "1"));
    await page.reload();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    await page.locator("header.bar").getByText("离线").waitFor();
    await page.waitForFunction(() => window.shortcuts === true);
    await page.evaluate(() => sessionStorage.removeItem("offline"));
    await page.reload();
    await page.getByRole("heading", { name: "首页" }).waitFor();

    // The official space checks the official market unless the user turned
    // it off; the choice survives a restart.
    assert(market.length >= 1, "official market checked by default");
    assert(
      market.every((c) => c === ""),
      "no cookies",
    );
    await page.locator("nav").getByRole("button", { name: "插件中心" }).click();
    await page.getByRole("status").filter({ hasText: "检查完成" }).waitFor();
    // Checking and the plugin source live in the plugin settings.
    const settings = page.getByLabel("插件设置");
    await settings.click();
    await page.getByText(/打开插件中心时和每 6 小时自动检查/).waitFor();
    await page.getByRole("button", { name: "恢复内置市场" }).click();
    await settings.click();
    await page.getByText(/在线检查已关闭/).waitFor();
    const checked = market.length;
    await page.reload();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    await page.locator("nav").getByRole("button", { name: "插件中心" }).click();
    await settings.click();
    await page.getByText(/在线检查已关闭/).waitFor();
    assert.equal(market.length, checked, "stays off after a restart");
    await page.getByRole("button", { name: "启用在线检查" }).click();
    await page.getByRole("status").filter({ hasText: "检查完成" }).waitFor();
    await page.getByText(/打开插件中心时和每 6 小时自动检查/).waitFor();
    assert.equal(market.length, checked + 1);
    // Checking sits next to the tabs, not in the settings menu.
    await settings.click();
    assert.equal(
      await page.getByRole("button", { name: "检查插件更新" }).count(),
      0,
      "the settings menu no longer holds the check",
    );
    await page.getByRole("button", { name: "检查更新", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "已是最新" }).waitFor();
    assert.equal(market.length, checked + 2);
    // Coming back within a minute asks nothing; later it checks by itself.
    const visit = async () => {
      await page.locator("nav").getByRole("button", { name: "首页" }).click();
      await page.getByRole("heading", { name: "首页" }).waitFor();
      await page
        .locator("nav")
        .getByRole("button", { name: "插件中心" })
        .click();
      await page
        .getByRole("button", { name: "检查更新", exact: true })
        .waitFor();
      await page.waitForTimeout(300);
    };
    await visit();
    assert.equal(market.length, checked + 2, "no second check within a minute");
    await page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 61_000;
    });
    await visit();
    await page.getByRole("status").filter({ hasText: "已是最新" }).waitFor();
    assert.equal(
      market.length,
      checked + 3,
      "checks when the plugin center opens",
    );
    // Turned off, opening the plugin center reaches no market.
    await settings.click();
    await page.getByRole("button", { name: "恢复内置市场" }).click();
    await page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 61_000;
    });
    await page.locator("nav").getByRole("button", { name: "首页" }).click();
    await page.getByRole("heading", { name: "首页" }).waitFor();
    await page.locator("nav").getByRole("button", { name: "插件中心" }).click();
    await settings.waitFor();
    await page.waitForTimeout(300);
    assert.equal(
      await page.getByRole("button", { name: "检查更新", exact: true }).count(),
      0,
    );
    assert.equal(market.length, checked + 3, "off means no requests");
    await settings.click();
    await page.getByRole("button", { name: "启用在线检查" }).click();
    await page.getByRole("status").filter({ hasText: "已是最新" }).waitFor();
    await page.locator("nav").getByRole("button", { name: "首页" }).click();

    // The title bar holds only the title and status. Appearance and the
    // space switch live in settings. Quick navigation is gone.
    for (const name of ["切换空间", "切换外观"])
      assert.equal(
        await page.locator("header.bar").getByRole("button", { name }).count(),
        0,
        name + " is not in the title bar",
      );
    await page.keyboard.press("Control+k");
    assert.equal(await page.getByPlaceholder(/搜索页面/).count(), 0);
    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await page.getByRole("button", { name: "深色" }).click();
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.theme),
      "dark",
    );
    assert.equal(
      await page
        .getByRole("button", { name: "深色" })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.getByText("space.test").waitFor();
    assert.equal(
      await page.getByRole("button", { name: "切换空间" }).count(),
      1,
    );
    await page
      .getByRole("group", { name: "外观" })
      .getByRole("button", { name: "跟随系统" })
      .click();

    // Signed in, the client joins the account as a device. It neither pairs
    // nor offers downloads. The bar only speaks up when something is off.
    await page.waitForFunction(() => window.nodes.some(([k]) => k === "join"));
    const bar = page.locator("header.bar");
    await page.waitForTimeout(500);
    assert.doesNotMatch(await bar.innerText(), /设备网络|转发/);
    await page.evaluate(() => (window.meshState = "offline"));
    await bar.getByText("经服务器转发").waitFor({ timeout: 8000 });
    // Briefly joining, as at every start, says nothing; stuck, it does.
    await page.evaluate(() => (window.meshState = "joining"));
    await bar
      .getByText("经服务器转发")
      .waitFor({ state: "detached", timeout: 8000 });
    assert.doesNotMatch(await bar.innerText(), /连接中/);
    await bar.getByText("设备网络 连接中").waitFor({ timeout: 16000 });
    await page.evaluate(() => (window.meshState = "online"));
    await bar
      .getByText("设备网络 连接中")
      .waitFor({ state: "detached", timeout: 8000 });
    assert.doesNotMatch(await bar.innerText(), /设备网络|转发/);
    assert.equal(await page.evaluate(() => window.removed), undefined);
    api.devices = [
      {
        id: "b".repeat(32),
        name: "PC",
        platform: "windows",
        online: true,
        created: 1,
        seen: 1,
      },
      {
        id: "d".repeat(32),
        name: "旧手机",
        platform: "android",
        online: false,
        created: "2024-01-01T00:00:00Z",
        seen: "2024-03-05T08:09:00Z",
      },
      {
        id: "8".repeat(32),
        name: "Rd-Test",
        platform: "linux",
        online: false,
        created: "2023-01-01T00:00:00Z",
        seen: "2023-06-01T08:00:00Z",
      },
      {
        id: "e".repeat(32),
        name: "NAS",
        platform: "server",
        online: true,
        created: 1,
        seen: 1,
      },
      {
        id: "f".repeat(32),
        name: "Mini",
        platform: "windows",
        online: false,
        created: "2024-01-01T00:00:00Z",
        seen: "2024-06-01T10:00:00Z",
      },
      {
        id: "9".repeat(32),
        name: "Studio",
        platform: "macos",
        online: true,
        created: 1,
        seen: 1,
      },
    ];
    // Studio answers late: it says so while the others already show how
    // they are reached.
    slowProxy.set("9".repeat(32), 1500);
    await page.locator("nav").getByRole("button", { name: "首页" }).click();
    // The title bar alone reports the device network; the home page does not
    // repeat it.
    await page.getByRole("heading", { name: "我的设备" }).waitFor();
    assert.equal(await page.locator(".home-section .device-badge").count(), 0);
    assert.equal(await page.getByText("设备网络已连接").count(), 0);
    assert.equal(
      await page.getByRole("button", { name: /添加功能/ }).count(),
      0,
    );
    await page.getByRole("button", { name: "管理插件" }).waitFor();
    await page.getByText("6 台，3 台在线").waitFor();
    // Online devices as cards, this one first; each says how it is reached.
    const card = (name) =>
      page.locator(".device-list.home-grid li", {
        has: page.getByText(name, { exact: true }),
      });
    await card("NAS").getByText("组网中继").waitFor();
    await card("Studio")
      .locator(".device-on.pending")
      .waitFor({ timeout: 1000 });
    assert.equal(
      await card("Studio").locator(".device-on").innerText(),
      "连接中",
    );
    await card("Studio").getByText("直连").waitFor();
    // Back on the home page, the last known routes show at once while the
    // devices are probed again.
    slowProxy.set("*", 1500);
    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await page.getByRole("button", { name: "退出登录" }).waitFor();
    await page.locator("nav").getByRole("button", { name: "首页" }).click();
    await card("NAS").getByText("组网中继").waitFor({ timeout: 1000 });
    await card("Studio").getByText("直连").waitFor({ timeout: 1000 });
    assert.equal(await page.locator(".device-on.pending").count(), 0);
    slowProxy.clear();
    assert.deepEqual(
      await page.locator(".device-list.home-grid li b").allInnerTexts(),
      ["PC", "NAS", "Studio"],
    );
    await card("PC").getByText("本机").waitFor();
    // A relay works but is slower: amber, with the reason; direct stays green.
    assert.equal(
      await card("NAS").locator(".device-on").getAttribute("title"),
      "未能直连，组网中继，速度可能较慢",
    );
    assert.equal(await card("NAS").locator(".device-on.slow").count(), 1);
    assert.equal(await card("Studio").locator(".device-on.slow").count(), 0);
    // Checking the connection says why the NAS is relayed and what to do.
    await page.getByLabel("更多 NAS").click();
    await page.getByRole("button", { name: "检测连接 NAS" }).click();
    // The result opens in a dialog over the page, not inside the card.
    const check = page.getByRole("dialog", { name: "与「NAS」的连接" });
    await check.getByText("未能直连，经组网中继").waitFor();
    assert.equal(await card("NAS").locator(".device-check").count(), 0);
    for (const fact of ["sg", "80 毫秒"])
      await check.getByText(fact, { exact: true }).waitFor();
    for (const hint of [
      /似乎在同一局域网/,
      /「NAS」的 Windows 防火墙没有放行 AnyPath/,
      /AP 隔离/,
      /「NAS」开着代理软件的虚拟网卡（TUN）.*绕过局域网.*不走代理/,
    ])
      await check.getByText(hint).waitFor();
    if (process.env.SHOTS) {
      await page.screenshot({ path: process.env.SHOTS + "/check.png" });
      await page.setViewportSize({ width: 390, height: 900 });
      await page.screenshot({ path: process.env.SHOTS + "/check-phone.png" });
      await page.setViewportSize({ width: 1120, height: 760 });
    }
    await check.getByRole("button", { name: "完成" }).click();
    await check.waitFor({ state: "detached" });
    // A check that finds the direct path updates the card; checking again
    // asks the proxy again.
    checks.set("e".repeat(32), {
      mesh: "online",
      peer: true,
      online: true,
      route: "direct",
      endpoint: "192.168.1.40:41641",
      latency: 3,
      lan: true,
    });
    await page.getByLabel("更多 NAS").click();
    await page.getByRole("button", { name: "检测连接 NAS" }).click();
    await check.getByText("已直连", { exact: true }).waitFor();
    await check.getByText("192.168.1.40:41641", { exact: true }).waitFor();
    await check.getByText("3 毫秒", { exact: true }).waitFor();
    if (process.env.SHOTS)
      await page.screenshot({ path: process.env.SHOTS + "/check-direct.png" });
    assert.equal(await card("NAS").locator(".device-on").innerText(), "直连");
    assert.equal(await check.getByText(/防火墙/).count(), 0);
    const asked = netCalls;
    await check.getByRole("button", { name: "重新检测" }).click();
    await check.getByText("已直连", { exact: true }).waitFor();
    assert.equal(netCalls, asked + 1);
    // Escape closes it like any dialog.
    await page.keyboard.press("Escape");
    await check.waitFor({ state: "detached" });
    // A device outside the network.
    checks.set("9".repeat(32), {
      mesh: "online",
      peer: false,
      online: false,
      route: "server",
      lan: false,
    });
    await page.getByLabel("更多 Studio").click();
    await page.getByRole("button", { name: "检测连接 Studio" }).click();
    const studio = page.getByRole("dialog", { name: "与「Studio」的连接" });
    await studio
      .getByText("「Studio」没有加入设备网络，经服务器转发")
      .waitFor();
    assert.equal(
      await card("Studio").locator(".device-on").innerText(),
      "经服务器转发",
    );
    await studio.getByRole("button", { name: "关闭", exact: true }).click();
    await studio.waitFor({ state: "detached" });
    // Offline devices in compact rows, most recently seen first.
    await page.getByRole("heading", { name: "离线 3 台" }).waitFor();
    assert.deepEqual(await page.locator(".device-rows li b").allInnerTexts(), [
      "Mini",
      "旧手机",
      "Rd-Test",
    ]);
    const old = page.locator(".device-rows li", { hasText: "旧手机" });
    await old.getByText("2024-03-05", { exact: true }).waitFor();
    assert.equal(
      await old.locator(".device-off").getAttribute("title"),
      "最后在线 2024-03-05",
    );
    assert.equal(await page.getByText("有同名设备").count(), 0);
    // SHOTS=<目录> 时截取首页，供人工查看。
    if (process.env.SHOTS) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: process.env.SHOTS + "/home.png" });
      await page.setViewportSize({ width: 1600, height: 760 });
      await page.screenshot({ path: process.env.SHOTS + "/home-wide.png" });
      await page.setViewportSize({ width: 390, height: 900 });
      await page.screenshot({
        path: process.env.SHOTS + "/home-phone.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 1120, height: 760 });
    }
    for (const [name, logo] of [
      ["PC", "windows"],
      ["旧手机", "android"],
      ["Rd-Test", "linux"],
    ])
      await page
        .locator(".device-list li", { hasText: name })
        .locator(`.device-icon [data-logo="${logo}"]`)
        .waitFor();
    // A server running the device program shows its system.
    assert.match(
      await page.locator(".device-list li", { hasText: "Rd-Test" }).innerText(),
      /Linux/,
    );
    // This client can be renamed but leaves the account by signing out.
    await page.getByLabel("更多 PC").click();
    await page.getByRole("button", { name: "重命名 PC" }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "检测连接 PC" }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "移除 PC" }).count(),
      0,
      "this client leaves by signing out",
    );
    await page.getByRole("button", { name: "重命名 PC" }).click();
    await page.getByLabel("设备名称").fill("Mini");
    await page.getByRole("button", { name: "保存" }).click();
    await card("Mini").waitFor();
    assert.deepEqual(api.renamed, [["b".repeat(32), "Mini"]]);
    // The offline Mini now shares this computer's name.
    await page
      .locator(".device-rows li", { hasText: "Mini" })
      .getByText("与本机同名")
      .waitFor();
    assert.equal(await card("Mini").getByText(/同名/).count(), 0);
    await page.getByLabel("更多 旧手机").waitFor();
    assert.equal(
      await page.getByLabel("共享名称").count(),
      0,
      "shared folders moved to the file service plugin",
    );
    // The space declares a device network, so plugin services are published,
    // and the open space's native plugins run in the device program.
    assert.deepEqual(
      await page
        .evaluate(() =>
          window.nodes.filter((n) => n[0] === "join").map((n) => n[2]),
        )
        .then((l) => [...new Set(l)]),
      [true],
    );
    assert.equal(
      await page.evaluate(() => window.natives.at(-1)?.server),
      official,
    );

    // Self-hosted servers stay reachable from the login page. Signing out
    // removes this device from the account and forgets its credential.
    await mark(page, slot);
    await page.locator("nav").getByRole("button", { name: "设置" }).click();
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert.deepEqual(api.revoked, ["b".repeat(32)]);
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem("node-stop")),
      "true",
      "the device credential is forgotten",
    );
    assert.equal(
      await page.evaluate(() => window.natives.at(-1)?.server),
      null,
      "signing out stops the space's native plugins",
    );
    assert(!(await marked(page, slot)));
    await page.getByRole("button", { name: "切换空间" }).click();
    await page.getByRole("heading", { name: "工作空间" }).waitFor();
    assert.equal(
      await page.locator("nav").count(),
      0,
      "no local space behind the manager",
    );
    const before = await page.evaluate(() => window.opens.length);
    await page.getByRole("button", { name: "打开 AnyPath 官方账号" }).click();
    await page.getByRole("heading", { name: "登录" }).waitFor();
    assert.equal(await page.evaluate(() => window.opens.length), before + 1);
    await page.close();
  }
  console.log("accounts ok");
} finally {
  await b.close();
  rmSync(nativeDist, { recursive: true, force: true });
}
