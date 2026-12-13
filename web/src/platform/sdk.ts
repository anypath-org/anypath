// API v1. No plugin strings are interpreted as HTML, JavaScript, paths or URLs.
export const permissions = {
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
export type Manifest = {
  apiVersion: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  view: keyof typeof views;
  permissions: Permission[];
  wasm?: string;
};
export type Package = { publisher: string; payload: string; signature: string };
export type Verified = {
  manifest: Manifest;
  source: Package;
  fingerprint: string;
};
export type Installed = {
  current: Verified;
  previous?: Verified;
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
export function validate(m: Manifest) {
  if (
    !m ||
    m.apiVersion !== 1 ||
    !text(m.id, 80) ||
    !/^([a-z][a-z0-9-]*\.)+[a-z][a-z0-9-]*$/.test(m.id) ||
    !text(m.name, 24) ||
    !text(m.description, 140) ||
    !text(m.version, 24) ||
    !/^((0|[1-9]\d{0,6})\.){2}(0|[1-9]\d{0,6})$/.test(m.version) ||
    typeof m.view !== "string" ||
    !Object.hasOwn(views, m.view) ||
    Object.keys(m).some(
      (k) =>
        ![
          "apiVersion",
          "id",
          "name",
          "description",
          "version",
          "view",
          "permissions",
          "wasm",
        ].includes(k),
    )
  )
    throw Error("不兼容的插件清单");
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
  const manifest = validate(
    JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload)),
  );
  return { source, manifest, fingerprint };
}
export function install(current: Verified, old?: Installed): Installed {
  if (old) {
    if (
      current.fingerprint !== old.current.fingerprint ||
      current.manifest.id !== old.current.manifest.id
    )
      throw Error("发布者或插件标识发生变化");
    const v = current.manifest.version.split(".").map(Number),
      prev = old.current.manifest.version.split(".").map(Number);
    const i = v.findIndex((n, j) => n !== prev[j]);
    if (i < 0 || v[i] < prev[i]) throw Error("请使用更高版本");
  }
  return {
    current,
    previous: old?.current,
    grants: [...current.manifest.permissions],
    enabled: true,
    data: old?.data ?? "",
  };
}
export function rollback(p: Installed): Installed {
  if (!p.previous) throw Error("没有可回滚版本");
  return {
    ...p,
    current: p.previous,
    previous: undefined,
    grants: p.grants.filter((g) =>
      p.previous!.manifest.permissions.includes(g),
    ),
  };
}
export function permit(p: Installed, k: Permission) {
  return (
    p.enabled &&
    p.grants.includes(k) &&
    p.current.manifest.permissions.includes(k)
  );
}
