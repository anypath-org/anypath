// API 1. Only the isolated worker interprets script packages.
export const nativePermissions = {
  "clipboard.read": "经确认读取剪贴板文本",
  "clipboard.write": "经确认复制文本",
  "file.pick": "读取你选择的文本文件",
  "qr.scan": "读取你选择或拍摄的二维码内容",
} as const;
export type NativeOperation = keyof typeof nativePermissions;
export const permissions = {
  ...nativePermissions,
  "cloud.read": "查看网盘文件和自动下载目录",
  "cloud.refresh": "手动刷新网盘",
  "local.read": "查看下载设备的文件",
  "files.open": "预览文件和另存到当前设备",
  "tasks.read": "查看下载进度和历史",
  "download.start": "手动发起和重试下载",
  "records.read": "显示导入记录详情",
  "shortcuts.manage": "管理本机全局快捷键，停用时将关闭所有映射",
  storage: "读写此插件在本机的私有数据",
  "records.summary": "读取最近记录数量",
  "device.summary": "读取设备在线状态及任务数量",
} as const;
export type Permission = keyof typeof permissions;
const views = {
  note: "storage",
  counter: "storage",
  records: "records.summary",
  device: "device.summary",
  calculator: null,
} as const;
export const systems = ["web", "windows", "macos", "linux", "android"] as const;
export const architectures = ["x64", "arm64"] as const;
export type Target = {
  platform: (typeof systems)[number];
  arch: (typeof architectures)[number] | "unknown";
  version: string;
};
type Base = {
  platforms?: Target["platform"][];
  architectures?: (typeof architectures)[number][];
  engines?: { anypath: string };
  changelog?: string;
  id: string;
  name: string;
  version: string;
  description: string;
  permissions: Permission[];
};
export type FileBlock = {
  type: "files";
  source: "cloud" | "local" | "tasks";
  actions: ("refresh" | "download" | "preview" | "save")[];
  empty: string;
  metric?: string;
  recent?: number;
};
export type RecordBlock = {
  type: "records";
  limit: number;
  empty: string;
  metric?: string;
  recent?: number;
};
export type ShortcutBlock = { type: "shortcuts"; from: string; to: string };
export type Block =
  | FileBlock
  | RecordBlock
  | ShortcutBlock
  | { type: "text"; title: string; body: string };
export type ScriptManifest = Base & {
  apiVersion: 1;
  view: "script";
  html: string;
  css?: string;
  js: string;
  wasm?: string;
};
export type Manifest = Base &
  (
    | ScriptManifest
    | { apiVersion: 1; view: keyof typeof views; wasm?: string }
    | {
        apiVersion: 1;
        view: "page";
        sidebar?: false;
        icon: "cloud" | "folder" | "tasks" | "chart" | "sync" | "keys" | "book";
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
export type Installed = {
  current: Verified;
  previous?: Verified;
  previousData?: string;
  blocked?: string;
  pinned?: string;
  enabled: boolean;
  grants: Permission[];
  data: string;
};
function bytes(s: string) {
  if (typeof s !== "string" || !s || s.length > 65536)
    throw Error("无效插件包");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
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
    !["cloud", "folder", "tasks", "chart", "sync", "keys", "book"].includes(
      m.icon,
    ) ||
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
    if (
      !text(b.empty, 48) ||
      (b.metric !== undefined && !text(b.metric, 16)) ||
      (b.recent !== undefined &&
        (!Number.isInteger(b.recent) || b.recent < 1 || b.recent > 8))
    )
      invalid();
    if (b.type === "records") {
      if (
        !keys(b, "type", "empty", "metric", "recent", "limit") ||
        !Number.isInteger(b.limit) ||
        b.limit < 1 ||
        b.limit > 100
      )
        invalid();
      required.add("records.read");
      continue;
    }
    if (
      b.type !== "files" ||
      !keys(b, "type", "source", "actions", "empty", "metric", "recent") ||
      !["cloud", "local", "tasks"].includes(b.source) ||
      (b.recent !== undefined && b.source !== "tasks") ||
      !Array.isArray(b.actions) ||
      b.actions.length > 4 ||
      new Set(b.actions).size !== b.actions.length
    )
      invalid();
    required.add(`${b.source}.read`);
    for (const action of b.actions) {
      if (action === "refresh" && b.source === "cloud")
        required.add("cloud.refresh");
      else if (action === "download" && b.source !== "local")
        required.add("download.start");
      else if (action === "preview" || action === "save")
        required.add("files.open");
      else invalid();
    }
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
    "version",
    "view",
    "permissions",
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
  if (m.changelog !== undefined && !text(m.changelog, 512)) invalid();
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
  if (m.view === "page") {
    if (
      !keys(m, ...base, "icon", "blocks", "sidebar") ||
      (m.sidebar !== undefined && (m.sidebar !== false || m.id === shortcutID))
    )
      invalid();
    validateBlocks(m);
    return m;
  }
  if (
    typeof m.view !== "string" ||
    !Object.hasOwn(views, m.view) ||
    !keys(m, ...base, "wasm")
  )
    invalid();
  const required = views[m.view];
  if (
    !Array.isArray(m.permissions) ||
    JSON.stringify(m.permissions) !== JSON.stringify(required ? [required] : [])
  )
    throw Error("权限与插件视图不匹配");
  if (m.view === "calculator") {
    if (!m.wasm || !calculatorBytes(m.wasm)) throw Error("不支持的计算模块");
  } else if (m.wasm !== undefined) throw Error("此视图不支持计算模块");
  return m;
}
// Only stateless i32 arithmetic is accepted. One function, no imports,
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
export async function verify(source: Package): Promise<Verified> {
  if (
    !source ||
    typeof source !== "object" ||
    Object.keys(source).sort().join() !== "payload,publisher,signature"
  )
    throw Error("插件封装无效");
  const pub = bytes(source.publisher),
    payload = bytes(source.payload);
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
  const raw = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(payload),
  );
  // Legacy signed pages are decoded only after verification. Preserve source bytes.
  const manifest = validate(
    raw?.apiVersion === 2 && raw.view === "page"
      ? { ...raw, apiVersion: 1 }
      : raw,
  );
  if (
    manifest.id.startsWith("org.anypath.business.") &&
    (fingerprint !== businessPublisher || manifest.view !== "page")
  )
    throw Error("业务插件发布者不匹配");
  return { source, manifest, fingerprint };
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
    previous: old?.current,
    previousData: old?.data,
    grants: [...current.manifest.permissions],
    enabled: old?.enabled ?? true,
    data:
      old && old.current.manifest.view === current.manifest.view
        ? old.data
        : "",
  };
}
export function rollback(p: Installed): Installed {
  if (!p.previous) throw Error("没有可回滚版本");
  return {
    ...p,
    current: p.previous,
    previous: undefined,
    previousData: undefined,
    data: p.previousData ?? p.data,
    pinned: p.current.manifest.version,
    blocked: undefined,
    grants: p.grants.filter((g) =>
      p.previous!.manifest.permissions.includes(g),
    ),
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
export function latest(list: Verified[], target: Target, old?: Installed) {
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
export function safeUpgrade(old: Installed, item: Verified) {
  return (
    item.fingerprint === old.current.fingerprint &&
    old.current.manifest.id === item.manifest.id &&
    old.current.manifest.view === item.manifest.view &&
    item.manifest.permissions.every((k) => old.grants.includes(k))
  );
}
