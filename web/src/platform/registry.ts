const limit = 1024 * 1024;

// Reads a plugin registry. A slow connection may take as long as it needs
// while data keeps coming; silence for `stall` milliseconds ends it.
export async function download(url: string, stall = 15000): Promise<unknown[]> {
  let target: URL | undefined;
  try {
    target = new URL(url);
  } catch {
    // Reported below.
  }
  if (target?.protocol !== "https:" || target.username || target.password)
    throw Error("请填写 HTTPS 注册表地址");
  const control = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => control.abort(), stall);
  };
  const decoder = new TextDecoder();
  let total = 0,
    raw = "",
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
        raw += decoder.decode(value, { stream: true });
      }
    }
  } catch {
    // Browsers word these differently, and in English.
    throw Error(
      control.signal.aborted ? "下载插件目录超时" : "无法连接插件市场",
    );
  } finally {
    clearTimeout(timer);
    control.abort();
  }
  if (!ok) throw Error("无法读取注册表");
  if (total > limit) throw Error("注册表超过 1 MB");
  let index: unknown;
  try {
    index = JSON.parse(raw + decoder.decode());
  } catch {
    throw Error("注册表内容无效");
  }
  if (!Array.isArray(index) || index.length > 50)
    throw Error("注册表最多支持 50 个插件");
  return index;
}
