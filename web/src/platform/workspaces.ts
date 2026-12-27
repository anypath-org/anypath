import { t } from "../i18n.ts";
export type Space = { origin: string; name: string };
export type List = { spaces: Space[]; last: string; resume: boolean };
export const slot = "anypath.spaces.v1";
export function normalize(raw: string) {
  const s = raw.trim();
  if (!/^https:\/\/[^/?#@\\\s]+\/?$/i.test(s))
    throw Error(t("请填写 HTTPS 服务根地址，不含账号、路径或参数"));
  const url = new URL(s);
  if (
    !url.hostname ||
    url.username ||
    url.password ||
    url.port === "0" ||
    /^(tauri\.)?localhost\.?$/i.test(url.hostname)
  )
    throw Error(t("不支持此服务地址"));
  return url.origin;
}
export function displayName(value: string, origin: string) {
  const n = value.trim();
  if (n.length > 48 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(n))
    throw Error(t("名称请使用 48 字以内的普通文字"));
  return n || new URL(origin).host.slice(0, 48);
}
export function invite(space: Space) {
  return (
    "anypath://join?" +
    new URLSearchParams({ server: normalize(space.origin), name: space.name })
  );
}
export function parseInvitation(input: string): Space {
  if (input.length > 2048 || !/^anypath:\/\/join\/?\?[^#]+$/.test(input))
    throw Error(t("邀请链接格式无效"));
  const q = new URL(input).searchParams;
  if (
    [...q.keys()].some((k) => !["name", "server"].includes(k)) ||
    q.getAll("server").length !== 1 ||
    q.getAll("name").length > 1
  )
    throw Error(t("邀请参数无效"));
  const origin = normalize(q.get("server")!);
  return {
    origin,
    name: displayName(q.get("name") || "", origin),
  };
}
export function remember(list: List, space: Space): List {
  const spaces = [
    space,
    ...list.spaces.filter((s) => s.origin !== space.origin),
  ];
  if (spaces.length > 32) throw Error(t("最多保存 32 个空间"));
  return { ...list, spaces };
}
export function readList(raw: string | null, legacy: string | null): List {
  const result: List = { spaces: [], last: "", resume: true };
  try {
    if (!raw && legacy) {
      const origin = normalize(legacy);
      return remember(result, {
        origin,
        name: displayName("", origin),
      });
    }
    const l = JSON.parse(raw || "{}");
    for (const s of l.spaces.slice(0, 32)) {
      try {
        const origin = normalize(s.origin);
        if (!result.spaces.some((item) => item.origin === origin))
          result.spaces.push({
            origin,
            name: displayName(s.name, origin),
          });
      } catch {
        /* Keep remaining entries when one record is invalid. */
      }
    }
    if (result.spaces.some((s) => s.origin === l.last)) result.last = l.last;
    result.resume = l.resume !== false;
  } catch {
    /* Empty or damaged local preferences. */
  }
  return result;
}
// What a space declares at /workspace/info (docs/decisions/0012). Clients
// enable features from it, never from the address.
export type SpaceInfo = {
  accounts?: number;
  name?: string;
  register?: boolean;
  reset?: boolean;
  mesh?: boolean;
  // The space keeps synced plugin data (openspec/changes/pomodoro-plugin).
  pluginData?: boolean;
  terms?: string;
  privacy?: string;
};
const infoKey = (origin: string) => "anypath.info." + origin;
const link = (v: unknown) => {
  try {
    return typeof v === "string" && new URL(v).protocol === "https:"
      ? v
      : undefined;
  } catch {
    return undefined;
  }
};
function clean(raw: Record<string, unknown>): SpaceInfo {
  const name =
    typeof raw.name === "string" &&
    !/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(raw.name)
      ? raw.name.trim().slice(0, 48)
      : "";
  return {
    accounts: raw.accounts === 1 ? 1 : undefined,
    name: name || undefined,
    register: raw.register === true,
    reset: raw.reset === true,
    mesh: raw.mesh === true,
    pluginData: raw.pluginData === true,
    terms: link(raw.terms_url ?? raw.terms),
    privacy: link(raw.privacy_url ?? raw.privacy),
  };
}
// The last declaration seen, so a signed-in space opens offline.
export function cachedInfo(origin: string): SpaceInfo | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(infoKey(origin)) || "null");
    return v && typeof v === "object" ? clean(v) : undefined;
  } catch {
    return undefined;
  }
}
// The macOS client probes from its host, on the connection its API uses:
// the page cannot use the client proxy (openspec/changes/mac-proxy).
// This module also runs outside the page in tests, so the host is looked
// up when probing.
async function declaration(origin: string, signal: AbortSignal) {
  if (
    "__TAURI_INTERNALS__" in window &&
    ["macos", "linux"].includes(
      (window as Window & { __ANYPATH_OS__?: string }).__ANYPATH_OS__ ?? "",
    )
  ) {
    signal.throwIfAborted();
    const { invoke } = await import("./invoke");
    const text = await invoke<string>("probe_workspace", {
      server: origin,
    }).catch((e) => {
      throw Error(typeof e === "string" ? e : t("无法识别 AnyPath 服务"));
    });
    signal.throwIfAborted();
    return JSON.parse(text);
  }
  const r = await fetch(origin + "/workspace/info", {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal,
  });
  if (!r.ok) throw Error(t("无法识别 AnyPath 服务"));
  return r.json();
}
export async function probe(origin: string, signal: AbortSignal) {
  const raw = await declaration(origin, signal);
  if (raw?.application !== "anypath") throw Error(t("此地址不是 AnyPath 服务"));
  const info = clean(raw);
  try {
    localStorage.setItem(infoKey(origin), JSON.stringify(info));
  } catch {
    // Without storage the space needs the network to show its name.
  }
  return info;
}
