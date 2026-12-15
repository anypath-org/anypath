// Official account mode: browser same-origin pages and the native official
// build, which opens the account space at start (docs/decisions/0008).
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const official = "https://space.test";
const nativeDist = mkdtempSync(join(tmpdir(), "anypath-accounts-"));
execFileSync(
  "npx",
  [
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
    if (path === "account") return ok(200, { email: s.user, writeKey: s.key });
    if (path === "account/write-key") {
      s.key = true;
      return ok(200, { key: "apw_" + "k".repeat(64) });
    }
    if (path === "account/delete") {
      s.user = "";
      s.deleted = true;
      return ok(204);
    }
    if (path === "records") return ok(200, "[]");
    if (path === "devices") return ok(200, s.devices);
    const revoke = path.match(/^devices\/([a-f0-9]{32})\/revoke$/);
    if (revoke && method === "POST") {
      s.revoked.push(revoke[1]);
      s.devices = s.devices.filter((d) => d.id !== revoke[1]);
      return ok(204);
    }
    const choose = path.match(/^devices\/([a-f0-9]{32})\/downloader$/);
    if (choose && method === "POST") {
      s.devices = s.devices.map((d) => ({
        ...d,
        downloader: d.id === choose[1],
      }));
      return ok(204);
    }
    const files = path.match(/^devices\/([a-f0-9]{32})\/svc\/files\/(.*)$/);
    if (files && s.devices.some((d) => d.id === files[1] && d.online))
      return files[2] === ""
        ? ok(200, [{ name: "movies", dir: true }])
        : ok(200, [{ name: "trip.mp4", size: 2048 }]);
    if (path === "session") return ok(204);
    if (path === "state") {
      s.states++;
      return ok(503, "设备未连接");
    }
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
  // ---- Browser on the official server itself ----
  {
    const api = server();
    const page = await b.newPage({ viewport: { width: 1120, height: 760 } });
    page.on("pageerror", (e) => {
      throw e;
    });
    page.setDefaultTimeout(5000);
    await page.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== official) return r.abort();
      if (url.pathname === "/workspace/info")
        return r.fulfill({
          json: { application: "anypath", pairing: 1, accounts: 1 },
        });
      if (url.pathname.startsWith("/api/")) {
        const path = url.pathname.slice(5) + url.search;
        const res = api.handle(
          r.request().method(),
          path,
          r.request().postData(),
        );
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
    await page.goto(official + "/");
    await page.getByRole("heading", { name: "登录 AnyPath" }).waitFor();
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
    await page.getByRole("heading", { name: "注册 AnyPath 账号" }).waitFor();
    await page.getByLabel("邮箱").fill("Alice@Example.org");
    await button("获取验证码").click();
    await page.getByRole("button", { name: /秒后重发/ }).waitFor();
    assert.deepEqual(api.codes, ["register"]);
    await page.getByLabel("验证码").fill("123456");
    await page.getByLabel("密码").fill("long enough");
    assert.equal(
      await page.locator('a[href="https://anypath.org/terms"]').count(),
      1,
    );
    assert.equal(
      await page.locator('a[href="https://anypath.org/privacy"]').count(),
      1,
    );
    await button("注册").click();
    assert.equal(api.user, "", "agreement is required before submitting");
    await page.getByRole("checkbox").check();
    await button("注册").click();
    await page.getByRole("heading", { name: "空间概览" }).waitFor();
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

    // No installed plugin needs a download device: the browser neither
    // reports nor polls one.
    assert.doesNotMatch(await page.locator("header.bar").innerText(), /设备/);
    assert.equal(api.states, 0, "device state is not polled");

    await page.getByRole("button", { name: "切换外观" }).click();
    await page.getByText("alice@example.org").waitFor();
    await button("生成写入密钥").click();
    await page.getByLabel("写入密钥").waitFor();
    assert.match(await page.getByLabel("写入密钥").innerText(), /^apw_k{64}$/);
    await button("重新生成写入密钥").waitFor();

    // Devices of the account: listed, browsed over the account server, removed.
    const nas = "a".repeat(32);
    api.devices = [
      {
        id: "c".repeat(32),
        name: "Mac",
        platform: "macos",
        online: true,
        created: 1,
        seen: 1,
        services: ["files", "cloud"],
        downloader: true,
      },
      {
        id: nas,
        name: "NAS",
        platform: "server",
        online: true,
        created: 1,
        seen: 1,
        services: ["files", "cloud"],
        downloader: false,
      },
    ];
    await page.locator("nav").getByRole("button", { name: "我的设备" }).click();
    await page.getByText("NAS").waitFor();
    assert.equal(
      await page.getByText("工作空间设备").count(),
      0,
      "account spaces list account devices only",
    );
    // One download device at a time; another device that offers downloads
    // can take over.
    const row = (name) => page.locator(".device-list li", { hasText: name });
    await row("Mac").getByText("下载设备", { exact: true }).waitFor();
    assert.equal(
      await row("Mac").getByRole("button", { name: "设为下载设备" }).count(),
      0,
    );
    await row("NAS").getByRole("button", { name: "设为下载设备" }).click();
    await row("NAS").getByText("下载设备", { exact: true }).waitFor();
    assert.equal(api.devices.find((d) => d.downloader).id, nas);
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "移除 Mac" }).click();
    await row("Mac").waitFor({ state: "detached" });
    await button("浏览").click();
    await button("movies").click();
    await page.getByText("trip.mp4").waitFor();
    await page.getByRole("button", { name: "上一级" }).click();
    await page.getByRole("button", { name: "返回设备列表" }).click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "移除 NAS" }).click();
    await page.getByText("还没有设备加入此账号。").waitFor();
    assert.deepEqual(api.revoked, ["c".repeat(32), nas]);
    await page.getByRole("button", { name: "切换外观" }).click();
    assert.equal(
      await button("分享空间邀请").count(),
      0,
      "official spaces are not shared",
    );

    // Logging out removes this account's data from the device.
    await mark(page, "anypath.v1.remote");
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.getByRole("heading", { name: "登录 AnyPath" }).waitFor();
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
    await page.getByRole("heading", { name: "空间概览" }).waitFor();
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
    await page.getByRole("button", { name: "切换外观" }).click();
    await button("注销账号").click();
    await button("获取验证码").click();
    await page.getByRole("button", { name: /秒后重发/ }).waitFor();
    assert.equal(api.codes.at(-1), "delete");
    await page.getByLabel("注销验证码").fill("123456");
    await mark(page, "anypath.v1.remote");
    await button("确认注销").click();
    await page.getByRole("heading", { name: "登录 AnyPath" }).waitFor();
    assert(api.deleted);
    assert(!(await marked(page, "anypath.v1.remote")));
    await page.close();
  }

  // ---- Native official build ----
  {
    const page = await b.newPage({
      userAgent: "Windows",
      viewport: { width: 1120, height: 760 },
    });
    page.on("pageerror", (e) => {
      throw e;
    });
    page.setDefaultTimeout(5000);
    await page.route("**/*", (r) => {
      const url = new URL(r.request().url());
      if (url.hostname === "tauri.localhost")
        return r.fulfill({
          path:
            nativeDist + (url.pathname === "/" ? "/index.html" : url.pathname),
        });
      return r.fulfill({
        json: { application: "anypath", pairing: 1 },
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    });
    const api = server();
    await page.exposeFunction("accountApi", (method, path, body) =>
      api.handle(method, path, body),
    );
    await page.addInitScript(() => {
      window.opens = [];
      window.nodes = [];
      window.clouds = [];
      window.__TAURI_INTERNALS__ = {
        transformCallback: () => 1,
        metadata: { currentWindow: { label: "main" } },
        invoke: async (cmd, args) => {
          if (cmd === "open_workspace") {
            window.opens.push(args);
            return "scope-" + window.opens.length;
          }
          if (cmd === "workspace_request") {
            const method = [
              "state",
              "session",
              "records",
              "account",
              "devices",
            ].includes(args.path)
              ? "GET"
              : "POST";
            return window.accountApi(method, args.path, args.body);
          }
          if (cmd === "workspace_events") return new Promise(() => {});
          // The host registers the device; the page never sees its credential.
          if (cmd === "node_join" || cmd === "node_status") {
            if (cmd === "node_join") window.nodes.push(["join", args.id]);
            return window.nodeGone
              ? null
              : {
                  status: {
                    id: "b".repeat(32),
                    proxy: "http://127.0.0.1:9",
                    token: "t",
                    mesh: "online",
                  },
                  shares: [],
                };
          }
          if (cmd === "node_stop") {
            window.nodes.push(["stop", args.forget]);
            sessionStorage.setItem("node-stop", JSON.stringify(args.forget));
            window.nodeGone = true;
            return null;
          }
          if (cmd === "node_cloud") window.clouds.push(args.cloud);
          if (cmd === "pair_workspace") window.paired = args.id;
          return null;
        },
      };
    });
    await page.goto("http://tauri.localhost/");
    // An upgrading client still has local plugins.
    await page.evaluate(() =>
      localStorage.setItem("anypath.v1.local", '{"off":[],"plugins":[]}'),
    );
    await page.reload();
    await page.getByRole("heading", { name: "登录 AnyPath" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.opens.at(-1)), {
      server: official,
      pair: false,
    });
    assert.equal(
      await page.getByRole("button", { name: "本地空间", exact: true }).count(),
      0,
    );
    await page.getByLabel("邮箱").fill("carol@example.org");
    await page.getByLabel("密码").fill("long enough");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByRole("heading", { name: "空间概览" }).waitFor();
    const slot = "anypath.v1.space." + official;
    const migrated = await page.evaluate((k) => localStorage.getItem(k), slot);
    assert.match(
      migrated || "",
      /PikPak|pikpak/i,
      "local plugins move into the account space",
    );
    assert.equal(
      await page.evaluate(() => localStorage.getItem("anypath.v1.local")),
      null,
    );

    // Signed in, the client joins the account as a device. It does not pair:
    // with the PikPak plugin enabled its own device offers downloads.
    await page.waitForFunction(() => window.nodes.some(([k]) => k === "join"));
    await page.waitForFunction(() => window.clouds.length > 0);
    assert.deepEqual(await page.evaluate(() => window.clouds.at(-1)), {
      account: "pikpak",
      auto: "",
      folder: "",
    });
    assert.equal(await page.evaluate(() => window.paired), undefined);
    // The plugin needs a download device and none is online.
    await page.locator("header.bar").getByText("下载设备 未连接").waitFor();
    await page.locator("nav").getByRole("button", { name: "PikPak" }).click();
    await page.getByRole("heading", { name: "下载设备未连接" }).waitFor();
    await page.getByText("anypath-agent download enable").waitFor();
    // Its settings are edited here, on the device that downloads.
    await page.getByRole("tab", { name: "设置" }).click();
    await page.getByLabel("rclone 远端名称").fill("family");
    await page.getByRole("button", { name: "保存设置" }).click();
    await page.getByText("已保存，这台电脑可作为下载设备").waitFor();
    assert.equal(
      await page.evaluate(() => window.clouds.at(-1).account),
      "family",
    );
    assert.equal(await page.evaluate(() => window.paired), undefined);

    // Without a plugin that needs one, the bar shows this device's network
    // instead of a missing download device, and the service is switched off.
    const withPlugins = await page.evaluate(
      (k) => localStorage.getItem(k),
      slot,
    );
    await page.evaluate(
      (k) => localStorage.setItem(k, '{"schema":2,"plugins":[]}'),
      slot,
    );
    await page.reload();
    await page.getByRole("heading", { name: "空间概览" }).waitFor();
    await page.locator("header.bar").getByText("设备网络 已连接").waitFor();
    assert.doesNotMatch(await page.locator("header.bar").innerText(), /未连接/);
    await page.waitForFunction(() => window.clouds.length > 0);
    assert.equal(await page.evaluate(() => window.clouds.at(-1)), null);
    await page.evaluate(
      ([k, v]) => localStorage.setItem(k, v),
      [slot, withPlugins],
    );
    await page.reload();
    await page.getByRole("heading", { name: "空间概览" }).waitFor();
    await page.waitForFunction(() => window.nodes.some(([k]) => k === "join"));
    api.devices = [
      {
        id: "b".repeat(32),
        name: "PC",
        platform: "windows",
        online: true,
        created: 1,
        seen: 1,
      },
    ];
    await page.locator("nav").getByRole("button", { name: "我的设备" }).click();
    await page.getByText("设备网络已连接").waitFor();
    await page.getByText("Windows · 本机").waitFor();
    assert.equal(
      await page.getByRole("button", { name: "移除 PC" }).count(),
      0,
      "this client leaves by signing out",
    );
    await page.getByLabel("共享名称").waitFor();

    // Self-hosted servers stay reachable from the login page. Signing out
    // removes this device from the account and forgets its credential.
    await mark(page, slot);
    await page.getByRole("button", { name: "切换外观" }).click();
    await page.getByRole("button", { name: "退出登录" }).click();
    await page.getByRole("heading", { name: "登录 AnyPath" }).waitFor();
    assert.deepEqual(api.revoked, ["b".repeat(32)]);
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem("node-stop")),
      "true",
      "the device credential is forgotten",
    );
    assert(!(await marked(page, slot)));
    await page.getByRole("button", { name: "使用自建服务器" }).click();
    await page.getByRole("heading", { name: "工作空间" }).waitFor();
    assert.equal(
      await page.locator("nav").count(),
      0,
      "no local space behind the manager",
    );
    const before = await page.evaluate(() => window.opens.length);
    await page.getByRole("button", { name: "返回 AnyPath 账号登录" }).click();
    await page.getByRole("heading", { name: "登录 AnyPath" }).waitFor();
    assert.equal(await page.evaluate(() => window.opens.length), before + 1);
    await page.close();
  }
  console.log("accounts ok");
} finally {
  await b.close();
  rmSync(nativeDist, { recursive: true, force: true });
}
