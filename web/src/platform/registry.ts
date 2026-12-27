import { t } from "../i18n.ts";
// Reads a file of the plugin market. A slow connection may take as long as it
// needs while data keeps coming; silence for `stall` milliseconds ends it.
async function read(url: string, limit: number, stall: number, words: Words) {
  let target: URL | undefined;
  try {
    target = new URL(url);
  } catch {
    // Reported below.
  }
  if (target?.protocol !== "https:" || target.username || target.password)
    throw Error(t("请填写 HTTPS 注册表地址"));
  const control = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => control.abort(), stall);
  };
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let total = 0,
    ok = false;
  alive();
  try {
    const r = await fetch(target, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: control.signal,
    });
    ok = r.ok && !!r.body;
    if (ok) {
      const reader = r.body!.getReader();
      for (;;) {
        alive();
        const { value, done } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) break;
        parts.push(value);
      }
    }
  } catch {
    // Browsers word these differently, and in English.
    throw Error(control.signal.aborted ? words.slow : t("无法连接插件市场"));
  } finally {
    clearTimeout(timer);
    control.abort();
  }
  if (!ok) throw Error(words.missing);
  if (total > limit) throw Error(words.large);
  return new Blob(parts).arrayBuffer();
}
type Words = { slow: string; missing: string; large: string };

export async function download(url: string, stall = 15000): Promise<unknown[]> {
  const raw = await read(url, 1024 * 1024, stall, {
    slow: t("下载插件目录超时"),
    missing: t("无法读取注册表"),
    large: t("注册表超过 1 MB"),
  });
  let index: unknown;
  try {
    index = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw Error(t("注册表内容无效"));
  }
  if (!Array.isArray(index) || index.length > 50)
    throw Error(t("注册表最多支持 50 个插件"));
  return index;
}

// Reads the package a market entry names. Its signature is still to be
// verified; this makes sure that it is the one the market meant.
export async function downloadPackage(
  remote: { url: string; size: number; sha256: string },
  stall = 15000,
): Promise<unknown> {
  const changed = t("插件包与市场目录不符，请重新检查更新后再试");
  const raw = await read(remote.url, remote.size, stall, {
    slow: t("下载插件包超时"),
    missing: t("无法下载插件包"),
    large: changed,
  });
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", raw)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (raw.byteLength !== remote.size || hash !== remote.sha256)
    throw Error(changed);
  return JSON.parse(new TextDecoder().decode(raw));
}
