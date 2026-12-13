export type Space = { origin: string; name: string; pair: boolean };
export type List = { spaces: Space[]; last: string; resume: boolean };
export const slot = "anypath.spaces.v1";
export function normalize(raw: string) {
  const s = raw.trim();
  if (!/^https:\/\/[^/?#@\\\s]+\/?$/i.test(s))
    throw Error("请填写 HTTPS 服务根地址，不含账号、路径或参数");
  const url = new URL(s);
  if (
    !url.hostname ||
    url.username ||
    url.password ||
    url.port === "0" ||
    /^(tauri\.)?localhost\.?$/i.test(url.hostname)
  )
    throw Error("不支持此服务地址");
  return url.origin;
}
export function displayName(value: string, origin: string) {
  const n = value.trim();
  if (n.length > 48 || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(n))
    throw Error("名称请使用 48 字以内的普通文字");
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
    throw Error("邀请链接格式无效");
  const q = new URL(input).searchParams;
  if (
    [...q.keys()].some((k) => !["name", "server"].includes(k)) ||
    q.getAll("server").length !== 1 ||
    q.getAll("name").length > 1
  )
    throw Error("邀请参数无效");
  const origin = normalize(q.get("server")!);
  return {
    origin,
    name: displayName(q.get("name") || "", origin),
    pair: false,
  };
}
export function remember(list: List, space: Space): List {
  const spaces = [
    space,
    ...list.spaces.filter((s) => s.origin !== space.origin),
  ];
  if (spaces.length > 32) throw Error("最多保存 32 个空间");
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
        pair: false,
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
            pair: s.pair === true,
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
export async function probe(origin: string, signal: AbortSignal) {
  const r = await fetch(origin + "/workspace/info", {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal,
  });
  if (!r.ok) throw Error("无法识别 AnyPath 服务");
  const info = await r.json();
  if (info.application !== "anypath") throw Error("此地址不是 AnyPath 服务");
  return info.pairing === 1;
}
