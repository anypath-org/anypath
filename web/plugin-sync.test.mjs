// Synced plugin data in the host (openspec/changes/pomodoro-plugin,
// plugin-sync-data): two browser contexts act as two devices of one account
// against a mock space that keeps documents and pushes change events.
import { officialMarket, spaceInfo } from "./test-space.mjs";
import { generateKeyPairSync, createHash, createPublicKey } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const fingerprint = createHash("sha256")
  .update(createPublicKey(key).export({ format: "der", type: "spki" }))
  .digest("hex");
const docKey = fingerprint.slice(0, 32) + ".org.example.synced";

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<p id="out">等待</p><pre id="changes"></pre>
<input id="value"><input id="revision" value="0">
<button id="get">读取</button><button id="set">写入</button>
<script>
const out = (v) => (document.getElementById("out").textContent = JSON.stringify(v));
const changes = [];
anypath.ready.then(() => out("就绪"));
anypath.sync.onChange((d) => {
  changes.push(d.value + "@" + d.revision);
  document.getElementById("changes").textContent = changes.join(",");
});
document.getElementById("get").onclick = () =>
  anypath.sync.get().then(out, (e) => out("错误 " + e.message));
document.getElementById("set").onclick = () =>
  anypath.sync
    .set(document.getElementById("value").value, Number(document.getElementById("revision").value))
    .then(out, (e) => out("错误 " + e.message));
</script></body></html>`;
const synced = {
  apiVersion: 1,
  view: "web",
  id: "org.example.synced",
  name: "同步测试",
  version: "1.0.0",
  description: "测试同步数据",
  permissions: ["sync"],
  html,
};
const local = {
  ...synced,
  id: "org.example.local",
  name: "本机测试",
  permissions: [],
};
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, key))),
});

// The mock space: documents, the event sockets and the requests it saw.
const space = {
  docs: new Map(),
  sockets: new Set(),
  requests: [],
  now: 1_800_000_000_000,
};
function push(event) {
  for (const ws of space.sockets) ws.send(event);
}
function answer(method, path, body) {
  space.requests.push(method + " " + path);
  const k = path.slice("/api/plugin-data/".length);
  const doc = space.docs.get(k) ?? { value: "", revision: 0 };
  if (method === "GET")
    return { status: 200, json: { ...doc, time: space.now } };
  if (method === "DELETE") {
    space.docs.delete(k);
    push("plugin-data:" + k);
    return { status: 204 };
  }
  const { value, revision } = JSON.parse(body);
  if (revision !== doc.revision)
    return { status: 409, json: { ...doc, time: space.now } };
  space.docs.set(k, { value, revision: revision + 1 });
  push("plugin-data:" + k);
  return {
    status: 200,
    json: { value: "", revision: revision + 1, time: space.now },
  };
}

async function device(
  origin,
  { pluginData = true, offline = () => false } = {},
) {
  const context = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 1000, height: 760 },
  });
  const p = await context.newPage();
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => {
    throw e;
  });
  await officialMarket(p);
  await p.routeWebSocket(
    origin.replace("https", "wss") + "/api/events",
    (ws) => {
      space.sockets.add(ws);
      ws.onClose(() => space.sockets.delete(ws));
      ws.send("sync");
    },
  );
  await p.route(origin + "/**", (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === "/workspace/info")
      return r.fulfill({ json: { ...spaceInfo, pluginData } });
    if (url.pathname === "/api/session") return r.fulfill({ status: 204 });
    if (url.pathname.startsWith("/api/plugin-data/")) {
      if (offline()) return r.abort();
      const res = answer(
        r.request().method(),
        url.pathname,
        r.request().postData(),
      );
      return r.fulfill(res);
    }
    if (url.pathname.startsWith("/api/")) return r.abort();
    return r.fulfill({
      path: "web/dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await p.goto(origin + "/");
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  async function install(m, check) {
    await click("插件中心");
    await p.getByLabel("导入插件").setInputFiles(file(m));
    await check?.();
    await click(confirmInstall);
  }
  const view = p.frameLocator("iframe.web-view");
  async function open(m) {
    await click(m.name);
    await view.getByText("就绪").waitFor();
  }
  const out = async () => JSON.parse(await view.locator("#out").textContent());
  async function get() {
    await view.getByRole("button", { name: "读取" }).click();
    await p.waitForTimeout(150);
    return out();
  }
  async function set(value, revision) {
    await view.locator("#value").fill(value);
    await view.locator("#revision").fill(String(revision));
    await view.getByRole("button", { name: "写入" }).click();
    await p.waitForTimeout(150);
    return out();
  }
  const changes = () => view.locator("#changes").textContent();
  return { p, context, click, install, open, get, set, changes, view };
}

try {
  const origin = "https://sync.test";
  let aOffline = false;
  const a = await device(origin, { offline: () => aOffline });
  const b = await device(origin);
  // The confirmation says what the permission does.
  await a.install(synced, () =>
    a.p.getByText("在账号的所有设备间同步此插件的数据").first().waitFor(),
  );
  await b.install(synced);
  await a.open(synced);
  await b.open(synced);

  // 首次读写，另一台设备读到同样的内容和版本
  assert.deepEqual(await a.get(), { value: "", revision: 0, time: space.now });
  assert.deepEqual(await a.set("一", 0), {
    ok: true,
    revision: 1,
    time: space.now,
  });
  assert.deepEqual(await b.get(), {
    value: "一",
    revision: 1,
    time: space.now,
  });
  assert.equal(space.docs.get(docKey).value, "一", "keyed by publisher and ID");

  // 另一台设备修改：本机收到 onChange；写入方不重复收到自己的修改
  await b.set("二", 1);
  await a.view.locator("#changes").getByText("二@2").waitFor();
  await b.p.waitForTimeout(300);
  assert.equal(await b.changes(), "一@1", "only A's write, not its own");

  // 版本冲突：失败结果带有当前内容，服务端不变
  assert.deepEqual(await a.set("三", 1), {
    ok: false,
    value: "二",
    revision: 2,
    time: space.now,
  });
  assert.equal(space.docs.get(docKey).value, "二");

  // 事件通道断开期间的修改，重连后补上
  for (const ws of space.sockets) ws.close();
  await a.p.waitForTimeout(200);
  space.docs.set(docKey, { value: "四", revision: 3 });
  await a.view.locator("#changes").getByText("四@3").waitFor({ timeout: 8000 });

  // 断网：读取返回缓存并标明离线，写入失败且不排队
  aOffline = true;
  assert.deepEqual(await a.get(), {
    value: "四",
    revision: 3,
    time: space.now,
    offline: true,
  });
  assert.match(await a.set("五", 3), /^错误 无法连接空间/);
  aOffline = false;
  assert.equal(space.docs.get(docKey).value, "四");

  // 卸载只删本机数据，重新安装后读到原来的同步数据
  await a.click("插件中心");
  await a.click("详情 · " + synced.name);
  await a.p.getByText("保存在空间服务器上，账号内的设备共用一份。").waitFor();
  await a.click("卸载 · " + synced.name);
  await a.p
    .getByText("同步数据保留在空间服务器上，可在插件详情中清除。")
    .waitFor();
  await a.click("卸载");
  await a.install(synced);
  await a.open(synced);
  assert.deepEqual(await a.get(), {
    value: "四",
    revision: 3,
    time: space.now,
  });

  // 清除同步数据：确认后服务端删除，另一台设备收到空内容和版本 0
  await a.click("插件中心");
  await a.click("详情 · " + synced.name);
  if (process.env.SHOTS) {
    await a.p.screenshot({ path: process.env.SHOTS + "/details-wide.png" });
    await a.p.setViewportSize({ width: 360, height: 760 });
    await a.p.screenshot({
      path: process.env.SHOTS + "/details-narrow.png",
      fullPage: true,
    });
    await a.p.setViewportSize({ width: 1000, height: 760 });
  }
  a.p.once("dialog", (d) => d.accept());
  await a.click("清除同步数据 · " + synced.name);
  await a.p.getByText("已清除同步数据").waitFor();
  assert.equal(space.docs.has(docKey), false);
  await b.view.locator("#changes").getByText("@0").waitFor();
  await a.click("关闭详情");

  // 未声明 sync 的插件：拒绝且不发请求
  const before = space.requests.length;
  await a.install(local);
  await a.open(local);
  assert.equal(await a.get(), "错误 未授权");
  assert.equal(space.requests.length, before);

  // 旧版空间没有 pluginData 声明
  const old = await device("https://old.test", { pluginData: false });
  await old.install(synced);
  await old.open(synced);
  assert.equal(await old.get(), "错误 此空间不支持同步数据");

  for (const d of [a, b, old]) await d.context.close();
  console.log("Synced plugin data passed");
} finally {
  await browser.close();
}
