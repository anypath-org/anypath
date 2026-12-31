// Background instances, hotkeys and notifications of web plugins
// (openspec/changes/pomodoro-plugin, plugin-background and plugin-hotkeys).
// A mock desktop shell answers hotkeys_set and notify_* and fires hotkey
// presses; the page under test is the built client.
import { nativeSpace } from "./test-space.mjs";
import { generateKeyPairSync, createHash, createPublicKey } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const confirmInstall = /^(安装|重新安装|[升降]级到 \S+)$/;
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const signer = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
}).privateKey;
const fingerprint = createHash("sha256")
  .update(createPublicKey(signer).export({ format: "der", type: "spki" }))
  .digest("hex");
const keyOf = (m) => fingerprint.slice(0, 32) + "." + m.id;

// Shows what it was told; the background instance answers hotkeys with a
// notification, the page books one on request.
const html = (
  extra = "",
) => `<!doctype html><html><head><meta charset="utf-8"></head><body>
<pre id="info"></pre><pre id="keys"></pre><p id="out"></p>
<button id="book">预约</button><button id="cancel">取消</button>
<script>
${extra}
const keys = [];
anypath.ready.then((i) => (document.getElementById("info").textContent = JSON.stringify(i)));
anypath.onHotkey((a) => {
  keys.push(a);
  document.getElementById("keys").textContent = keys.join(",");
  anypath.notify({ title: "收到 " + a });
});
const out = (v) => (document.getElementById("out").textContent = v);
document.getElementById("book").onclick = () =>
  anypath.notify({ id: "end", at: Date.now() + 60000, title: "专注结束", body: "休息 5 分钟" })
    .then(() => out("已预约"), (e) => out("错误 " + e.message));
document.getElementById("cancel").onclick = () =>
  anypath.notify.cancel("end").then(() => out("已取消"), (e) => out("错误 " + e.message));
</script></body></html>`;
const timer = {
  apiVersion: 1,
  view: "web",
  id: "org.example.timer",
  name: "计时测试",
  version: "1.0.0",
  description: "测试后台实例",
  permissions: ["background", "notifications", "hotkeys"],
  hotkeys: [
    { id: "toggle", title: "开始/暂停", key: "Mod+Alt+P" },
    { id: "skip", title: "跳过", key: "Ctrl+Alt+S" },
  ],
  html: html(),
};
// Same default key as the first: installed later, it finds the key taken.
const second = {
  ...timer,
  id: "org.example.second",
  name: "第二计时",
  hotkeys: [{ id: "go", title: "开始", key: "Mod+Alt+P" }],
};
// Fails while loading: stopped, retried once after a minute.
const broken = {
  ...timer,
  id: "org.example.broken",
  name: "出错插件",
  permissions: ["background"],
  hotkeys: undefined,
  html: html('throw Error("坏了");'),
};
// No background: only its page runs, and it may not book notifications.
const plain = {
  ...timer,
  id: "org.example.plain",
  name: "普通插件",
  permissions: [],
  hotkeys: undefined,
};
// A native plugin: its program takes the presses, no background instance
// (openspec/changes/screenshot-plugin). Its second key is already taken by
// the first plugin above.
const program = {
  url: "https://releases.anypath.org/plugins/org.example.shot/1.0.0/x",
  size: 1,
  sha256: "0".repeat(64),
};
const native = {
  apiVersion: 1,
  view: "native",
  id: "org.example.shot",
  name: "截图测试",
  version: "1.0.0",
  description: "测试原生插件的快捷键",
  icon: "camera",
  permissions: ["hotkeys", "sync"],
  hotkeys: [
    { id: "region", title: "区域截图", key: "Ctrl+Alt+A" },
    { id: "long", title: "长截图", key: "Ctrl+Alt+S" },
  ],
  html: `<!doctype html><html><head></head><body><p>截图页</p>
<button id="edit">改长截图</button><button id="off">停用长截图</button>
<button id="reset">恢复长截图</button><button id="gone">改别的</button>
<pre id="keys"></pre><p id="note"></p><p id="typed"></p><p id="synced"></p><script>
const show = (l) => { keys.textContent = l.map((h) => h.id + " " + h.key + " " + h.state + (h.custom ? " 已改" : "")).join(", "); };
anypath.hotkeys.list().then(show);
anypath.sync.get().catch((e) => (synced.textContent = e.message));
const say = (text) => (note.textContent = text);
addEventListener("keydown", (e) => (typed.textContent += e.code + " "));
edit.onclick = () => {
  say("录入中");
  anypath.hotkeys.record("long", say).then((l) => (show(l), say("完成")), (e) => say(e.message));
};
off.onclick = () => anypath.hotkeys.disable("long").then(show);
document.getElementById("reset").onclick = () => anypath.hotkeys.reset("long").then(show);
gone.onclick = () => anypath.hotkeys.record("toggle").catch((e) => say(e.message));
// 用户不在页面里时不接受修改。
addEventListener("blur", () => anypath.hotkeys.disable("region").catch((e) => (synced.dataset.blur = e.message)));
</script></body></html>`,
  programs: { "macos-arm64": program, "macos-x64": program },
};
const file = (m) => ({
  name: "plugin.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(pack(m, signer))),
});

async function client(os, { clock = false, trusted = false } = {}) {
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1000, height: 760 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => {
    // The broken plugin throws on purpose.
    if (error.message !== "坏了") throw error;
  });
  if (clock) await page.clock.install();
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.host !== "tauri.localhost") return r.abort();
    return r.fulfill({
      path: "web/dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
    });
  });
  if (trusted)
    await page.addInitScript(
      (fp) => (window.__ANYPATH_TEST_PUBLISHER__ = fp),
      fingerprint,
    );
  await page.addInitScript((os) => {
    if (window !== top) return;
    window.__ANYPATH_OS__ = os;
    window.__ANYPATH_ARCH__ = "aarch64";
    window.calls = [];
    window.busy = [];
    window.wayland = false;
    window.callbacks = {};
    window.listeners = {};
    window.mounted = 0;
    let next = 1;
    new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes)
          if (
            n instanceof HTMLIFrameElement &&
            n.classList.contains("background")
          )
            window.mounted++;
    }).observe(document, { childList: true, subtree: true });
    window.press = (plugin, action) =>
      window.callbacks[window.listeners["plugin-hotkey"]]?.({
        event: "plugin-hotkey",
        id: 1,
        payload: { plugin, action },
      });
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      transformCallback(fn) {
        const id = next++;
        window.callbacks[id] = fn;
        return id;
      },
      invoke: async (cmd, args) => {
        switch (cmd) {
          case "plugin:event|listen":
            window.listeners[args.event] = args.handler;
            return args.handler;
          case "plugin:event|unlisten":
          case "plugin:deep-link|get_current":
          case "activate_shortcuts":
            return null;
          case "plugins_state":
            return [];
          case "plugin:app|version":
            return "1.0.0";
          case "update_progress":
            return { stage: "current", message: "已是最新版本" };
          case "plugins_space":
            window.calls.push([cmd, args]);
            return [];
          case "plugin_local":
            window.calls.push([cmd, args]);
            if (window.starting) throw "插件未运行";
            return { status: 200, type: "application/json", body: "{}" };
          case "hotkeys_set":
            window.calls.push([cmd, args]);
            return args.list.map((b) => ({
              plugin: b.plugin,
              action: b.action,
              state: window.wayland
                ? "unsupported"
                : window.busy.includes(b.key)
                  ? "busy"
                  : "ok",
            }));
          case "notify_schedule":
          case "notify_cancel":
          case "notify_clear":
            window.calls.push([cmd, args]);
            return null;
          default:
            throw Error("unavailable");
        }
      },
    };
  }, os);
  await nativeSpace(page);
  await page.goto("http://tauri.localhost/");
  await page.locator("header.bar h1").waitFor();
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const calls = (cmd) =>
    page.evaluate(
      (cmd) => window.calls.filter((c) => c[0] === cmd).map((c) => c[1]),
      cmd,
    );
  // The bindings the shell was last told to register.
  const bound = async () =>
    (await calls("hotkeys_set"))
      .at(-1)
      ?.list.map((b) => b.action + " " + b.key);
  const background = (m) =>
    page.frameLocator(`iframe.web-view.background[title="${m.name}"]`);
  const view = page.frameLocator("iframe.web-view:not(.background)");
  const info = async (frame) =>
    JSON.parse((await frame.locator("#info").textContent()) || "null");
  async function install(m, check) {
    await click("插件中心");
    await page.getByLabel("导入插件").setInputFiles(file(m));
    if (check)
      await check().catch(async (e) => {
        console.log(await page.getByRole("dialog").innerText());
        throw e;
      });
    await click(confirmInstall);
    await page.getByRole("dialog").waitFor({ state: "detached" });
  }
  async function details(m) {
    await click("插件中心");
    await click("详情 · " + m.name);
  }
  // One action's row in the hotkey settings: key, then the note if any.
  const row = async (title, key, note) => {
    const li = page.locator(".hotkeys li").filter({
      has: page.getByText(title, { exact: true }),
    });
    if (key) await li.getByText(key, { exact: true }).waitFor();
    if (note) await li.locator("small").getByText(note).waitFor();
    else await li.locator("small").waitFor({ state: "detached" });
  };
  return {
    page,
    row,
    click,
    calls,
    bound,
    background,
    view,
    info,
    install,
    details,
  };
}

try {
  const mac = await client("macos");
  const { page } = mac;
  // 安装确认框按平台写出按键和动作
  await mac.install(timer, async () => {
    await page.getByText("开始/暂停 ⌥⌘P").waitFor();
    await page.getByText("跳过 ⌃⌥S").waitFor();
  });
  // 后台实例运行，标明 background，设备标识为 128 位随机值
  await mac
    .background(timer)
    .locator("#info")
    .getByText("background")
    .waitFor({ state: "attached" });
  const bg = await mac.info(mac.background(timer));
  assert.equal(bg.background, true);
  assert.match(bg.device, /^[A-Za-z0-9_-]{22}$/);
  await page.waitForFunction(() => window.listeners["plugin-hotkey"]);
  assert.deepEqual(await mac.bound(), ["toggle Mod+Alt+P", "skip Ctrl+Alt+S"]);
  assert.equal(
    (await mac.calls("hotkeys_set")).at(-1).list[0].plugin,
    keyOf(timer),
  );

  // 按下快捷键：只有对应插件的后台实例收到动作名，并显示结果通知
  await page.evaluate((k) => window.press(k, "toggle"), keyOf(timer));
  await mac
    .background(timer)
    .locator("#keys")
    .getByText("toggle")
    .waitFor({ state: "attached" });
  await page.waitForFunction(() =>
    window.calls.some((c) => c[0] === "notify_schedule"),
  );
  const shown = (await mac.calls("notify_schedule"))[0].item;
  assert.equal(shown.plugin, keyOf(timer));
  assert.equal(shown.name, timer.name, "the system shows the plugin's name");
  assert.equal(shown.title, "收到 toggle");

  // 打开页面后两个实例并存，设备标识相同；页面可以预约和取消通知
  await mac.click(timer.name);
  await mac.view.locator("#info").getByText("device").waitFor();
  const pageInfo = await mac.info(mac.view);
  assert.equal(pageInfo.background, false);
  assert.equal(pageInfo.device, bg.device);
  assert.equal(await page.locator("iframe.web-view.background").count(), 1);
  await mac.view.getByRole("button", { name: "预约" }).click();
  await mac.view.getByText("已预约").waitFor();
  const booked = (await mac.calls("notify_schedule")).at(-1).item;
  assert.equal(booked.id, "end");
  assert.equal(booked.body, "休息 5 分钟");
  assert.ok(booked.at > Date.now());
  await mac.view.getByRole("button", { name: "取消" }).click();
  await mac.view.getByText("已取消").waitFor();
  assert.deepEqual((await mac.calls("notify_cancel")).at(-1), {
    plugin: keyOf(timer),
    id: "end",
  });
  // 页面实例收不到快捷键
  assert.equal(await mac.view.locator("#keys").textContent(), "");

  // 第二个插件用同一按键：后装的显示已被占用，设备标识不同
  await mac.install(second);
  await mac
    .background(second)
    .locator("#info")
    .getByText("device")
    .waitFor({ state: "attached" });
  assert.notEqual((await mac.info(mac.background(second))).device, bg.device);
  assert.deepEqual(await mac.bound(), ["toggle Mod+Alt+P", "skip Ctrl+Alt+S"]);
  await mac.details(second);
  await mac.row("开始", "⌥⌘P", "已被占用");
  await mac.click("关闭详情");

  // 外壳报告被占用：该动作显示已被占用，其他动作照常
  await page.evaluate(() => window.busy.push("Ctrl+Alt+S"));
  await mac.details(timer);
  await mac.row("开始/暂停", "⌥⌘P");
  // 录制新按键后立即生效
  await mac.click("修改按键 · 开始/暂停");
  await page.keyboard.press("Control+Shift+Digit9");
  await mac.row("开始/暂停", "⌃⇧9");
  assert.deepEqual(await mac.bound(), [
    "toggle Ctrl+Shift+9",
    "skip Ctrl+Alt+S",
    "go Mod+Alt+P",
  ]);
  await mac.row("跳过", "⌃⌥S", "已被占用");
  if (process.env.SHOTS) {
    await page.screenshot({ path: process.env.SHOTS + "/hotkeys-wide.png" });
    await page.setViewportSize({ width: 360, height: 760 });
    await page
      .getByRole("heading", { name: "快捷键" })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOTS + "/hotkeys-narrow.png" });
    await page.setViewportSize({ width: 1000, height: 760 });
  }
  // 没有修饰键的按键不接受
  await mac.click("修改按键 · 跳过");
  await page.keyboard.press("KeyQ");
  await page.getByText("须包含 ⌃、⌥ 或 ⌘").waitFor();
  await page.keyboard.press("Escape");
  // 停用单个动作，其他动作不受影响
  await mac.click("停用 · 跳过");
  await mac.row("跳过", "", "已停用");
  assert.deepEqual(await mac.bound(), ["toggle Ctrl+Shift+9", "go Mod+Alt+P"]);
  // 重启后保持
  await page.reload();
  await page.locator("header.bar h1").waitFor();
  await page.waitForFunction(() =>
    window.calls.some((c) => c[0] === "hotkeys_set" && c[1].list.length),
  );
  assert.deepEqual(await mac.bound(), ["toggle Ctrl+Shift+9", "go Mod+Alt+P"]);
  // 恢复默认
  await mac.details(timer);
  await mac.click("启用 · 跳过");
  await mac.click("恢复默认 · 开始/暂停");
  await mac.row("开始/暂停", "⌥⌘P");
  assert.deepEqual(await mac.bound(), ["toggle Mod+Alt+P", "skip Ctrl+Alt+S"]);

  // 停用插件：后台实例停止，预约全部取消，快捷键注销
  await page.evaluate(() => (window.calls = []));
  await page.getByRole("button", { name: "停用", exact: true }).click();
  await page.waitForFunction(() =>
    window.calls.some((c) => c[0] === "notify_clear"),
  );
  assert.deepEqual(await mac.calls("notify_clear"), [{ plugin: keyOf(timer) }]);
  assert.equal(
    await page.locator(`iframe.background[title="${timer.name}"]`).count(),
    0,
  );
  assert.deepEqual(await mac.bound(), ["go Mod+Alt+P"]);
  await mac.click("关闭详情");

  // 收回权限同样停止
  await mac.details(second);
  await mac.click("收回权限 · " + second.name);
  await page.waitForFunction(
    () => window.calls.filter((c) => c[0] === "notify_clear").length === 2,
  );
  assert.equal(await page.locator("iframe.web-view.background").count(), 0);
  assert.deepEqual(await mac.bound(), []);
  await mac.click("关闭详情");

  // 卸载重装后设备标识不变
  await mac.details(timer);
  await mac.click("卸载 · " + timer.name);
  await mac.click("卸载");
  await mac.install(timer);
  await mac
    .background(timer)
    .locator("#info")
    .getByText("device")
    .waitFor({ state: "attached" });
  assert.equal((await mac.info(mac.background(timer))).device, bg.device);

  // 没有 background 权限：没有后台实例，不能预约通知
  await mac.install(plain);
  await mac.click(plain.name);
  await mac.view.locator("#info").getByText("device").waitFor();
  assert.equal(
    await page.locator(`iframe.background[title="${plain.name}"]`).count(),
    0,
  );
  await mac.view.getByRole("button", { name: "预约" }).click();
  await mac.view.getByText("错误 未授权").waitFor();
  await page.close();

  // 加载出错：详情显示错误，1 分钟后重试一次，之后保持停止
  const fail = await client("linux", { clock: true });
  await fail.install(broken);
  await fail.details(broken);
  await fail.page.getByText(/后台运行失败.*坏了/).waitFor();
  assert.equal(await fail.page.evaluate(() => window.mounted), 1);
  await fail.page.clock.fastForward(61000);
  await fail.page.waitForFunction(() => window.mounted === 2);
  await fail.page.getByText(/后台运行失败.*坏了/).waitFor();
  await fail.page.clock.fastForward(120000);
  await fail.page.waitForTimeout(300);
  assert.equal(await fail.page.evaluate(() => window.mounted), 2);
  await fail.page.close();

  // Wayland：快捷键不注册，详情说明原因
  const way = await client("linux");
  await way.page.evaluate(() => (window.wayland = true));
  await way.install(timer, () =>
    way.page.getByText("开始/暂停 Ctrl+Alt+P").waitFor(),
  );
  await way.details(timer);
  await way.page.getByText("当前桌面环境不支持全局快捷键").waitFor();
  await way.page.close();

  // 原生插件：动作交给本机程序，没有后台实例
  const own = await client("macos", { trusted: true });
  await own.install(timer);
  await own.install(native, async () => {
    await own.page.getByText("区域截图 ⌃⌥A").waitFor();
    await own.page.getByText("长截图 ⌃⌥S").waitFor();
  });
  assert.equal(
    await own.page.locator(`iframe.background[title="${native.name}"]`).count(),
    0,
  );
  // 与计时插件冲突的按键不注册，其他动作照常
  assert.deepEqual(await own.bound(), [
    "toggle Mod+Alt+P",
    "skip Ctrl+Alt+S",
    "region Ctrl+Alt+A",
  ]);
  await own.page.evaluate((k) => window.press(k, "region"), keyOf(native));
  await own.page.waitForFunction(() =>
    window.calls.some((c) => c[0] === "plugin_local"),
  );
  assert.deepEqual(await own.calls("plugin_local"), [
    {
      id: native.id,
      method: "POST",
      path: "hotkey",
      kind: "application/json",
      body: '{"action":"region"}',
    },
  ]);
  // 别的插件的动作不会送到它的程序
  await own.page.evaluate((k) => window.press(k, "toggle"), keyOf(timer));
  await own.page.waitForTimeout(100);
  assert.equal((await own.calls("plugin_local")).length, 1);
  // 程序未运行：提示一次，恢复后不补发
  await own.page.evaluate(() => (window.starting = true));
  await own.page.evaluate((k) => window.press(k, "region"), keyOf(native));
  await own.page.waitForFunction(() =>
    window.calls.some(
      (c) => c[0] === "notify_schedule" && c[1].item.title === "插件尚未就绪",
    ),
  );
  await own.page.evaluate(() => (window.starting = false));
  await own.page.waitForTimeout(200);
  assert.equal((await own.calls("plugin_local")).length, 2);
  // 插件页读到自己当前的按键，在原处改键：按键由宿主接收，没有弹窗
  await own.click(native.name);
  const view = own.page.frameLocator("iframe.web-view:not(.background)");
  const keys = (text) => view.getByText(text, { exact: true }).waitFor();
  const press = (name) => view.getByRole("button", { name }).click();
  const recording = () =>
    own.page.locator(".hotkey-recorder:focus").waitFor({ state: "attached" });
  await keys("region ⌃⌥A ok, long ⌃⌥S busy");
  // 同步数据的权限也给了它的页面；这个空间本身不支持
  await keys("此空间不支持同步数据");
  await press("改长截图");
  await recording();
  assert.equal(await own.page.getByRole("dialog").count(), 0);
  await own.page.keyboard.press("KeyQ");
  await keys("须包含 ⌃、⌥ 或 ⌘");
  await own.page.keyboard.press("Control+Alt+KeyL");
  await keys("region ⌃⌥A ok, long ⌃⌥L ok 已改");
  await keys("完成");
  assert.ok((await own.bound()).includes("long Ctrl+Alt+L"));
  assert.equal(await view.locator("#typed").textContent(), "");
  // 录完键盘交还页面
  await own.page.keyboard.press("KeyZ");
  await keys("KeyZ");
  // 录入时页面失去键盘，这时的修改被拒绝，区域截图没有被停用
  await view
    .locator('#synced[data-blur="请在插件页面中操作"]')
    .waitFor({ state: "attached" });
  // Esc 或点别处取消，按键不变
  for (const stop of [
    () => own.page.keyboard.press("Escape"),
    () => view.getByText("截图页").click(),
  ]) {
    await press("改长截图");
    await recording();
    await keys("录入中");
    await stop();
    await keys("完成");
    await keys("region ⌃⌥A ok, long ⌃⌥L ok 已改");
    assert.equal(await own.page.locator(".hotkey-recorder").count(), 0);
  }
  // 不能改别的插件的动作
  await press("改别的");
  await keys("参数无效");
  await press("停用长截图");
  await keys("region ⌃⌥A ok, long null off");
  assert.ok(!(await own.bound()).some((b) => b.startsWith("long")));
  await press("改长截图");
  await keys("参数无效");
  await press("恢复长截图");
  await keys("region ⌃⌥A ok, long ⌃⌥S busy");
  await own.details(native);
  await own.row("长截图", "⌃⌥S", "已被占用");
  await own.click("修改按键 · 长截图");
  await own.page.keyboard.press("Control+Alt+KeyL");
  await own.row("长截图", "⌃⌥L");
  assert.deepEqual(await own.bound(), [
    "toggle Mod+Alt+P",
    "skip Ctrl+Alt+S",
    "region Ctrl+Alt+A",
    "long Ctrl+Alt+L",
  ]);
  if (process.env.SHOTS)
    for (const [name, width] of [
      ["wide", 1100],
      ["narrow", 360],
    ]) {
      await own.page.setViewportSize({ width, height: 800 });
      await own.page.screenshot({
        path: `${process.env.SHOTS}/native-hotkeys-${name}.png`,
      });
    }
  await own.page.setViewportSize({ width: 1000, height: 760 });
  // 原生插件的通知授权随安装列表交给设备程序，收回后更新
  const mail = {
    ...native,
    id: "org.example.mail",
    name: "邮箱测试",
    icon: "mail",
    permissions: ["notifications"],
    hotkeys: undefined,
  };
  const notify = async () =>
    (await own.calls("plugins_space")).at(-1).plugins.map((p) => !!p.notify);
  await own.click("关闭详情");
  await own.install(mail, () =>
    own.page.getByText("显示和预约系统通知").waitFor(),
  );
  await own.page.waitForFunction(
    () =>
      window.calls.filter((c) => c[0] === "plugins_space").at(-1)[1].plugins
        .length === 2,
  );
  assert.deepEqual(await notify(), [false, true]);
  await own.details(mail);
  await own.click("收回权限 · " + mail.name);
  await own.page.waitForFunction(
    () =>
      !window.calls.filter((c) => c[0] === "plugins_space").at(-1)[1].plugins[1]
        .notify,
  );
  await own.click("关闭详情");
  await own.details(native);
  // 停用后注销
  await own.page.getByRole("button", { name: "停用", exact: true }).click();
  await own.page.waitForFunction(
    () =>
      window.calls.filter((c) => c[0] === "hotkeys_set").at(-1)[1].list
        .length === 2,
  );
  await own.page.close();

  // Android：不运行后台实例，不注册快捷键，确认框说明只在电脑上生效
  const phone = await client("android");
  await phone.install(timer, () =>
    phone.page.getByText("只在电脑上生效").first().waitFor(),
  );
  await phone.click(timer.name);
  await phone.view.locator("#info").getByText("device").waitFor();
  assert.equal((await phone.info(phone.view)).background, false);
  assert.equal(
    await phone.page.locator("iframe.web-view.background").count(),
    0,
  );
  assert.deepEqual(await phone.calls("hotkeys_set"), []);
  await phone.view.getByRole("button", { name: "预约" }).click();
  await phone.view.getByText("错误 系统通知只在电脑上可用").waitFor();
  await phone.page.close();

  console.log("Plugin background passed");
} finally {
  await browser.close();
}
