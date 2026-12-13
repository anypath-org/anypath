import { bundled } from "./transport";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Blocks,
  KeyRound,
  PackageOpen,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Overlay } from "../navigation";
import {
  available,
  builtin,
  modules,
  icons,
  usable,
  type Store,
} from "./modules";
import {
  install,
  permissions,
  rollback,
  verify,
  type Verified,
  type Installed,
  type Package,
} from "./sdk";
import catalog from "./catalog.json";

export type Change = (s: Store) => boolean;
async function registry(url: string) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password)
    throw Error("请填写 HTTPS 注册表地址");
  const r = await fetch(target, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok || !r.body) throw Error("无法读取注册表");
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let total = 0,
    raw = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 1024 * 1024) {
      await reader.cancel();
      throw Error("注册表超过 1 MB");
    }
    raw += decoder.decode(value, { stream: true });
  }
  const index = JSON.parse(raw + decoder.decode());
  if (!Array.isArray(index) || index.length > 50)
    throw Error("注册表最多支持 50 个插件");
  return Promise.all(index.map(verify));
}
export function Market({
  local,
  store,
  save,
}: {
  local: boolean;
  store: Store;
  save: Change;
}) {
  const [items, setItems] = useState<Verified[]>([]),
    [url, setUrl] = useState(""),
    [search, find] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [pending, set] = useState<{ item: Verified; remove?: boolean }>();
  const report = (e: unknown) =>
    fail(e instanceof Error ? e.message : String(e));
  useEffect(() => {
    Promise.all(catalog.map(verify)).then(setItems).catch(report);
  }, []);
  async function load(get: () => Promise<Verified[]>) {
    wait(true);
    fail("");
    try {
      setItems(await get());
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  function change(old: Installed, next?: Installed) {
    if (
      save({
        ...store,
        plugins: store.plugins.flatMap((p) =>
          p !== old ? [p] : next ? [next] : [],
        ),
      })
    )
      set(undefined);
  }
  function accept(item: Verified, remove = false) {
    const m = item.manifest;
    const old = store.plugins.find((p) => p.current.manifest.id === m.id);
    try {
      if (remove && old) return change(old);
      if (
        builtin.some((n) => n === m.name) ||
        store.plugins.some(
          (p) => p !== old && p.current.manifest.name === m.name,
        )
      )
        throw Error("名称已被占用");
      const entry = install(item, old);
      if (old) return change(old, entry);
      if (store.plugins.length >= 50) throw Error("最多安装 50 个插件");
      if (save({ ...store, plugins: [...store.plugins, entry] }))
        set(undefined);
    } catch (e) {
      set(undefined);
      report(e);
    }
  }
  async function toggle(id: string) {
    const on = store.off.includes(id);
    try {
      if (id === "按键重映射" && !on) {
        const { rules } = await invoke<{ rules: { enabled: boolean }[] }>(
          "read_shortcuts",
        );
        if (rules.some((r) => r.enabled))
          await invoke("save_shortcuts", {
            rules: rules.map((r) => ({ ...r, enabled: false })),
          });
      }
      save({
        ...store,
        off: on ? store.off.filter((k) => k !== id) : [...store.off, id],
      });
    } catch (e) {
      report(e);
    }
  }
  const match = (n: string) =>
    n.toLowerCase().includes(search.trim().toLowerCase());
  const results = items.filter(
    (p) =>
      match(p.manifest.name + " " + p.manifest.id) && usable(p.manifest, local),
  );
  return (
    <div className="market">
      <header>
        <label>
          <Search />
          <input
            placeholder="搜索插件"
            aria-label="搜索插件"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <label className="import-package">
          <PackageOpen />
          导入插件
          <input
            type="file"
            accept=".json"
            aria-label="导入插件"
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!f) return;
              try {
                if (f.size > 100000) throw Error("插件包过大");
                const item = await verify(
                  JSON.parse(await f.text()) as Package,
                );
                if (!usable(item.manifest, local))
                  throw Error("请在远程空间安装此插件");
                fail("");
                set({ item });
              } catch (e) {
                report(e);
              }
            }}
          />
        </label>
      </header>
      {error && <p role="alert">{error}</p>}
      {store.plugins.length > 0 && (
        <>
          <h2>已安装</h2>
          {store.plugins.map((p) => {
            const { manifest: m, fingerprint } = p.current;
            if (!match(m.name)) return null;
            const Icon = icons[m.view];
            return (
              <article key={m.id}>
                <header>
                  <h2>
                    <Icon />
                    {m.name}
                  </h2>
                  <small>
                    v{m.version} · {p.enabled ? "已启用" : "已停用"}
                  </small>
                </header>
                <details>
                  <summary>{m.id}</summary>
                  <small>SHA-256　{fingerprint}</small>
                  {m.permissions.map((k) => (
                    <small key={k}>
                      {permissions[k]} ·{" "}
                      {p.grants.includes(k) ? "已授权" : "未授权"}
                    </small>
                  ))}
                </details>
                <div className="plugin-actions">
                  <button
                    onClick={() => change(p, { ...p, enabled: !p.enabled })}
                  >
                    {p.enabled ? "停用" : "启用"} · {m.name}
                  </button>
                  {m.permissions.length > 0 && (
                    <button
                      onClick={() =>
                        change(p, {
                          ...p,
                          grants: p.grants.length ? [] : [...m.permissions],
                        })
                      }
                    >
                      {p.grants.length ? "撤销" : "授权"} · {m.name}
                    </button>
                  )}
                  {p.previous && (
                    <button onClick={() => change(p, rollback(p))}>
                      回滚至 {p.previous.manifest.version}
                    </button>
                  )}
                  <button
                    onClick={() => set({ item: p.current, remove: true })}
                  >
                    卸载 · {m.name}
                  </button>
                </div>
              </article>
            );
          })}
        </>
      )}
      <h2>插件市场</h2>
      <div className="catalog">
        {results.map((item, i) => {
          const m = item.manifest,
            Icon = icons[m.view];
          const old = store.plugins.find((p) => p.current.manifest.id === m.id);
          const same = old?.current.manifest.version === m.version;
          return (
            <article key={m.id + i}>
              <header>
                <h2>
                  <Icon />
                  {m.name}
                </h2>
                <small>v{m.version}</small>
              </header>
              <p>{m.description}</p>
              <button
                disabled={same}
                onClick={() => {
                  fail("");
                  set({ item });
                }}
              >
                {same ? "已安装" : old ? "升级" : "安装"} · {m.name}
              </button>
            </article>
          );
        })}
      </div>
      {!results.length && <p>没有匹配的插件</p>}
      <details>
        <summary>切换注册表</summary>
        <label>
          <input
            aria-label="注册表地址"
            placeholder="https://example.org/registry.json"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <div className="plugin-actions">
          <button
            disabled={busy || !url}
            onClick={() => load(() => registry(url))}
          >
            读取市场
          </button>
          <button
            disabled={busy}
            onClick={() => load(() => Promise.all(catalog.map(verify)))}
          >
            恢复内置市场
          </button>
        </div>
      </details>
      <h2>内置模块</h2>
      <small>仅影响当前空间的界面，后台同步和下载服务独立运行。</small>
      {([...builtin, "按键重映射"] as const).map((n) => {
        const hot = n === "按键重映射";
        if (
          !match(n) ||
          (!hot && (!available(n, local) || "core" in modules[n])) ||
          (hot && (!bundled || !navigator.userAgent.includes("Windows")))
        )
          return null;
        const entry = hot
          ? { icon: KeyRound, about: "停用时也会关闭已启用的本机映射" }
          : modules[n];
        const Icon = entry.icon;
        return (
          <article className="module-row" key={n}>
            <div>
              <h2>
                <Icon />
                {n}
              </h2>
              <small>{"about" in entry ? entry.about : ""}</small>
            </div>
            <button onClick={() => toggle(n)}>
              {store.off.includes(n) ? "启用" : "停用"} · {n}
            </button>
          </article>
        );
      })}
      {pending && (
        <Overlay close={() => set(undefined)}>
          <h2>
            {pending.remove ? <Blocks /> : <ShieldCheck />}
            {pending.remove ? "卸载" : "安装或升级"} ·{" "}
            {pending.item.manifest.name}
          </h2>
          <p>
            {pending.item.manifest.id} · v{pending.item.manifest.version}
          </p>
          {pending.remove ? (
            <p>卸载后将清除此插件在本空间保存的数据和旧版本。</p>
          ) : (
            <>
              <p>
                签名有效。请与发布者核对 SHA-256
                指纹，签名本身不能证明作者身份。
              </p>
              <small style={{ overflowWrap: "anywhere" }}>
                {pending.item.fingerprint}
              </small>
              <p>
                {pending.item.manifest.permissions
                  .map((k) => permissions[k])
                  .join("、") || "无需数据权限"}
              </p>
            </>
          )}
          <button
            className="primary"
            onClick={() => accept(pending.item, pending.remove)}
          >
            {pending.remove ? "确认卸载" : "确认安装"}
          </button>
        </Overlay>
      )}
    </div>
  );
}
