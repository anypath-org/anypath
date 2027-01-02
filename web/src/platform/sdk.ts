// API 1. Script packages run in an interpreter inside a worker. Web packages
// run their own document in a sandboxed frame (docs/decisions/0010).
export const nativePermissions = {
  "clipboard.read": "经确认读取剪贴板文本",
  "clipboard.write": "经确认复制文本",
  "file.pick": "读取你选择的文本文件",
  "qr.scan": "读取你选择或拍摄的二维码内容",
} as const;
export type NativeOperation = keyof typeof nativePermissions;
export const permissions = {
  ...nativePermissions,
  "shortcuts.manage": "管理本机全局快捷键，停用时将关闭所有映射",
  storage: "读写此插件在本机的私有数据",
  services: "访问账号内设备的服务",
  // openspec/changes/pomodoro-plugin, docs/decisions/0013.
  sync: "在账号的所有设备间同步此插件的数据，数据保存在空间服务器上",
  // openspec/changes/sync-key, docs/decisions/0014.
  secret: "请 AnyPath 加密保存和同步此插件的数据，插件拿不到密钥（仅客户端）",
  background: "客户端在托盘时也会运行此插件，它可以联网（仅电脑）",
  notifications: "显示和预约系统通知（仅电脑）",
  hotkeys: "注册下列全局快捷键，按下时通知此插件（仅电脑）",
} as const;
// Permissions of plugins that run by themselves. A native plugin may hold all
// but background: its program receives the hotkeys (screenshot-plugin) and
// asks for notifications (mail-plugin), its page syncs (clouds-plugin) and has
// the host encrypt (sync-key).
const webOnly = ["sync", "secret", "background", "notifications", "hotkeys"];
export type Permission = keyof typeof permissions;
export const systems = ["web", "windows", "macos", "linux", "android"] as const;
export const architectures = ["x64", "arm64"] as const;
export type Target = {
  platform: (typeof systems)[number];
  arch: (typeof architectures)[number] | "unknown";
  version: string;
};
type Base = {
  locales?: Record<string, Locale>;
  // The name in the package, when this one is translated. Never in packages.
  original?: string;
  platforms?: Target["platform"][];
  architectures?: (typeof architectures)[number][];
  engines?: { anypath: string };
  changelog?: string;
  id: string;
  name: string;
  version: string;
  description: string;
  // One line for the plugin center; without it, see `brief`.
  summary?: string;
  permissions: Permission[];
  // Plugins of the same publisher this one takes over (openspec
  // merge-file-plugins): installing it removes them from the space and a
  // native plugin inherits their private data.
  replaces?: string[];
};
export type ShortcutBlock = { type: "shortcuts"; from: string; to: string };
export type Block =
  ShortcutBlock | { type: "text"; title: string; body: string };
export type ScriptManifest = Base & {
  apiVersion: 1;
  view: "script";
  html: string;
  css?: string;
  js: string;
  wasm?: string;
};
const pageIcons = [
  "cloud",
  "folder",
  "tasks",
  "chart",
  "sync",
  "keys",
  "book",
  "rocket",
  "timer",
  "camera",
  "mail",
  "terminal",
  "server",
] as const;
type IconName = (typeof pageIcons)[number];
// One of the names above, or the plugin's own drawing: the data of one SVG
// path on a 24×24 grid, which the host strokes like its own icons. Letters
// other than path commands are refused, so it can be no markup or address.
export type PluginIcon = IconName | `M${string}`;
export const isIconName = (icon: PluginIcon): icon is IconName =>
  (pageIcons as readonly string[]).includes(icon);
const validIcon = (icon: unknown): icon is PluginIcon =>
  typeof icon === "string" &&
  icon.length <= 2048 &&
  (isIconName(icon as PluginIcon) ||
    /^M ?[-.\d][MmLlHhVvCcSsQqTtAaZz\d ,.+-]+$/.test(icon));
// A global hotkey: the plugin names an action and a default key; the user
// confirms or changes the key and the host registers it.
export type Hotkey = { id: string; title: string; key: string };
const modifiers = ["Ctrl", "Alt", "Shift", "Mod"] as const;
export type Modifier = (typeof modifiers)[number];
// Parses `Ctrl+Alt+P`. `Mod` is Command on macOS and Ctrl elsewhere. A key
// needs Ctrl, Alt or Mod so that a plugin cannot take plain typing.
export function parseHotkey(key: unknown) {
  if (typeof key !== "string" || key.length > 40) return null;
  const parts = key.split("+");
  const code = parts.pop()!;
  if (
    !/^(?:[A-Z0-9]|F[1-9]|F1[0-2])$/.test(code) ||
    !parts.length ||
    new Set(parts).size !== parts.length ||
    parts.some((p) => !(modifiers as readonly string[]).includes(p)) ||
    !parts.some((p) => p !== "Shift")
  )
    return null;
  return { modifiers: parts as Modifier[], code };
}
const hotkeyID = /^[a-z][a-z0-9-]{0,31}$/;
function validHotkeys(list: unknown) {
  return (
    Array.isArray(list) &&
    list.length >= 1 &&
    list.length <= 8 &&
    new Set(list.map((h) => h?.id)).size === list.length &&
    list.every(
      (h) =>
        h &&
        typeof h === "object" &&
        keys(h, "id", "title", "key") &&
        typeof h.id === "string" &&
        hotkeyID.test(h.id) &&
        text(h.title, 24) &&
        !!parseHotkey(h.key),
    )
  );
}
// The manifest's words in other languages, by language tag. What is missing
// keeps the original.
export type Locale = {
  name?: string;
  description?: string;
  summary?: string;
  changelog?: string;
  hotkeys?: Record<string, string>;
};
function validLocales(all: unknown) {
  const map = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === "object" && !Array.isArray(v);
  return (
    map(all) &&
    Object.keys(all).length >= 1 &&
    Object.keys(all).length <= 8 &&
    Object.entries(all).every(
      ([tag, words]) =>
        /^[a-z]{2}(-[A-Z]{2})?$/.test(tag) &&
        map(words) &&
        keys(words, "name", "description", "summary", "changelog", "hotkeys") &&
        (words.name === undefined || !!text(words.name, 32)) &&
        (words.description === undefined || !!text(words.description, 280)) &&
        (words.summary === undefined || !!text(words.summary, 60)) &&
        (words.changelog === undefined || !!text(words.changelog, 1024)) &&
        (words.hotkeys === undefined ||
          (map(words.hotkeys) &&
            Object.keys(words.hotkeys).length <= 8 &&
            Object.entries(words.hotkeys).every(
              ([id, title]) => hotkeyID.test(id) && !!text(title, 40),
            ))),
    )
  );
}
export type WebManifest = Base & {
  apiVersion: 1;
  view: "web";
  icon?: PluginIcon;
  html: string;
  hotkeys?: Hotkey[];
  // Device services the plugin may call, with the "services" permission. A
  // native view reaches its own program on this device without it.
  services?: string[];
};
// Native plugins ship a program per target and a view (docs/decisions/0011).
// Only the official publisher is accepted. A plugin that lists `platforms`
// also installs where it ships no program, running only its view.
export const programTargets = [
  "windows-x64",
  "macos-arm64",
  "macos-x64",
  "linux-x64",
  "linux-arm64",
] as const;
export type Program = { url: string; size: number; sha256: string };
export type NativeManifest = Base & {
  apiVersion: 1;
  view: "native";
  icon?: PluginIcon;
  html: string;
  services?: string[];
  // Pressed, an action goes to the program as POST /local/hotkey.
  hotkeys?: Hotkey[];
  // The program uses the internet, so the user may choose its proxy.
  network?: boolean;
  programs: Partial<Record<(typeof programTargets)[number], Program>>;
};
export const programPrefix = "https://releases.anypath.org/plugins/";
const serviceName = /^[a-z][a-z0-9-]{1,31}$/;
function validServices(list: unknown) {
  return (
    Array.isArray(list) &&
    list.length <= 8 &&
    new Set(list).size === list.length &&
    list.every(
      (s) => typeof s === "string" && serviceName.test(s) && s !== "info",
    )
  );
}
// Markup of a web view. Other views keep their whole package within 48 KiB.
export const webLimit = 512 * 1024;
export type Manifest = Base &
  (
    | ScriptManifest
    | WebManifest
    | NativeManifest
    | {
        apiVersion: 1;
        view: "page";
        sidebar?: false;
        icon: PluginIcon;
        blocks: Block[];
      }
  );
export const shortcutID = "org.anypath.business.shortcuts";
export const businessPublisher =
  "fd499c34a579c7d804982c828b335f8e33a7859587d34ad2dc21ce800910344e";

export type Package = { publisher: string; payload: string; signature: string };
export type Verified = {
  manifest: Manifest;
  source: Package;
  fingerprint: string;
};
// Where the signed package of a market entry is, and what it must be.
export type Remote = { url: string; size: number; sha256: string };
// An entry of the market. With `remote` only the manifest without its code is
// known, as claimed by the market, which is not signed: enough to show it and
// to look for updates. Installing takes the verified package.
export type Offer = {
  manifest: Manifest;
  fingerprint: string;
  source?: Package;
  remote?: Remote;
};
export type Installed = {
  current: Verified;
  // Service names the user allowed a web view to call.
  services?: string[];
  // How a native plugin's program reaches the internet; unset follows AnyPath.
  network?: "proxy" | "direct";
  blocked?: string;
  enabled: boolean;
  grants: Permission[];
  data: string;
};
function bytes(s: string, limit = 65536) {
  if (typeof s !== "string" || !s || s.length > limit)
    throw Error("无效插件包");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
// Large pages are packed compressed (packages/sdk-js/sign.mjs). Unfolds them,
// never further than a page may be long.
async function unfold(raw: any) {
  if (raw?.htmlGzip === undefined) return raw;
  const { htmlGzip, ...rest } = raw;
  if ("html" in rest || !["web", "native"].includes(rest.view)) invalid();
  const packed = new Blob([bytes(htmlGzip, 1_000_000)]);
  const reader = packed
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let html = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    html += decoder.decode(value, { stream: true });
    if (html.length > webLimit) {
      void reader.cancel();
      invalid();
    }
  }
  return { ...rest, html: html + decoder.decode() };
}
const text = (s: unknown, len: number) =>
  typeof s === "string" &&
  s.trim() &&
  s.length <= len &&
  !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(s);
function keys(value: object, ...allowed: string[]) {
  return Object.keys(value).every((k) => allowed.includes(k));
}
function invalid(): never {
  throw Error("不兼容的插件清单");
}
function validateBlocks(m: Extract<Manifest, { view: "page" }>) {
  if (
    m.view !== "page" ||
    !validIcon(m.icon) ||
    !Array.isArray(m.blocks) ||
    !m.blocks.length ||
    m.blocks.length > 12
  )
    invalid();
  const required = new Set<Permission>();
  for (const b of m.blocks) {
    if (!b || typeof b !== "object") invalid();
    if (b.type === "text") {
      if (
        !keys(b, "type", "title", "body") ||
        !text(b.title, 48) ||
        !text(b.body, 512)
      )
        invalid();
      continue;
    }
    if (b.type === "shortcuts") {
      const chord = (v: string) =>
        text(v, 40) &&
        /^(?:(?:Ctrl|Alt|Win|Shift)\+){1,4}(?:[A-Z0-9]|F[1-9]|F1[0-2])$/.test(
          v,
        );
      if (
        m.id !== shortcutID ||
        m.blocks.length !== 1 ||
        !keys(b, "type", "from", "to") ||
        !chord(b.from) ||
        !chord(b.to) ||
        b.from === b.to
      )
        invalid();
      required.add("shortcuts.manage");
      continue;
    }
    // File and record blocks went away with the plugins that used them.
    invalid();
  }
  if (m.id === shortcutID && !required.has("shortcuts.manage")) invalid();
  if (
    m.permissions.length !== required.size ||
    ![...required].every((k) => m.permissions.includes(k))
  )
    throw Error("权限与组件不匹配");
}
export function validate(m: Manifest) {
  const base = [
    "platforms",
    "architectures",
    "engines",
    "changelog",
    "apiVersion",
    "id",
    "name",
    "description",
    "summary",
    "version",
    "view",
    "permissions",
    "replaces",
    "locales",
  ];
  if (
    !m ||
    !Array.isArray(m.permissions) ||
    !text(m.id, 80) ||
    !/^([a-z][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/.test(m.id) ||
    !text(m.name, 24) ||
    !text(m.description, 140) ||
    !text(m.version, 24) ||
    !/^((0|[1-9]\d{0,6})\.){2}(0|[1-9]\d{0,6})$/.test(m.version)
  )
    invalid();
  for (const [values, allowed] of [
    [m.platforms, systems],
    [m.architectures, architectures],
  ] as const) {
    if (
      values !== undefined &&
      (!Array.isArray(values) ||
        !values.length ||
        new Set(values).size !== values.length ||
        values.some((v) => !(allowed as readonly string[]).includes(v)))
    )
      invalid();
  }
  if (m.summary !== undefined && !text(m.summary, 40)) invalid();
  if (m.changelog !== undefined && !text(m.changelog, 512)) invalid();
  if (m.locales !== undefined && !validLocales(m.locales)) invalid();
  if (
    m.replaces !== undefined &&
    (!Array.isArray(m.replaces) ||
      !m.replaces.length ||
      m.replaces.length > 4 ||
      new Set(m.replaces).size !== m.replaces.length ||
      m.replaces.some(
        (id) =>
          typeof id !== "string" ||
          !text(id, 80) ||
          !/^([a-z][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/.test(id) ||
          id === m.id,
      ))
  )
    invalid();
  if (
    m.engines !== undefined &&
    (!m.engines ||
      !keys(m.engines, "anypath") ||
      !validRange(m.engines.anypath))
  )
    invalid();
  if (m.apiVersion !== 1) invalid();
  if (m.view === "script") {
    if (
      !keys(m, ...base, "html", "css", "js", "wasm") ||
      typeof m.html !== "string" ||
      m.html.length > 16384 ||
      typeof m.js !== "string" ||
      !m.js.trim() ||
      m.js.length > 40960 ||
      (m.css !== undefined &&
        (typeof m.css !== "string" || m.css.length > 8192)) ||
      (m.wasm !== undefined && !calculatorBytes(m.wasm)) ||
      new Set(m.permissions).size !== m.permissions.length ||
      m.permissions.some(
        (k) =>
          typeof k !== "string" ||
          (k !== "storage" && !Object.hasOwn(nativePermissions, k)),
      ) ||
      m.id.startsWith("org.anypath.business.")
    )
      invalid();
    return m;
  }
  if (m.view === "web") {
    const asks = m.permissions.includes("services");
    const hotkeys = m.permissions.includes("hotkeys");
    if (
      !keys(m, ...base, "icon", "html", "services", "hotkeys") ||
      (m.hotkeys !== undefined && !validHotkeys(m.hotkeys)) ||
      hotkeys !== (m.hotkeys !== undefined) ||
      (hotkeys && !m.permissions.includes("background")) ||
      (m.services !== undefined && !validServices(m.services)) ||
      asks !== (m.services !== undefined && m.services.length > 0) ||
      (m.icon !== undefined && !validIcon(m.icon)) ||
      typeof m.html !== "string" ||
      !m.html.trim() ||
      m.html.length > webLimit ||
      // All code ships in the signed package. The frame's content policy
      // enforces it; this only tells the author early.
      /<script\b[^>]*\bsrc\s*=/i.test(m.html) ||
      new Set(m.permissions).size !== m.permissions.length ||
      m.permissions.some(
        (k) =>
          typeof k !== "string" ||
          (k !== "storage" &&
            k !== "services" &&
            !webOnly.includes(k) &&
            !Object.hasOwn(nativePermissions, k)),
      )
    )
      invalid();
    return m;
  }
  if (m.view === "native") {
    const programs = m.programs as Record<string, Program> | undefined;
    if (
      !keys(
        m,
        ...base,
        "icon",
        "html",
        "services",
        "hotkeys",
        "network",
        "programs",
      ) ||
      (m.hotkeys !== undefined && !validHotkeys(m.hotkeys)) ||
      m.permissions.includes("hotkeys") !== (m.hotkeys !== undefined) ||
      (m.network !== undefined && typeof m.network !== "boolean") ||
      (m.icon !== undefined && !validIcon(m.icon)) ||
      typeof m.html !== "string" ||
      !m.html.trim() ||
      m.html.length > webLimit ||
      /<script\b[^>]*\bsrc\s*=/i.test(m.html) ||
      (m.services !== undefined && !validServices(m.services)) ||
      new Set(m.permissions).size !== m.permissions.length ||
      m.permissions.some(
        (k) =>
          ![
            "storage",
            "services",
            "hotkeys",
            "notifications",
            "sync",
            "secret",
          ].includes(k),
      ) ||
      // The view may call the services the plugin publishes.
      (m.permissions.includes("services") && !m.services?.length) ||
      !programs ||
      typeof programs !== "object" ||
      !Object.keys(programs).length ||
      Object.entries(programs).some(
        ([t, p]) =>
          !(programTargets as readonly string[]).includes(t) ||
          !p ||
          !keys(p, "url", "size", "sha256") ||
          typeof p.url !== "string" ||
          !p.url.startsWith(programPrefix) ||
          !/^[A-Za-z0-9._/-]+$/.test(p.url.slice(programPrefix.length)) ||
          p.url.includes("..") ||
          !Number.isSafeInteger(p.size) ||
          p.size <= 0 ||
          p.size > 2 ** 30 ||
          typeof p.sha256 !== "string" ||
          !/^[0-9a-f]{64}$/.test(p.sha256),
      )
    )
      invalid();
    return m;
  }
  if (m.view === "page") {
    if (
      !keys(m, ...base, "icon", "blocks", "sidebar") ||
      (m.sidebar !== undefined && (m.sidebar !== false || m.id === shortcutID))
    )
      invalid();
    validateBlocks(m);
    return m;
  }
  invalid();
}
// Script views may attach a calculation module. Only stateless i32 arithmetic is accepted. One function, no imports,
// memory, branches, calls or start function. v1 limits the body to 64 bytes.
export function calculatorBytes(raw: string) {
  const code = bytes(raw);
  const header = [
    0, 97, 115, 109, 1, 0, 0, 0, 1, 7, 1, 96, 2, 127, 127, 1, 127, 3, 2, 1, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 0, 10,
  ];
  if (
    code.length > 100 ||
    !header.every((v, i) => code[i] === v) ||
    code[31] !== code.length - 32 ||
    code[32] !== 1 ||
    code[33] !== code.length - 34 ||
    code[34] !== 0 ||
    code.at(-1) !== 11
  )
    return;
  for (let i = 35; i < code.length - 1; i++) {
    if (code[i] === 32) {
      if (![0, 1].includes(code[++i])) return;
    } else if (![106, 107, 108, 113, 114, 115].includes(code[i])) return;
  }
  if (WebAssembly.validate(code)) return code;
}
// Official plugins withdrawn for redesign (openspec retire-plugins). Their
// signed packages no longer install, and restore drops installed copies.
// A redesigned plugin returns under a new ID.
const retired = new Set([
  "org.anypath.business.cloud",
  "org.anypath.business.local",
  "org.anypath.business.tasks",
  "org.anypath.business.records",
  "org.anypath.business.sync",
  "org.anypath.device",
  "org.anypath.digest",
]);
export class Retired extends Error {}
export async function verify(source: Package): Promise<Verified> {
  if (
    !source ||
    typeof source !== "object" ||
    Object.keys(source).sort().join() !== "payload,publisher,signature"
  )
    throw Error("插件封装无效");
  // Base64 of a web view: 512 KiB of markup may take three bytes a character.
  const pub = bytes(source.publisher),
    payload = bytes(source.payload, 2_200_000);
  const key = await crypto.subtle.importKey(
    "spki",
    pub,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  );
  if (
    !(await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      bytes(source.signature),
      payload,
    ))
  )
    throw Error("插件签名无效");
  const fingerprint = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        await crypto.subtle.exportKey("spki", key),
      ),
    ),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  const raw = await unfold(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload)),
  );
  if (raw?.view !== "web" && raw?.view !== "native" && payload.length > 49152)
    throw Error("无效插件包");
  // Legacy signed pages are decoded only after verification. Preserve source bytes.
  return { source, manifest: admit(raw, fingerprint), fingerprint };
}
// Checks a manifest and whether this publisher may offer it.
function admit(raw: any, fingerprint: string): Manifest {
  if (retired.has(raw?.id)) throw new Retired("该插件已下架");
  const manifest = validate(
    raw?.apiVersion === 2 && raw.view === "page"
      ? { ...raw, apiVersion: 1 }
      : raw,
  );
  if (manifest.view === "native" && !nativePublisher(fingerprint))
    throw Error("原生插件只接受 AnyPath 官方发布者，已拒绝安装");
  if (
    manifest.id.startsWith("org.anypath.business.") &&
    (fingerprint !== businessPublisher || manifest.view === "script")
  )
    throw Error("业务插件发布者不匹配");
  return localized(manifest);
}
const code = ["html", "htmlGzip", "css", "js", "wasm"];
export const packageLimit = 3_000_000;
// What the market tells about a package: its manifest without the code.
export const summary = (manifest: object) =>
  Object.fromEntries(
    Object.entries(manifest).filter(([k]) => !code.includes(k)),
  );
// Reads a market entry that names its package instead of containing it. The
// address may be relative to that of the market.
export function listed(entry: any, market: string): Offer {
  const { manifest: m, fingerprint, url, size, sha256 } = entry ?? {};
  const hash = (v: unknown) =>
    typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  if (
    !keys(entry, "manifest", "fingerprint", "url", "size", "sha256") ||
    !m ||
    typeof m !== "object" ||
    code.some((k) => k in m) ||
    !hash(fingerprint) ||
    !hash(sha256) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > packageLimit ||
    typeof url !== "string"
  )
    throw Error("目录条目无效");
  const at = new URL(url, market);
  if (at.protocol !== "https:" || at.username || at.password)
    throw Error("目录条目无效");
  const stub =
    m.view === "script"
      ? { html: "", js: "0" }
      : m.view === "page"
        ? {}
        : { html: "-" };
  return {
    manifest: admit({ ...m, ...stub }, fingerprint),
    fingerprint,
    remote: { url: at.href, size, sha256 },
  };
}
// Native programs run with the user's full access, so only the official
// publisher is trusted. Test harnesses may name one more before the page
// loads; the device program verifies every package again against its own
// list, which release builds do not extend.
function nativePublisher(fingerprint: string) {
  const test = (globalThis as { __ANYPATH_TEST_PUBLISHER__?: unknown })
    .__ANYPATH_TEST_PUBLISHER__;
  return (
    fingerprint === businessPublisher ||
    (typeof test === "string" && test.length === 64 && fingerprint === test)
  );
}
const declared = (m: Manifest) =>
  m.view === "web" || m.view === "native" ? (m.services ?? []) : [];
export const hotkeysIn = (m: Manifest) =>
  m.view === "web" || m.view === "native" ? (m.hotkeys ?? []) : [];
export const hotkeyActions = (m: Manifest) => hotkeysIn(m).map((h) => h.id);
// Services a view may ask to call: those it declares, with the permission.
const callable = (m: Manifest) =>
  m.permissions.includes("services") ? declared(m) : [];
// Whether a web or native view may call a device service.
export function permitService(p: Installed, name: string) {
  const m = p.current.manifest;
  return (
    permit(p, "services") &&
    callable(m).includes(name) &&
    !!p.services?.includes(name)
  );
}
// Views that run in a frame keep their data when one becomes the other.
const framed = (m: Manifest) => m.view === "web" || m.view === "native";
// Whether a native plugin ships a program for this device.
export function hasProgram(m: Manifest, t: Target) {
  return (
    m.view === "native" &&
    ["windows", "macos", "linux"].includes(t.platform) &&
    !!m.programs[`${t.platform}-${t.arch}` as keyof typeof m.programs]
  );
}
// What a plugin takes to download here: the package with its page, and the
// program for this device if it has one.
export function weigh(item: Offer, t: Target) {
  const m = item.manifest;
  const page = item.remote?.size ?? JSON.stringify(item.source).length;
  const program =
    m.view === "native" && hasProgram(m, t)
      ? m.programs[`${t.platform}-${t.arch}` as keyof typeof m.programs]!.size
      : 0;
  return { page, program, total: page + program };
}
export const sizeText = (n: number) =>
  n < 999_500
    ? Math.max(1, Math.round(n / 1e3)) + " KB"
    : (n / 1e6).toFixed(n < 9_950_000 ? 1 : 0) + " MB";
// Installed plugins that `item` takes over: same publisher, listed in its
// `replaces`.
export function replacedBy(item: Verified, list: Installed[]) {
  const ids = item.manifest.replaces ?? [];
  return list.filter(
    (p) =>
      p.current.fingerprint === item.fingerprint &&
      p.current.manifest.id !== item.manifest.id &&
      ids.includes(p.current.manifest.id),
  );
}
export function install(current: Verified, old?: Installed): Installed {
  if (old) {
    if (
      current.fingerprint !== old.current.fingerprint ||
      current.manifest.id !== old.current.manifest.id
    )
      throw Error("发布者或插件标识发生变化");
    if (compare(current.manifest.version, old.current.manifest.version) <= 0)
      throw Error("请使用更高版本");
  }
  return {
    current,
    grants: [...current.manifest.permissions],
    services: framed(current.manifest)
      ? [...callable(current.manifest)]
      : undefined,
    enabled: old?.enabled ?? true,
    network: old?.network,
    data:
      old &&
      (old.current.manifest.view === current.manifest.view ||
        (framed(old.current.manifest) && framed(current.manifest)))
        ? old.data
        : "",
  };
}
export function permit(p: Installed, k: Permission) {
  return (
    !p.blocked &&
    p.enabled &&
    p.grants.includes(k) &&
    p.current.manifest.permissions.includes(k)
  );
}

// One line about a plugin: its own, or the first sentence it is described by.
export const brief = (m: Manifest) =>
  m.summary ??
  m.description.match(/^.+?(?=[。；：！？]|[.;:!?](\s|$))/)?.[0] ??
  m.description;
// What a plugin is found by: its name in every language, and its ID.
export const findable = (m: Manifest) =>
  [
    m.name,
    m.original,
    ...Object.values(m.locales ?? {}).map((l) => l.name),
    m.id,
  ].join(" ");
// Words of a manifest in another language, part of the signed manifest.
let speaking = "";
export const speak = (language: string) => void (speaking = language);
function localized(m: Manifest): Manifest {
  const words = m.locales?.[speaking];
  if (!words) return m;
  const { hotkeys, ...rest } = words;
  return {
    ...m,
    // A translated description says it better than an untranslated line.
    ...(words.description && { summary: undefined }),
    ...rest,
    original: m.name,
    ...("hotkeys" in m && m.hotkeys && hotkeys
      ? {
          hotkeys: m.hotkeys.map((h) => ({
            ...h,
            title: hotkeys[h.id] ?? h.title,
          })),
        }
      : {}),
  } as Manifest;
}

const semver = /^((0|[1-9]\d{0,6})\.){2}(0|[1-9]\d{0,6})$/;
export function compare(a: string, b: string) {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
const clause = /^(>=|<=|>|<|=)?([0-9.]+)$/;
function validRange(range: string) {
  if (!text(range, 80)) return false;
  const parts = range.split(" ");
  return (
    parts.length <= 2 &&
    parts.every((p) => semver.test(p.match(clause)?.[2] ?? ""))
  );
}
export function incompatibility(m: Manifest, t: Target) {
  if (m.apiVersion !== 1) return "插件 API 不兼容";
  if (m.view === "native" && !m.platforms && !hasProgram(m, t))
    return "不支持本机";
  if (
    (m.id === shortcutID && t.platform !== "windows") ||
    (m.platforms && !m.platforms.includes(t.platform))
  )
    return "不支持当前平台";
  if (
    m.architectures &&
    (t.arch === "unknown" || !m.architectures.includes(t.arch))
  )
    return "需要 " + m.architectures.join(" / ");
  // Beta clients X.Y.Z-beta.N are judged as their upcoming X.Y.Z release.
  const version = t.version.replace(/-beta\.[1-9]\d?$/, "");
  if (!semver.test(version)) return "无法识别客户端版本";
  const range = m.engines?.anypath;
  if (
    range &&
    !range.split(" ").every((part) => {
      const [, op, v] = part.match(clause)!;
      const n = compare(version, v);
      return op === ">="
        ? n >= 0
        : op === ">"
          ? n > 0
          : op === "<="
            ? n <= 0
            : op === "<"
              ? n < 0
              : n === 0;
    })
  )
    return "需要 AnyPath " + range;
  return "";
}
export function latest<T extends Offer>(
  list: T[],
  target: Target,
  old?: Installed,
) {
  return list
    .filter(
      (v) =>
        (!old ||
          (v.manifest.id === old.current.manifest.id &&
            v.fingerprint === old.current.fingerprint &&
            compare(v.manifest.version, old.current.manifest.version) > 0)) &&
        !incompatibility(v.manifest, target),
    )
    .sort((a, b) => compare(b.manifest.version, a.manifest.version));
}
export function safeUpgrade(old: Installed, item: Offer) {
  return (
    item.fingerprint === old.current.fingerprint &&
    old.current.manifest.id === item.manifest.id &&
    old.current.manifest.view === item.manifest.view &&
    item.manifest.permissions.every((k) => old.grants.includes(k)) &&
    callable(item.manifest).every((s) => !!old.services?.includes(s)) &&
    // A new hotkey action asks again, like a new service.
    hotkeyActions(item.manifest).every((a) =>
      hotkeyActions(old.current.manifest).includes(a),
    )
  );
}
