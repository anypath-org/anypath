// Screenshots for the README files, in English and Chinese: a desktop client
// with made-up devices, servers and files. The plugins come from the live
// market; their programs are built from the plugins repository next to this
// one and run here. Build web/dist first, then run at the root (needs Go):
//   node --experimental-strip-types web/screenshots.mjs
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { chromium } from "playwright";
import { en } from "./src/en.ts";
import { nativeOrigin, spaceInfo } from "./test-space.mjs";

const plugins = resolve(process.env.PLUGINS || "../plugins");
const work = mkdtempSync(join(tmpdir(), "screenshots-"));
const children = [];
process.on("exit", () => {
  for (const c of children) c.kill();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});
const build = (name, ...args) =>
  execFileSync("go", ["build", ...args], { cwd: join(plugins, name) });
const firstLine = (child) =>
  new Promise((done) =>
    createInterface({ input: child.stdout }).once("line", done),
  );
build("files-service", "-o", join(work, "files"), ".");
build("terminal-service", "-o", join(work, "terminal"), ".");
build("clouds-service", "-tags", "fake", "-o", join(work, "clouds"), ".");
build("clouds-service", "-o", join(work, "cloud"), "./testdata/server");

// Starts a plugin's program as the device program does.
async function start(name, home, { before = [], ...env } = {}) {
  const data = join(home, name + "-data");
  mkdirSync(data, { recursive: true });
  const token = randomBytes(16).toString("hex");
  const all = {
    PATH: process.env.PATH,
    HOME: home,
    LANG: "C.UTF-8",
    ANYPATH_DATA: data,
    ANYPATH_TOKEN: token,
    ANYPATH_LISTEN: "127.0.0.1:0",
    ...env,
  };
  for (const args of before) execFileSync(join(work, name), args, { env: all });
  const child = spawn(join(work, name), [], {
    cwd: home,
    env: all,
    stdio: ["ignore", "pipe", "inherit"],
  });
  children.push(child);
  const address = await firstLine(child);
  return (path, init = {}) =>
    fetch(`http://${address}/${path}`, {
      ...init,
      headers: { ...init.headers, "X-AnyPath-Token": token },
    });
}

// Fake servers: `ssh` opens a local shell with these commands.
const shell = String.raw`
PS1='\[\e[32m\]me@HOST\[\e[0m\]:\[\e[34m\]~/web\[\e[0m\]$ '
docker() {
  printf '%-8s %-18s %-21s %s\n' NAME IMAGE STATUS PORTS
  printf '%-8s %-18s \e[32m%-21s\e[0m %s\n' \
    web nginx:1.29 'Up 12 days (healthy)' 443 \
    api example/api:2.4 'Up 12 days (healthy)' 8080 \
    db postgres:18 'Up 12 days (healthy)' 5432 \
    photos example/photos:1.9 'Up 3 hours' 2283
}
git() {
  printf '\e[33m%s\e[0m %s\n' 9f3c1ab 'Cache album thumbnails' 41d07e2 'Upgrade to PostgreSQL 18' \
    c08be55 'Retry uploads after a lost connection' 7a1194d 'Add health checks'
}
tail() {
  for i in 1 2 3 4 5 6 7 8 9; do
    printf '\e[90m09:4%s:1%s\e[0m \e[32m200\e[0m GET /albums/%s \e[36m%s ms\e[0m\n' $i $i $((i * 7)) $((i * 3 + 8))
  done
  printf '\e[90m09:50:02\e[0m \e[33m404\e[0m GET /favicon.ico \e[36m2 ms\e[0m\n'
  read -rs
}
uptime() { echo ' 09:50:21 up 12 days, 1 user, load average: 0.42, 0.37, 0.31'; }
`;

// What the pictures show, in each language.
const languages = {
  en: {
    locale: "en-US",
    host: "home",
    space: "My space",
    names: ["Office PC", "MacBook", "Home server", "Phone", "Old laptop"],
    installed: [
      "Files",
      "Drives",
      "Terminal",
      "Screenshot",
      "Mail",
      "Cloud Resources",
      "Model Prices",
      "Pomodoro",
    ],
    say: (t) => en[t] ?? t,
    server: "Home server",
    vps: "Website",
    photos: "Photos",
    documents: "Documents",
    folders: ["Autumn trip", "Family", "Screenshots"],
    files: [
      "Lake at dawn.jpg",
      "Mountain trail.jpg",
      "Campfire.mp4",
      "Packing list.txt",
      "Route map.pdf",
    ],
    readonly: " · Read only",
    clouds: {
      settings: "Settings",
      add: "Add Google Cloud",
      save: "Add",
      servers: "Servers",
      latest: /^Latest/,
    },
  },
  zh: {
    locale: "zh-CN",
    host: "home",
    space: "我的空间",
    names: ["书房电脑", "MacBook", "家里的服务器", "手机", "旧笔记本"],
    installed: [
      "文件",
      "网盘",
      "终端",
      "截图",
      "邮箱",
      "云资源",
      "模型价格",
      "番茄钟",
    ],
    say: (t) => t,
    server: "家里的服务器",
    vps: "网站",
    photos: "照片",
    documents: "文档",
    folders: ["秋天的旅行", "家人", "截图"],
    files: [
      "清晨的湖.jpg",
      "山路.jpg",
      "篝火.mp4",
      "行李清单.txt",
      "路线图.pdf",
    ],
    readonly: " · 只读",
    clouds: {
      settings: "设置",
      add: "添加谷歌云",
      save: "添加",
      servers: "服务器",
      latest: /^最新/,
    },
  },
};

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
const kinds = [
  ["b", "windows", ["files"], "local"],
  ["e", "macos", [], "direct"],
  ["9", "linux", ["files"], "direct"],
  ["a", "android", [], "relay"],
  ["d", "windows", [], "", 3],
];

const browser = await chromium.launch({ executablePath: process.env.CHROME });
async function pictures(language) {
  const l = languages[language];
  const devices = kinds.map(([key, platform, services, route, seen], i) =>
    device(key, l.names[i], platform, services, route, seen),
  );
  const home = join(work, language);
  const bin = join(home, "bin");
  const shares = [join(home, "photos"), join(home, "documents")];
  for (const d of [home, bin, ...shares]) mkdirSync(d);
  // Empty files of plausible sizes.
  const at = (hours) => new Date(Date.now() - hours * 3_600_000);
  l.folders.forEach((name, i) => {
    mkdirSync(join(shares[0], name));
    utimesSync(join(shares[0], name), at(0), at(30 * (i + 1)));
  });
  l.files.forEach((name, i) => {
    const file = join(shares[0], name);
    writeFileSync(file, "");
    truncateSync(
      file,
      [4_812_300, 6_120_400, 218_400_000, 1_240, 2_350_000][i],
    );
    utimesSync(file, at(0), at(50 + 7 * i));
  });
  writeFileSync(join(home, "rc"), shell.replaceAll("HOST", l.host));
  writeFileSync(
    join(bin, "ssh"),
    `#!/bin/sh\nexec bash --noprofile --rcfile '${join(home, "rc")}' -i\n`,
    { mode: 0o755 },
  );
  const cloud = spawn(join(work, "cloud"), [], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  children.push(cloud);
  const { address, key } = JSON.parse(await firstLine(cloud));
  cloud.stdin.write('{"agent":true}\n');
  const share = (rw, name, path) => [
    "share",
    "add",
    ...(rw ? ["--rw"] : []),
    name,
    path,
  ];
  mkdirSync(join(home, "own"));
  const [remote, own, terminal, clouds] = await Promise.all([
    start("files", home, {
      before: [
        share(false, l.photos, shares[0]),
        share(true, l.documents, shares[1]),
      ],
    }),
    start("files", join(home, "own")),
    start("terminal", home, {
      PATH: bin + ":" + process.env.PATH,
      SHELL: "/bin/bash",
    }),
    start("clouds", home, { FAKE_CLOUD: address }),
  ]);
  const programs = { files: own, terminal, clouds };
  const page = await browser.newPage({
    locale: l.locale,
    timezoneId: "Asia/Shanghai",
    viewport: { width: 1200, height: 740 },
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(8_000);
  page.on("pageerror", (e) => console.error(language, e.message));
  await page.exposeFunction(
    "toProgram",
    async ({ id, method, path, kind, body }) => {
      const r = await programs[id.split(".").pop()](`local/${path}`, {
        method,
        headers: {
          "Accept-Language": language,
          ...(kind && { "Content-Type": kind }),
        },
        body: method === "GET" ? undefined : body,
      });
      // An address reserved for documentation.
      const text = (await r.text()).replaceAll("34.92.0.30", "203.0.113.30");
      return {
        status: r.status,
        type: r.headers.get("content-type"),
        body: text,
      };
    },
  );
  await page.route("**/*", async (r) => {
    const url = new URL(r.request().url());
    // The market, model prices and exchange rates are the real ones.
    if (
      ["plugins.anypath.org", "models.dev", "anypath.org"].includes(
        url.hostname,
      )
    )
      return r.continue();
    if (url.origin === nativeOrigin)
      return r.fulfill({
        json: { ...spaceInfo, name: l.space, mesh: true, pluginData: true },
        headers: cors,
      });
    if (url.hostname === "127.0.0.1") {
      const d = devices.find((d) => url.pathname.includes(d.id));
      const [, rest] = url.pathname.split(`/d/${d?.id}/files/`);
      if (
        rest !== undefined &&
        d.services.length &&
        r.request().method() !== "OPTIONS"
      ) {
        const answer = await (d.route === "local" ? own : remote)(
          "svc/files/" + rest + url.search,
          {
            headers: { "X-AnyPath-Peer": "account" },
          },
        );
        return r.fulfill({
          status: answer.status,
          body: Buffer.from(await answer.arrayBuffer()),
          headers: {
            ...cors,
            "Content-Type": answer.headers.get("content-type") ?? "",
            "X-AnyPath-Route": d.route,
          },
        });
      }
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
    ({ origin, devices, self, space }) => {
      if (window !== top) return;
      window.__ANYPATH_ARCH__ = "x86_64";
      window.__ANYPATH_OS__ = "windows";
      localStorage.setItem(
        "anypath.spaces.v1",
        JSON.stringify({
          spaces: [{ origin, name: space }],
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
            case "workspace_plugin_data":
              return ok({ value: "", revision: 0, time: 0 });
            case "plugin_local":
              return window.toProgram(args);
            case "plugins_state":
              return native;
            case "workspace_request":
              if (args.path === "session") return { status: 204, body: "" };
              if (args.path === "account")
                return ok({ email: "you@example.com" });
              if (args.path === "devices") return ok(list);
              return { status: 404, body: "not found" };
          }
          return null;
        },
      };
    },
    { origin: nativeOrigin, devices, self, space: l.space },
  );
  const { say } = l;
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.goto("http://tauri.localhost/");
  await page.getByRole("heading", { name: say("首页") }).waitFor();
  await click(say("插件中心"));
  const tab = (name) =>
    page
      .locator(".plugin-tabs")
      .getByRole("button", { name: say(name), exact: true })
      .click();
  await tab("发现");
  for (const name of l.installed) {
    await click(say("安装 · {0}").replace("{0}", name));
    const confirm = page.locator(".plugin-confirm");
    await confirm
      .getByRole("button", { name: say("安装"), exact: true })
      .click();
    await confirm.waitFor({ state: "detached" });
  }
  const shot = async (name, wait = 1000) => {
    await page.mouse.move(700, 5);
    await page.waitForTimeout(wait);
    const folder = join("docs/screenshots", language);
    mkdirSync(folder, { recursive: true });
    await page.screenshot({ path: join(folder, name + ".png") });
  };
  const view = page.frameLocator("iframe.web-view:not(.background)");
  const button = (name) => view.getByRole("button", { name, exact: true });
  const [files, , shells, , , cloudName, models] = l.installed;

  await click(say("首页"));
  await page.getByText(say("直连")).first().waitFor();
  await shot("overview", 4000); // messages fade

  await click(files);
  await button(l.photos + l.readonly).click();
  await button(l.files[0]).waitFor();
  await shot("files");

  await click(cloudName);
  await view.getByRole("tab", { name: l.clouds.settings }).click();
  await button(l.clouds.add).click();
  await view.locator("input[type=file]").setInputFiles({
    name: "key.json",
    mimeType: "application/json",
    buffer: Buffer.from(key),
  });
  await view.getByText("viewer@demo-project").first().waitFor();
  await button(l.clouds.save).click();
  await view.getByRole("tab", { name: l.clouds.servers }).click();
  await button("gce-main").click();
  await view.getByText(l.clouds.latest).waitFor();
  await shot("clouds", 4000);

  await click(models);
  await view
    .getByText(/^Anthropic · /)
    .first()
    .waitFor();
  if (language === "en") await view.locator("input[value=USD]").check();
  await shot("models");

  await page.emulateMedia({ colorScheme: "dark" });
  await click(shells);
  const add = async (name, address) => {
    await view.locator("#home-add").click();
    await view.locator("#h-address").fill(address);
    await view.locator("#h-name").fill(name);
    await view.locator("#h-save").click();
    await view.getByRole("tab", { name }).waitFor();
    await page.waitForTimeout(800);
  };
  const type = async (...lines) => {
    for (const line of lines) {
      await page.keyboard.type(line + "\n");
      await page.waitForTimeout(300);
    }
  };
  await add(l.vps, "me@www.example.com");
  await view.locator("#home-open").click();
  await add(l.server, "me@192.168.1.10");
  await type("uptime", "docker ps", "git log");
  await page.keyboard.press("Control+Shift+D");
  await page.waitForTimeout(800);
  await type("tail -f access.log");
  await shot("terminal", 4000);

  await click(say("插件中心"));
  await tab("发现");
  await shot("plugins");
  await page.close();
}
try {
  await Promise.all(Object.keys(languages).map(pictures));
} finally {
  await browser.close();
}
process.exit();
