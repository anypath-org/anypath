import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { gzipSync } from "node:zlib";
import { pack } from "./sign.mjs";
import {
  verify,
  install,
  permit,
  validate,
  listed,
  summary,
} from "../../web/src/platform/sdk.ts";
const key = () =>
  generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const k = key(),
  base = {
    apiVersion: 1,
    id: "org.example.demo",
    name: "测试",
    version: "1.0.0",
    description: "测试",
  },
  m = {
    ...base,
    view: "page",
    icon: "book",
    permissions: [],
    blocks: [{ type: "text", title: "标题", body: "正文" }],
  },
  tool = {
    ...base,
    id: "org.example.tool",
    permissions: ["storage"],
    view: "script",
    html: "<b>ok</b>",
    js: "anypath.render('ok')",
  };
// Every icon name the host draws is accepted; others are not.
for (const icon of [
  "cloud",
  "keys",
  "rocket",
  "camera",
  "mail",
  "terminal",
  "server",
])
  validate({ ...m, icon });
assert.throws(() => validate({ ...m, icon: "star" }));
// So is a drawing of the plugin's own: the data of one path, nothing else
// (openspec/changes/plugin-own-icons).
const drawing = "M4 2h16a2 2 0 0 1 2 2v4.5L-1.5,6z m1-1 .5.5";
for (const icon of [drawing, "M0 0" + "h1".repeat(1022)])
  validate({ ...m, icon });
for (const icon of [
  "",
  "M",
  "m4 2h16",
  'M4 2h16"/><script>',
  "M4 2 url(#a)",
  "M4 2\nh16",
  "M4 2 star",
  "M0 0" + "h1".repeat(1023),
  { path: drawing },
  [drawing],
])
  assert.throws(() => validate({ ...m, icon }), JSON.stringify(icon));
const first = pack(m, k),
  next = pack({ ...m, version: "1.0.1" }, k);
const one = install(await verify(first)),
  two = install(await verify(next), one);
assert.equal(two.current.manifest.version, "1.0.1");
assert.throws(() => install(one.current, two));
assert.throws(() => install(two.current, two));
const other = await verify(pack({ ...m, version: "1.0.2" }, key()));
assert.throws(() => install(other, two));
const stored = install(await verify(pack(tool, k)));
assert(permit(stored, "storage"));
assert(!permit({ ...stored, enabled: false }, "storage"));
assert(!permit({ ...stored, grants: [] }, "storage"));
assert(!permit(stored, "shortcuts.manage"));
await assert.rejects(verify({ ...first, payload: next.payload }));
for (const changes of [
  { view: "script" },
  { id: "__proto__" },
  { version: "-1" },
  { permissions: ["shell"] },
  { script: "unexpected" },
  { view: "note", permissions: ["storage"] },
  { view: "counter", permissions: ["storage"] },
  { view: "calculator", permissions: [], wasm: "AA==" },
]) {
  await assert.rejects(verify(pack({ ...m, ...changes }, k)));
}
// Summary views and their permissions were removed with the device and
// records features.
for (const [view, permission] of [
  ["records", "records.summary"],
  ["device", "device.summary"],
])
  await assert.rejects(
    verify(pack({ ...base, view, permissions: [permission] }, k)),
  );
console.log("SDK v1 signature, versions and permission tests passed");

const page = m;
assert.equal(
  (await verify(pack({ ...page, sidebar: false }, k))).manifest.sidebar,
  false,
);
await assert.rejects(verify(pack({ ...page, sidebar: "no" }, k)));
const legacyPage = pack({ ...page, apiVersion: 2 }, k);
const migrated = await verify(legacyPage);
assert.equal(migrated.manifest.apiVersion, 1);
assert.deepEqual(migrated.source, legacyPage);
for (const patch of [
  { permissions: ["storage"] },
  { blocks: [{ ...page.blocks[0], url: "/api/login" }] },
  { icon: "constructor" },
  { blocks: [] },
  // File and record blocks are gone.
  {
    blocks: [
      { type: "files", source: "cloud", actions: ["download"], empty: "暂无" },
    ],
    permissions: ["cloud.read", "download.start"],
  },
  {
    blocks: [{ type: "records", limit: 10, empty: "暂无" }],
    permissions: ["records.read"],
  },
  { id: "org.anypath.business.cloud" },
  { id: "org.anypath.business.other" },
  {
    blocks: [{ type: "shortcuts", from: "Ctrl+Alt+A", to: "Win+Shift+S" }],
    permissions: ["shortcuts.manage"],
  },
])
  await assert.rejects(verify(pack({ ...page, ...patch }, k)));
console.log("API 1 component, capability and publisher validation passed");

const { readFileSync } = await import("node:fs");
const catalog = JSON.parse(
  readFileSync(
    new URL("../../web/src/platform/business.json", import.meta.url),
  ),
);
const businessList = await Promise.all(catalog.map(verify));
// Only key remapping is still bundled; the other official plugins were
// withdrawn for redesign and their packages no longer verify.
assert.deepEqual(
  businessList.map((p) => p.manifest.id),
  ["org.anypath.business.shortcuts"],
);
for (const id of ["org.anypath.device", "org.anypath.digest"])
  await assert.rejects(verify(pack({ ...m, id }, k)), /已下架/);
for (const item of businessList) {
  assert.equal(item.manifest.apiVersion, 1);
  assert.equal(
    JSON.parse(Buffer.from(item.source.payload, "base64")).apiVersion,
    1,
  );
  await assert.rejects(verify(pack(item.manifest, k)), /发布者/);
}
console.log("Bundled package verified, withdrawn plugins rejected");

const matrix = {
  ...m,
  platforms: ["android", "windows"],
  architectures: ["arm64"],
  engines: { anypath: ">=1.0.6 <3.0.0" },
  changelog: "修复显示",
};
const compatible = await verify(pack(matrix, k));
const { incompatibility, latest, safeUpgrade } =
  await import("../../web/src/platform/sdk.ts");
const target = { platform: "android", arch: "arm64", version: "1.0.6" };
assert.equal(incompatibility(compatible.manifest, target), "");
for (const patch of [
  { platform: "web" },
  { arch: "x64" },
  { version: "1.0.5" },
  { version: "3.0.0" },
])
  assert(incompatibility(matrix, { ...target, ...patch }));
for (const patch of [
  { platforms: [] },
  { architectures: ["arm"] },
  { engines: { anypath: "invalid" } },
  { platforms: ["android", "android"] },
])
  await assert.rejects(verify(pack({ ...matrix, ...patch }, k)));
const future = await verify(
  pack({ ...matrix, version: "4.0.0", engines: { anypath: ">=2.0.0" } }, k),
);
assert.equal(
  latest([future, other, two.current, compatible], target, one)[0],
  two.current,
);
const nextTool = await verify(pack({ ...tool, version: "1.0.1" }, k));
assert.equal(safeUpgrade(stored, nextTool), true);
assert.equal(safeUpgrade({ ...stored, grants: [] }, nextTool), false);
assert.equal(install(two.current, { ...one, data: "升级前" }).data, "升级前");

const script = {
  ...base,
  permissions: ["storage"],
  view: "script",
  html: '<button data-action="go">运行</button>',
  css: ".title {color: #007b70}",
  js: 'anypath.on("go",()=>anypath.render("ok"))',
  engines: { anypath: ">=1.0.7" },
};
assert.equal((await verify(pack(script, k))).manifest.view, "script");
for (const patch of [
  { js: "" },
  { js: "x".repeat(50000) },
  { apiVersion: 2 },
  { permissions: ["shortcuts.manage"] },
  { permissions: ["storage", "storage"] },
  { permissions: ["files.open"] },
  { permissions: ["__proto__"] },
  { view: "note" },
  { wasm: "AA==" },
  { url: "external" },
]) {
  await assert.rejects(verify(pack({ ...script, ...patch }, k)));
}

// Web views carry a whole document. The host trusts it with its own UI and
// the network, never with remote code or other host permissions.
const web = {
  ...base,
  permissions: ["storage"],
  view: "web",
  html: "<!doctype html><title>x</title><script>document.title='ok'</script>",
  engines: { anypath: ">=1.0.10" },
};
const signedWeb = await verify(pack(web, k));
assert.equal(signedWeb.manifest.view, "web");
assert.equal(
  (await verify(pack({ ...web, icon: "chart", permissions: [] }, k))).manifest
    .view,
  "web",
);
await verify(pack({ ...web, icon: drawing }, k));
await assert.rejects(verify(pack({ ...web, icon: drawing + "<" }, k)));
// Larger than any other view may be, up to 512 KiB of markup.
await verify(pack({ ...web, html: web.html + "x".repeat(300000) }, k));
for (const patch of [
  { html: "" },
  { html: "x".repeat(524289) },
  { html: '<script src="https://cdn.example/a.js"></script>' },
  { html: "<SCRIPT\n SRC = a.js></SCRIPT>" },
  { permissions: ["shortcuts.manage"] },
  { permissions: ["network"] },
  { icon: "star" },
  { js: "1" },
  { blocks: [] },
])
  await assert.rejects(verify(pack({ ...web, ...patch }, k)));
// Other views keep their 48 KiB package limit.
await assert.rejects(
  verify(pack({ ...script, description: "x".repeat(60000) }, k)),
);
assert.equal(safeUpgrade(install(signedWeb), signedWeb), true);

// The build tool turns a web view directory into one self-contained document.
{
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, readFileSync, writeFileSync, cpSync } =
    await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "anypath-sdk-"));
  const build = (from, to) =>
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", "packages/sdk-js/build.mjs", from, to],
      { stdio: "pipe" },
    );
  build("examples/web-tool", join(dir, "ok.json"));
  const built = JSON.parse(readFileSync(join(dir, "ok.json"), "utf8"));
  assert.equal((await verify(pack(built, k))).manifest.view, "web");
  assert.match(built.html, /<style>[^<]*color-scheme/);
  assert.match(built.html, /<script>[^<]*anypath\.ready/);
  assert.doesNotMatch(built.html, /main\.js|style\.css/);
  const bad = (name, html, extra = {}) => {
    const d = join(dir, name);
    cpSync("examples/web-tool", d, { recursive: true });
    writeFileSync(join(d, "index.html"), html);
    for (const [f, text] of Object.entries(extra))
      writeFileSync(join(d, f), text);
    assert.throws(() => build(d, join(dir, name + ".json")), name);
  };
  bad(
    "remote",
    '<!doctype html><script src="https://cdn.example/a.js"></script>',
  );
  bad("escape", '<!doctype html><script src="../../package.json"></script>');
  bad("module", '<!doctype html><script type="module" src="main.js"></script>');
  bad("closing", '<!doctype html><script src="x.js"></script>', {
    "x.js": 'document.write("</script>")',
  });
  const d = join(dir, "image");
  cpSync("examples/web-tool", d, { recursive: true });
  writeFileSync(
    join(d, "dot.svg"),
    "<svg xmlns='http://www.w3.org/2000/svg'/>",
  );
  writeFileSync(
    join(d, "index.html"),
    '<!doctype html><img src="dot.svg"><img src="https://example.org/a.png">',
  );
  build(d, join(dir, "image.json"));
  const { html } = JSON.parse(readFileSync(join(dir, "image.json"), "utf8"));
  assert.match(html, /src="data:image\/svg\+xml;base64,/);
  assert.match(html, /src="https:\/\/example\.org\/a\.png"/);
}

// Synced data, background runs, notifications and global hotkeys
// (openspec/changes/pomodoro-plugin).
{
  const timer = {
    ...base,
    id: "org.example.timer",
    view: "web",
    icon: "timer",
    html: "<!doctype html><p>计时</p>",
    permissions: ["sync", "background", "notifications", "hotkeys"],
    hotkeys: [
      { id: "toggle", title: "开始/暂停", key: "Ctrl+Alt+P" },
      { id: "skip", title: "跳过", key: "Mod+Shift+F9" },
    ],
  };
  validate(timer);
  for (const k of ["sync", "secret", "background", "notifications"])
    validate({ ...timer, permissions: [k], hotkeys: undefined });
  const rejects = (name, change) =>
    assert.throws(() => validate({ ...timer, ...change }), name);
  // The field and the hotkeys and background permissions come together.
  rejects("field without permission", {
    permissions: ["sync", "background"],
  });
  rejects("permission without field", { hotkeys: undefined });
  rejects("hotkeys without background", {
    permissions: ["sync", "hotkeys"],
  });
  rejects("empty list", { hotkeys: [] });
  const key = (k) => ({ hotkeys: [{ id: "toggle", title: "开始", key: k }] });
  for (const k of [
    "P",
    "Shift+P",
    "Ctrl+Alt",
    "Ctrl+Alt+PP",
    "Ctrl+Ctrl+P",
    "Win+P",
    "Ctrl+F13",
    "ctrl+alt+p",
    "Ctrl+Alt+P+Q",
  ])
    rejects("key " + k, key(k));
  for (const k of ["Ctrl+P", "Alt+9", "Mod+F12", "Ctrl+Alt+Shift+Mod+K"])
    validate({ ...timer, ...key(k) });
  rejects("duplicate id", {
    hotkeys: [
      { id: "toggle", title: "一", key: "Ctrl+Alt+P" },
      { id: "toggle", title: "二", key: "Ctrl+Alt+O" },
    ],
  });
  rejects("bad id", {
    hotkeys: [{ id: "Toggle", title: "一", key: "Ctrl+Alt+P" }],
  });
  rejects("long title", {
    hotkeys: [{ id: "toggle", title: "长".repeat(25), key: "Ctrl+Alt+P" }],
  });
  rejects("extra field", {
    hotkeys: [{ id: "toggle", title: "一", key: "Ctrl+Alt+P", when: "x" }],
  });
  rejects("nine actions", {
    hotkeys: Array.from({ length: 9 }, (_, i) => ({
      id: "a" + i,
      title: "动作",
      key: "Ctrl+Alt+" + i,
    })),
  });
  // Only web views take the new permissions.
  assert.throws(() => validate({ ...tool, permissions: ["storage", "sync"] }));
  // A new action is a new permission on upgrade.
  const signed = await verify(pack(timer, k));
  const more = await verify(
    pack(
      {
        ...timer,
        version: "1.0.1",
        hotkeys: [
          ...timer.hotkeys,
          { id: "reset", title: "重置", key: "Ctrl+Alt+R" },
        ],
      },
      k,
    ),
  );
  const same = await verify(pack({ ...timer, version: "1.0.2" }, k));
  assert.equal(safeUpgrade(install(signed), same), true);
  assert.equal(safeUpgrade(install(signed), more), false);
}

// Hotkeys of a native plugin go to its program, without the background
// permission (openspec/changes/screenshot-plugin).
{
  const shot = {
    ...base,
    id: "org.example.shot",
    view: "native",
    icon: "camera",
    html: "<!doctype html><p>截图</p>",
    permissions: ["hotkeys"],
    hotkeys: [{ id: "region", title: "区域截图", key: "Ctrl+Alt+A" }],
    programs: {
      "windows-x64": {
        url: "https://releases.anypath.org/plugins/org.example.shot/1.0.0/windows-x64.exe",
        size: 1,
        sha256: "0".repeat(64),
      },
    },
  };
  validate(shot);
  // Its program may ask for notifications (openspec/changes/mail-plugin),
  // without the background instance the other page permissions need.
  validate({ ...shot, permissions: ["notifications"], hotkeys: undefined });
  // Its page may keep synced data (openspec/changes/clouds-plugin).
  validate({ ...shot, permissions: ["sync"], hotkeys: undefined });
  // And have it encrypted by the host (openspec/changes/sync-key).
  validate({ ...shot, permissions: ["sync", "secret"], hotkeys: undefined });
  assert.throws(() =>
    validate({ ...shot, permissions: ["background"], hotkeys: undefined }),
  );
  for (const change of [
    { permissions: [] },
    { hotkeys: undefined },
    { hotkeys: [] },
    { permissions: ["hotkeys", "background"] },
    { hotkeys: [{ id: "region", title: "区域截图", key: "A" }] },
  ])
    assert.throws(
      () => validate({ ...shot, ...change }),
      JSON.stringify(change),
    );
}

// Large pages travel compressed, so that the catalog all clients download
// stays small (openspec/changes/terminal-plugin).
{
  const web = { ...base, id: "org.example.big", view: "web", permissions: [] };
  const page = (n) =>
    "<!doctype html><p>大</p><script>" + "x".repeat(n) + "</script>";
  const sent = (p) => JSON.parse(Buffer.from(p.payload, "base64"));
  const signer = key();
  const small = pack({ ...web, html: page(1000) }, signer);
  assert.equal(sent(small).htmlGzip, undefined);
  const big = pack({ ...web, html: page(300_000) }, signer);
  assert.equal(sent(big).html, undefined);
  assert(big.payload.length < 5000);
  const { manifest } = await verify(big);
  assert.equal(manifest.html, page(300_000));
  assert(!("htmlGzip" in manifest));
  // Neither endless nor broken data, and no second page beside it.
  const zip = (s) => gzipSync(s).toString("base64");
  for (const change of [
    { htmlGzip: zip(page(600_000)) },
    { htmlGzip: zip(Buffer.alloc(50 << 20)) },
    { htmlGzip: zip(Buffer.from([0xff, 0xfe])) },
    { htmlGzip: "AAAA" },
    { htmlGzip: zip(page(10)).slice(0, 40) },
    { htmlGzip: 1 },
    { html: page(1), htmlGzip: zip(page(1)) },
  ])
    await assert.rejects(() => verify(pack({ ...web, ...change }, signer)));
}

// The market tells about a package without its code, and is checked like the
// package itself (openspec plugin-index).
{
  const at = "https://market.test/registry-v1.json";
  const entry = (manifest, change) => ({
    manifest: summary(manifest),
    fingerprint: "a".repeat(64),
    url: "packages/x.json",
    size: 100,
    sha256: "b".repeat(64),
    ...change,
  });
  const web = {
    ...base,
    id: "org.example.brief",
    view: "web",
    permissions: ["storage"],
    html: "<p>代码</p>",
    changelog: "更新",
  };
  assert.deepEqual(Object.keys(summary({ ...web, htmlGzip: "x" })).sort(), [
    "apiVersion",
    "changelog",
    "description",
    "id",
    "name",
    "permissions",
    "version",
    "view",
  ]);
  const offer = listed(entry(web), at);
  assert.equal(offer.remote.url, "https://market.test/packages/x.json");
  assert.equal(offer.source, undefined);
  assert.equal(offer.manifest.changelog, "更新");
  assert(!offer.manifest.html.includes("代码"));
  for (const item of [m, tool]) listed(entry(item), at);
  const native = {
    ...web,
    view: "native",
    programs: {
      "linux-x64": {
        url: "https://releases.anypath.org/plugins/x",
        size: 1,
        sha256: "0".repeat(64),
      },
    },
  };
  assert.throws(() => listed(entry(native), at), /官方发布者/);
  listed(
    entry(native, {
      fingerprint:
        "fd499c34a579c7d804982c828b335f8e33a7859587d34ad2dc21ce800910344e",
    }),
    at,
  );
  assert.throws(
    () => listed(entry({ ...web, id: "org.anypath.business.x" }), at),
    /发布者/,
  );
  assert.throws(
    () => listed(entry({ ...web, id: "org.anypath.device" }), at),
    /已下架/,
  );
  for (const bad of [
    null,
    entry(web, { manifest: web }),
    entry(web, { manifest: null }),
    entry(web, { extra: 1 }),
    entry(web, { fingerprint: "a" }),
    entry(web, { sha256: "B".repeat(64) }),
    entry(web, { size: 3_000_001 }),
    entry(web, { size: 0 }),
    entry(web, { url: "http://market.test/x" }),
    entry(web, { url: "https://a:b@market.test/x" }),
    entry(web, { url: "javascript:alert(1)" }),
    entry(web, { url: 1 }),
    entry({ ...web, permissions: ["everything"] }),
    entry({ ...web, version: "1" }),
  ])
    assert.throws(() => listed(bad, at));
}

// A short line for the plugin center, in the plugin's words or its first
// sentence (openspec/changes/plugin-center-layout).
{
  const { brief, speak } = await import("../../web/src/platform/sdk.ts");
  const said = async (patch) =>
    brief((await verify(pack({ ...page, ...patch }, k))).manifest);
  assert.equal(await said({ summary: "一句话" }), "一句话");
  for (const [description, first] of [
    ["查价格：官方价和报价。收藏同步。", "查价格"],
    ["换算货币。断网也能用。", "换算货币"],
    ["Runs v1.2 tools. Offline too.", "Runs v1.2 tools"],
    ["没有标点", "没有标点"],
    ["。", "。"],
  ])
    assert.equal(await said({ description }), first);
  for (const summary of ["", " ", 1, null, "长".repeat(41), "两\n行"])
    await assert.rejects(verify(pack({ ...page, summary }, k)));
  const en = (words) => ({ summary: "一句话", locales: { en: words } });
  await assert.rejects(
    verify(pack({ ...page, ...en({ summary: "x".repeat(61) }) }, k)),
  );
  speak("en");
  assert.equal(await said(en({ summary: "One line" })), "One line");
  assert.equal(await said(en({ description: "It works. Well." })), "It works");
  assert.equal(await said(en({ name: "Name" })), "一句话");
  speak("");
  console.log("Short descriptions passed");
}
