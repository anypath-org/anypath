// Secrets of plugins (openspec/changes/sync-key): two desktop clients of one
// account share a sync key. The mock shell keeps the vault and only marks
// what is sealed and by which key; real encryption is tested in
// web/src-tauri/vault.
import {
  nativeOrigin,
  nativeSlot,
  officialMarket,
  spaceInfo,
} from "./test-space.mjs";
import { generateKeyPairSync, createHash, createPublicKey } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import QRCode from "qrcode";
import assert from "node:assert/strict";

const browser = await chromium.launch({ executablePath: process.env.CHROME });
const signer = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
}).privateKey;
const fingerprint = createHash("sha256")
  .update(createPublicKey(signer).export({ format: "der", type: "spki" }))
  .digest("hex");
const markKey = "0".repeat(32) + ".sync-key";
const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<p id="ready"></p><input id="text"><p id="out"></p>
${["get", "set", "setup", "seal", "open", "backup", "restore"].map((n) => `<button id="${n}">${n}</button>`).join("")}
<button id="scan">scan</button>
<script>
anypath.ready.then(() => (document.getElementById("ready").textContent = "就绪"));
const out = document.getElementById("out");
const run = (n, f) => (document.getElementById(n).onclick = () => {
  out.textContent = "";
  f(document.getElementById("text").value).then((v) => (out.textContent = JSON.stringify(v)), (e) => (out.textContent = "错误 " + e.message));
});
for (const n of ["get", "set", "setup", "seal", "open", "backup", "restore"]) run(n, (v) => anypath.secret[n](v));
run("scan", () => anypath.request("qr.scan"));
</script></body></html>`;
const plugin = (id, name, permissions) => ({
  apiVersion: 1,
  view: "web",
  id: "org.example." + id,
  name,
  version: "1.0.0",
  description: "测试加密",
  permissions,
  html,
});
const one = plugin("one", "甲插件", ["secret", "sync", "qr.scan"]);
const two = plugin("two", "乙插件", ["secret", "sync"]);
const plain = plugin("plain", "丙插件", ["sync"]);
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, signer))),
});

// What the space server holds, shared by the devices of the account.
const docs = new Map();
let keys = 0,
  offline = false;
const reply = (status, body = "") => ({
  status,
  body: typeof body === "string" ? body : JSON.stringify(body),
});
function space({ key, method, body }) {
  const d = docs.get(key) ?? { value: "", revision: 0 };
  if (method === "GET") return reply(200, { ...d, time: 1 });
  if (method === "DELETE") return (docs.delete(key), reply(204));
  const w = JSON.parse(body);
  if (w.revision !== d.revision) return reply(409, { ...d, time: 1 });
  docs.set(key, { value: w.value, revision: d.revision + 1 });
  return reply(200, { value: "", revision: d.revision + 1, time: 1 });
}
const seal = (key, plugin, text) =>
  "2." + Buffer.from(JSON.stringify([key, plugin, text])).toString("base64");
const unseal = (s) =>
  s.startsWith("2.")
    ? JSON.parse(Buffer.from(s.slice(2), "base64").toString())
    : [];

async function device({ account = "me@example.org" } = {}) {
  const vault = { texts: new Map(), keys: [], backup: undefined, calls: [] };
  const at = (a) => a.scope + "|" + a.plugin;
  const commands = {
    get: (a) => vault.texts.get(at(a)) ?? null,
    set: (a) => (vault.texts.set(at(a), a.text), null),
    has: (a) => vault.texts.has(at(a)),
    forget(a) {
      if (a.plugin) return (vault.texts.delete(at(a)), null);
      vault.texts.clear();
      vault.keys = [];
      return null;
    },
    seal(a) {
      if (!vault.keys.length) throw "这台设备还没有同步密钥";
      return seal(vault.keys[0], a.plugin, a.text);
    },
    open(a) {
      const [key, plugin, text] = unseal(a.sealed);
      const i = vault.keys.indexOf(key);
      return i < 0 || plugin !== a.plugin ? null : { text, current: i === 0 };
    },
    sync_key: () => vault.keys[0] ?? null,
    fresh_key() {
      const key = `KEY-${++keys}-ABCD-EFGH-JKMN-PQRS-TVWX`;
      return { key, mark: seal(key, "#sync-key", "#sync-key") };
    },
    use_key: (a) => (
      (vault.keys = [a.key, ...vault.keys.filter((k) => k !== a.key)]),
      null
    ),
    follows(a) {
      const [key] = unseal(a.mark);
      if (!vault.keys.includes(key)) return false;
      commands.use_key({ key });
      return true;
    },
    key_matches(a) {
      if (!a.key.startsWith("KEY-")) throw "同步密钥有错字，请检查";
      return unseal(a.mark)[0] === a.key;
    },
    backup: (a) => ((vault.backup = a), a.name),
    restore(a) {
      if (a.password !== vault.backup.password)
        throw "密码不对，或备份文件已损坏";
      return vault.backup.text;
    },
  };
  const context = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 1000, height: 760 },
  });
  const p = await context.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => {
    throw e;
  });
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.host !== "tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
    });
  });
  await officialMarket(p);
  await p.route(nativeOrigin + "/workspace/info", (r) =>
    r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { ...spaceInfo, pluginData: true },
    }),
  );
  await p.exposeFunction("shell", (cmd, args) => {
    if (cmd.startsWith("vault_")) {
      vault.calls.push(cmd.slice(6));
      try {
        return { value: commands[cmd.slice(6)](args) };
      } catch (e) {
        return { error: String(e) };
      }
    }
    if (cmd === "workspace_plugin_data")
      return offline ? { error: "连不上" } : { value: space(args) };
    if (cmd === "open_workspace") return { value: "demo" };
    if (cmd === "probe_workspace")
      return { value: JSON.stringify({ ...spaceInfo, pluginData: true }) };
    if (cmd === "workspace_request") {
      if (args.path === "session")
        return { value: vault.out ? reply(401, "请登录") : reply(204) };
      if (args.path === "account")
        return { value: reply(200, { email: account }) };
      if (args.path === "logout")
        return ((vault.out = true), { value: reply(200) });
      return { value: reply(404, "not found") };
    }
    return { value: null };
  });
  await p.addInitScript(
    ({ origin }) => {
      if (window !== top) return;
      window.__ANYPATH_OS__ = "windows";
      window.__ANYPATH_ARCH__ = "x86_64";
      if (!localStorage.getItem("anypath.spaces.v1"))
        localStorage.setItem(
          "anypath.spaces.v1",
          JSON.stringify({
            spaces: [{ origin, name: "演示空间" }],
            last: origin,
            resume: true,
          }),
        );
      let next = 1;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: "main" } },
        transformCallback: () => next++,
        async invoke(cmd, args = {}) {
          if (cmd === "workspace_events") return new Promise(() => {});
          const { value, error } = await window.shell(
            cmd,
            JSON.parse(JSON.stringify(args)),
          );
          if (error !== undefined) throw error;
          return value;
        },
      };
    },
    { origin: nativeOrigin },
  );
  await p.goto("http://tauri.localhost/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const view = p.frameLocator("iframe.web-view:not(.background)");
  return {
    p,
    vault,
    click,
    view,
    close: () => context.close(),
    async install(m) {
      await click("插件中心");
      await p.getByLabel("导入插件").setInputFiles(file(m));
      if (m.permissions.includes("secret"))
        await p.getByText("插件拿不到密钥").first().waitFor();
      await click("安装");
    },
    async open(m) {
      await click(m.name);
      await view.getByText("就绪").waitFor();
    },
    async start(op, text = "") {
      await view.locator("#text").fill(text);
      await view.locator("#" + op).click();
    },
    async result() {
      await view.locator("#out:not(:empty)").waitFor();
      const s = await view.locator("#out").textContent();
      return s.startsWith("错误") ? s : JSON.parse(s);
    },
    async run(op, text) {
      await this.start(op, text);
      return this.result();
    },
    shot: (name) =>
      process.env.SHOTS &&
      p.screenshot({ path: `${process.env.SHOTS}/secret-${name}.png` }),
  };
}

try {
  const a = await device(),
    b = await device();
  await Promise.all(
    [a, b].map(async (d) => {
      await d.install(one);
      await d.install(two);
      await d.open(one);
    }),
  );

  // 本机加密保存：按账号和插件区分
  assert.equal(await a.run("get"), "");
  assert.equal(await a.run("set", "秘密"), null);
  assert.equal(await a.run("get"), "秘密");
  assert.deepEqual(
    [...a.vault.texts.keys()],
    [
      `${nativeSlot}\nme@example.org|${fingerprint.slice(0, 32)}.org.example.one`,
    ],
  );
  assert.equal(await a.run("seal", "x"), "错误 这台设备还没有同步密钥");

  // 第一台：断网时说明原因；取消不留下任何东西；确认后才启用
  offline = true;
  assert.match(await a.run("setup"), /^错误 无法连接空间/);
  offline = false;
  await a.start("setup");
  await a.p.locator("div.secret-key").waitFor();
  await a.click("关闭");
  assert.equal(await a.result(), false);
  assert.equal(docs.size + a.vault.keys.length, 0);
  await a.start("setup");
  const first = await a.p.locator("div.secret-key").textContent();
  await a.shot("new");
  await a.click("我记好了，启用");
  assert.equal(await a.result(), true);
  assert.deepEqual(a.vault.keys, [first]);
  assert.ok(!docs.get(markKey).value.includes(first));

  // 第二个插件不再询问
  await a.open(two);
  assert.equal(await a.run("setup"), true);
  await a.open(one);

  // 另一台：错字、别的密钥都不收，输对后能打开；插件之间打不开
  await b.start("setup");
  await b.p.getByText("这个账号已有同步密钥").waitFor();
  const field = b.p.getByLabel("输入同步密钥");
  await field.pressSequentially("KEX");
  await field.press("Enter");
  await b.p.getByText("同步密钥有错字").waitFor();
  await field.fill("KEY-99");
  await b.click("确认");
  await b.p.getByText("这不是此账号的同步密钥").waitFor();
  await b.shot("enter");
  assert.equal(b.vault.keys.length, 0);
  await field.fill(first);
  await b.click("确认");
  assert.equal(await b.result(), true);
  const sealed = await a.run("seal", "内容");
  assert.deepEqual(await b.run("open", sealed), {
    text: "内容",
    current: true,
  });
  await b.open(two);
  assert.equal(await b.run("open", sealed), null);
  await b.open(one);

  // 设置页更换密钥：先说明后果；本机仍能读旧数据，另一台要输入新密钥
  await a.click("设置");
  await a.click("查看或设置");
  await a.p.locator("div.secret-key", { hasText: first }).waitFor();
  await a.shot("settings");
  await a.click("更换密钥");
  await a.p.getByText("密钥可能被别人看到时再更换").waitFor();
  await a.shot("replace");
  await a.click("生成新密钥");
  const second = await a.p.locator("div.secret-key").textContent();
  assert.notEqual(second, first);
  await a.click("我记好了，启用");
  await a.p.getByRole("button", { name: "更换密钥" }).waitFor();
  await a.click("完成");
  await a.open(one);
  assert.deepEqual(await a.run("open", sealed), {
    text: "内容",
    current: false,
  });
  const fresh = await a.run("seal", "新内容");
  assert.equal(await b.run("open", fresh), null);
  await b.start("setup");
  await b.p.getByLabel("输入同步密钥").fill(second);
  await b.click("确认");
  assert.equal(await b.result(), true);
  assert.deepEqual(await b.run("open", fresh), {
    text: "新内容",
    current: true,
  });

  // 两台同时新建：后到的一台改为输入
  docs.clear();
  a.vault.keys = [];
  b.vault.keys = [];
  await a.start("setup");
  await b.start("setup");
  await a.p.locator("div.secret-key").waitFor();
  await b.p.locator("div.secret-key").waitFor();
  const third = await a.p.locator("div.secret-key").textContent();
  await a.click("我记好了，启用");
  assert.equal(await a.result(), true);
  await b.click("我记好了，启用");
  await b.p.getByText("另一台设备刚刚设置了同步密钥").waitFor();
  assert.equal(b.vault.keys.length, 0);
  // 所有设备都丢了：重新设置
  await b.click("密钥丢了");
  await b.p.getByText("只有所有设备上都找不到").waitFor();
  await b.click("返回");
  await b.p.getByLabel("输入同步密钥").fill(third);
  await b.click("确认");
  assert.equal(await b.result(), true);
  // 服务器上的标记没了：有密钥的设备补上
  docs.delete(markKey);
  assert.equal(await b.run("setup"), true);
  assert.equal(await a.run("setup"), true);
  assert.deepEqual(a.vault.keys, [third]);

  // 备份：两次密码要一致；插件只拿到文件名；恢复要对的密码
  await a.start("backup", "全部内容");
  const password = a.p.getByLabel("备份密码"),
    again = a.p.getByLabel("再输入一次");
  await password.fill("short");
  await a.click("导出");
  await a.p.getByText("密码至少 8 个字符").last().waitFor();
  await password.fill("long enough");
  await again.fill("long enougH");
  await a.click("导出");
  await a.p.getByText("两次输入的密码不一致").waitFor();
  await a.shot("backup");
  await again.fill("long enough");
  await again.press("Enter");
  assert.match(await a.result(), /^甲插件-\d{4}-\d\d-\d\d\.anypath-backup$/);
  assert.equal(a.vault.backup.text, "全部内容");
  await a.start("restore");
  await a.p.getByLabel("选择备份文件").setInputFiles({
    name: "x.anypath-backup",
    mimeType: "text/plain",
    buffer: Buffer.from("{}"),
  });
  await a.p.getByLabel("备份密码").fill("wrong one");
  await a.click("恢复");
  await a.p.getByText("密码不对，或备份文件已损坏").waitFor();
  await a.p.getByLabel("备份密码").fill("long enough");
  await a.click("恢复");
  assert.equal(await a.result(), "全部内容");
  await a.start("restore");
  await a.click("取消");
  assert.equal(await a.result(), null);

  // 粘贴二维码截图
  await a.start("scan");
  await a.p.getByText("也可以直接粘贴二维码截图").waitFor();
  const png = (await QRCode.toBuffer("otpauth://x")).toString("base64");
  await a.p.evaluate((png) => {
    const data = new DataTransfer();
    data.items.add(
      new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], "x.png", {
        type: "image/png",
      }),
    );
    document.activeElement.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true }),
    );
  }, png);
  assert.equal(await a.result(), "otpauth://x");

  // 没有声明 secret 的插件用不了
  await a.install(plain);
  await a.open(plain);
  const before = a.vault.calls.length;
  assert.equal(await a.run("get"), "错误 未授权");
  assert.equal(await a.run("setup"), "错误 未授权");
  assert.equal(a.vault.calls.length, before);

  // 卸载：说明后只删这个插件的
  await a.open(two);
  await a.run("set", "乙的");
  await a.click("插件中心");
  await a.click("详情 · " + two.name);
  await a.click("卸载 · " + two.name);
  await a.p.getByText("本机加密保存的内容会一起删除").waitFor();
  await a.click("卸载");
  await a.p.waitForFunction(() => !document.querySelector("dialog"));
  assert.deepEqual([...a.vault.texts.values()], ["秘密"]);

  // 退出登录：先列出会丢的内容，取消就不退出
  await a.click("设置");
  const said = [];
  const answer = (ok) =>
    a.p.once(
      "dialog",
      (d) => (said.push(d.message()), ok ? d.accept() : d.dismiss()),
    );
  answer(false);
  await a.click("退出登录");
  await a.p.waitForTimeout(200);
  assert.match(said[0], /甲插件[\s\S]*同步密钥/);
  assert.equal(a.vault.texts.size, 1);
  answer(true);
  await a.click("退出登录");
  await a.p.waitForFunction(
    () => !localStorage.getItem("anypath.account.https://demo.example.org"),
  );
  assert.equal(a.vault.texts.size + a.vault.keys.length, 0);

  // 窄屏
  await b.p.setViewportSize({ width: 360, height: 740 });
  await b.p.getByRole("button", { name: "打开导航" }).click();
  await b.click("设置");
  await b.click("查看或设置");
  await b.p.locator("div.secret-key").waitFor();
  await b.shot("narrow");
  assert.ok(
    await b.p.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await Promise.all([a.close(), b.close()]);
  console.log("Plugin secrets passed");
} finally {
  await browser.close();
}
