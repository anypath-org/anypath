// A market that lists plugins without their packages: nothing is downloaded
// to look around, one package to install one plugin, and what the signed
// package says wins over the list (openspec/changes/plugin-index).
import { browserSlot, serveSpace } from "./test-space.mjs";
import { createHash, generateKeyPairSync } from "node:crypto";
import { pack } from "../packages/sdk-js/sign.mjs";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
const hash = (v) => createHash("sha256").update(v).digest("hex");
const make = (name, id, version, extra) => ({
  apiVersion: 1,
  view: "web",
  id: "org.example." + id,
  name,
  version,
  description: name + "的说明",
  permissions: [],
  html: `<!doctype html><html><head></head><body><p>${name} ${version} 就绪</p></body></html>`,
  ...extra,
});
let list = [],
  files = {},
  asked = [],
  hold;
// Lists a plugin; `claim` changes what the market says about it.
function offer(m, claim = {}, entry = {}) {
  const p = pack(m, key),
    body = JSON.stringify(p),
    path = `/packages/${m.id}-${m.version}.json`,
    { html, ...rest } = m;
  files[path] = body;
  list.push({
    manifest: { ...rest, ...claim },
    fingerprint: hash(Buffer.from(p.publisher, "base64")),
    url: path.slice(1),
    size: Buffer.byteLength(body),
    sha256: hash(body),
    ...entry,
  });
  return path;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1080, height: 780 },
  });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e));
  await serveSpace(p, "https://test.local");
  await p.route("https://plugins.anypath.org/**", async (r) => {
    const path = new URL(r.request().url()).pathname,
      headers = { "Access-Control-Allow-Origin": "*" };
    if (path === "/registry-v1.json") return r.fulfill({ json: list, headers });
    asked.push(path);
    await hold;
    return files[path]
      ? r.fulfill({ body: files[path], headers })
      : r.fulfill({ status: 404, headers });
  });

  const first = offer(
    make("记事", "note", "1.0.0", { permissions: ["storage"] }),
    { permissions: [] },
  );
  list.push(pack(make("旧式", "old", "1.0.0"), key));
  offer(make("改动", "changed", "1.0.0"), {}, { sha256: "0".repeat(64) });
  offer(make("错版", "wrong", "1.0.0"), { version: "1.5.0" });
  const lost = offer(make("丢失", "lost", "1.0.0"));
  offer(
    make("桌面", "desk", "1.0.0", { platforms: ["web", "linux", "windows"] }),
  );
  offer(make("大图", "large", "1.0.0"), {}, { size: 1_234_567 });
  offer(make("冒名", "other", "1.0.0"), {}, { fingerprint: "c".repeat(64) });
  list.push({ manifest: {}, url: "x" });
  const body = files[lost];
  delete files[lost];

  await p.goto("https://test.local/");
  const button = (name) => p.getByRole("button", { name, exact: true });
  await button("插件中心").first().click();
  const tab = (name) =>
    p.locator(".plugin-tabs").getByRole("button", { name, exact: true });
  await tab("发现").click();
  await p.getByText("已跳过 1 个无效包").waitFor();
  assert.equal(
    await p.locator(".plugin-cards > li", { hasText: "的说明" }).count(),
    8,
  );
  // Cards show the systems as logos, named for screen readers and on hover.
  const logos = (name) =>
    p
      .locator(".plugin-cards > li", { hasText: name + "的说明" })
      .locator(".plugin-platforms");
  const titles = (name) =>
    logos(name)
      .locator("span")
      .evaluateAll((l) => l.map((e) => e.title));
  assert.deepEqual(await titles("桌面"), ["Windows", "Linux", "浏览器"]);
  assert.deepEqual(await titles("记事"), [
    "Windows",
    "macOS",
    "Linux",
    "Android",
    "浏览器",
  ]);
  assert.equal(await logos("记事").getAttribute("aria-label"), "所有平台");
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  // The size is the one listed.
  const facts = (name) =>
    p
      .locator(".plugin-cards > li", { hasText: name + "的说明" })
      .locator(".plugin-head small")
      .innerText();
  assert.equal(await facts("记事"), "网页 · 1.0.0 · 1 KB");
  assert.equal(await facts("大图"), "网页 · 1.0.0 · 1.2 MB");
  // Looking around downloads nothing.
  await p.getByText("丢失的说明").click();
  await p.getByRole("dialog").getByText("org.example.lost").waitFor();
  await button("关闭详情").click();
  assert.deepEqual(asked, []);

  // The confirmation shows what the package asks for, not what the list says.
  let release;
  hold = new Promise((done) => (release = done));
  await button("安装 · 记事").click();
  await p.getByText("正在下载…").waitFor();
  assert(await button("安装 · 旧式").isDisabled());
  release();
  const confirm = p.locator(".plugin-confirm");
  await confirm
    .getByText("保存数据")
    .or(confirm.locator("li"))
    .first()
    .waitFor();
  assert.equal(await confirm.locator("li:not(.risk)").count(), 1);
  await confirm.getByRole("button", { name: "取消" }).click();
  await button("安装 · 记事").click();
  await confirm.getByRole("button", { name: "安装", exact: true }).click();
  await p
    .locator(".plugin-cards li", { hasText: "记事" })
    .getByText("已安装")
    .waitFor();
  assert.deepEqual(asked, [first]); // once, although asked for twice

  // Entries that contain their package still work.
  await button("安装 · 旧式").click();
  await confirm.getByRole("button", { name: "安装", exact: true }).click();
  await p
    .locator(".plugin-cards li", { hasText: "旧式" })
    .getByText("已安装")
    .waitFor();

  // What does not match is refused.
  for (const name of ["改动", "错版", "冒名"]) {
    await button("安装 · " + name).click();
    await p.getByRole("alert").filter({ hasText: "不符" }).waitFor();
    assert.equal(await confirm.count(), 0);
  }
  await button("安装 · 丢失").click();
  await p.getByRole("alert").filter({ hasText: "无法下载插件包" }).waitFor();
  // The details say so, too, and trying again works.
  await p.getByText("丢失的说明").click();
  await p
    .locator(".plugin-details")
    .getByRole("button", { name: "安装 · 丢失" })
    .click();
  await p.locator(".plugin-details").getByText("无法下载插件包").waitFor();
  files[lost] = body;
  await p
    .locator(".plugin-details")
    .getByRole("button", { name: "安装 · 丢失" })
    .click();
  await confirm.getByRole("button", { name: "安装", exact: true }).click();
  await confirm.waitFor({ state: "detached" });
  if (await button("关闭详情").count()) await button("关闭详情").click();
  await p
    .locator("nav")
    .getByRole("button", { name: "记事", exact: true })
    .click();
  await p
    .frameLocator("iframe.web-view")
    .getByText("记事 1.0.0 就绪")
    .waitFor();

  // Updates: only the plugins that have one are downloaded; one that fails
  // and one that asks for more than the list said stay behind.
  list = [];
  asked = [];
  const newer = offer(
    make("记事", "note", "1.1.0", { permissions: ["storage"] }),
  );
  const more = offer(
    make("旧式", "old", "1.1.0", { permissions: ["storage"] }),
    { permissions: [] },
  );
  const gone = offer(make("丢失", "lost", "1.1.0"));
  offer(make("改动", "changed", "1.0.0"));
  const later = files[gone];
  delete files[gone];
  await button("插件中心").first().click();
  await tab("已安装").click();
  await p.getByRole("button", { name: "检查更新" }).click();
  await p.getByText("3 个插件有新版本").waitFor();
  assert.deepEqual(asked, []);
  await button("全部更新").click();
  await p.getByText("已更新 1 个插件，1 个没有下载成功，请再试").waitFor();
  assert.deepEqual(asked.sort(), [gone, more, newer].sort());
  await p.getByText("2 个插件有新版本").waitFor();
  const versions = async () => {
    const s = await p.evaluate(
      (k) => JSON.parse(localStorage.getItem(k)),
      browserSlot,
    );
    return Object.fromEntries(
      s.plugins.map((q) => [
        q.current.manifest.id.slice(12),
        q.current.manifest.version,
      ]),
    );
  };
  const at = await versions();
  assert.deepEqual([at.note, at.old, at.lost], ["1.1.0", "1.0.0", "1.0.0"]);

  // The same by itself when the user switched that on.
  files[gone] = later;
  await p.getByLabel("插件设置").click();
  await p.getByLabel("自动更新已授权插件").check();
  await p.getByLabel("插件设置").click();
  await p.getByRole("button", { name: "检查更新" }).click();
  await p.getByText("检查完成 · 1 个可更新 · 自动更新 1 个插件").waitFor();
  assert.equal((await versions()).lost, "1.1.0");
  // The user can still accept what asks for more.
  await p.getByRole("button", { name: "升级 · 旧式" }).click();
  await confirm.getByText("新增", { exact: true }).waitFor();
  await confirm.getByRole("button", { name: "升级到 1.1.0" }).click();
  await p.getByText("有新版本").waitFor({ state: "detached" });
  while ((await versions()).old !== "1.1.0") await p.waitForTimeout(50);
  await p.reload();
  await button("插件中心").first().click();
  await p.getByText("检查完成 · 已是最新").waitFor();
  assert.deepEqual(errors, []);
  console.log("plugin index: ok");
} finally {
  await browser.close();
}
