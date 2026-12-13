import { managed, consent, stopSync, useBoot, syncID } from "./sync";
import { cloudID } from "./services";
import { bundled, windows } from "./transport";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Blocks, PackageOpen, Search, ShieldCheck } from "lucide-react";
import { Overlay } from "../navigation";
import {
  authorized,
  remote,
  maxPlugins,
  builtin,
  iconFor,
  usable,
  type Store,
} from "./modules";
import {
  install,
  shortcutID,
  permissions,
  rollback,
  verify,
  type Verified,
  type Installed,
  type Package,
} from "./sdk";
import basic from "./catalog.json";
import defaults from "./business.json";
const catalog = [...basic, ...defaults];

// Signed shortcut packages from 1.0.2 describe the previous host location.
const description = (m: Verified["manifest"], local: boolean) =>
  local &&
  bundled &&
  m.id === syncID &&
  !/Android|iPad|iPhone|iPod/i.test(navigator.userAgent)
    ? "自动安装独立的 Syncthing，在本机管理同步目录和配对设备。"
    : m.id === shortcutID
      ? "通过侧栏的键盘图标管理 Windows 全局快捷键。"
      : m.description;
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
  const boot = useBoot();
  const [purge, clear] = useState(false);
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
  async function change(old: Installed, next?: Installed) {
    if (busy) return;
    if (managed(local, old.current) && (!next || !authorized(next))) {
      wait(true);
      try {
        await stopSync(!next, purge);
      } catch (e) {
        set(undefined);
        report(e);
        return;
      } finally {
        wait(false);
      }
    }
    fail("");
    if (
      old.current.manifest.id === shortcutID &&
      authorized(old) &&
      (!next || !authorized(next))
    ) {
      wait(true);
      try {
        const { rules } = await invoke<{ rules: { enabled: boolean }[] }>(
          "read_shortcuts",
        );
        if (rules.some((r) => r.enabled))
          await invoke("save_shortcuts", {
            rules: rules.map((r) => ({ ...r, enabled: false })),
          });
      } catch (e) {
        set(undefined);
        report(e);
        return;
      } finally {
        wait(false);
      }
    }
    if (
      save({
        ...store,
        sidebarOrder: next
          ? store.sidebarOrder
          : store.sidebarOrder.filter(
              (id) => id !== "plugin:" + old.current.manifest.id,
            ),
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
      if (managed(local, item)) entry.data = consent;
      if (old) return change(old, entry);
      if (store.plugins.length >= maxPlugins) throw Error("已达到插件数量上限");
      if (save({ ...store, plugins: [...store.plugins, entry] }))
        set(undefined);
    } catch (e) {
      set(undefined);
      report(e);
    }
  }
  const match = (n: string) =>
    n.toLowerCase().includes(search.trim().toLowerCase());
  const results = items.filter(
    (p) =>
      match(p.manifest.name + " " + p.manifest.id) &&
      usable(p.manifest, local, windows, bundled),
  );
  const installed = store.plugins.filter(
    (p) =>
      usable(p.current.manifest, local, windows, bundled) &&
      match(p.current.manifest.name + " " + p.current.manifest.id),
  );
  return (
    <div className="market" aria-busy={busy}>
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
            disabled={busy}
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
                if (!usable(item.manifest, local, windows, bundled))
                  throw Error(
                    item.manifest.id === shortcutID
                      ? "仅支持 Windows 客户端"
                      : "请在远程空间安装此插件",
                  );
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
      {bundled && local && (
        <small>
          本地空间可管理远程功能的入口。连接后，在对应空间管理实际使用的插件。
        </small>
      )}
      {installed.length > 0 && (
        <>
          <h2>已安装</h2>
          <small>
            插件按空间管理。已入队的下载和独立同步会继续运行。
            {windows &&
              "停用 PikPak 会停止当前空间内置设备的网盘扫描和新增下载。关闭按键重映射会停用本机所有映射并保留规则。"}
          </small>
          <div className="installed-list">
            {installed.map((p) => {
              const { manifest: m, fingerprint } = p.current;

              const Icon = iconFor(m);
              return (
                <article key={m.id}>
                  <header>
                    <h2>
                      <Icon />
                      {m.name}
                    </h2>
                    <small>
                      v{m.version} ·{" "}
                      {!p.enabled
                        ? "已停用"
                        : !authorized(p)
                          ? "未授权"
                          : "已启用"}
                      {local &&
                        remote(m) &&
                        (windows && m.id === cloudID
                          ? " · 本机配置"
                          : " · 远程入口")}
                    </small>
                  </header>
                  {managed(local, p.current) &&
                    p.data === consent &&
                    p.enabled && (
                      <small>
                        {boot.pending
                          ? "正在准备同步组件…"
                          : boot.error || "本机同步 · 随客户端启动"}
                      </small>
                    )}
                  <details>
                    <summary>{m.id}</summary>
                    <small>{description(m, local)}</small>
                    <small>SHA-256　{fingerprint}</small>
                    {m.permissions.map((k) => (
                      <small key={k}>
                        {permissions[k]} ·{" "}
                        {p.grants.includes(k) ? "已授权" : "未授权"}
                      </small>
                    ))}
                  </details>
                  <div className="plugin-actions" inert={busy}>
                    <button
                      aria-label={
                        (p.enabled ? "停用" : "启用") + " · " + m.name
                      }
                      onClick={() => change(p, { ...p, enabled: !p.enabled })}
                    >
                      {p.enabled ? "停用" : "启用"}
                    </button>
                    {m.permissions.length > 0 && (
                      <button
                        aria-label={
                          (p.grants.length ? "撤销" : "授权") + " · " + m.name
                        }
                        onClick={() =>
                          change(p, {
                            ...p,
                            grants: p.grants.length ? [] : [...m.permissions],
                          })
                        }
                      >
                        {p.grants.length ? "撤销" : "授权"}
                      </button>
                    )}
                    {p.previous && (
                      <button onClick={() => change(p, rollback(p))}>
                        回滚至 {p.previous.manifest.version}
                      </button>
                    )}
                    <button
                      aria-label={"卸载 · " + m.name}
                      onClick={() => {
                        clear(false);
                        set({ item: p.current, remove: true });
                      }}
                    >
                      卸载
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
      <h2>插件市场</h2>
      <div className="catalog">
        {results.map((item, i) => {
          const m = item.manifest,
            Icon = iconFor(m);
          const old = store.plugins.find((p) => p.current.manifest.id === m.id);
          const same =
            !!old &&
            m.version.localeCompare(old.current.manifest.version, "en", {
              numeric: true,
            }) <= 0;
          return (
            <article key={m.id + i}>
              <header>
                <h2>
                  <Icon />
                  {m.name}
                </h2>
                <small>v{m.version}</small>
              </header>
              <p>{description(m, local)}</p>
              <button
                disabled={same || busy}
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
      {pending && (
        <Overlay
          close={() => {
            if (!busy) set(undefined);
          }}
        >
          <h2>
            {pending.remove ? <Blocks /> : <ShieldCheck />}
            {pending.remove ? "卸载" : "安装或升级"} ·{" "}
            {pending.item.manifest.name}
          </h2>
          <p>
            {pending.item.manifest.id} · v{pending.item.manifest.version}
          </p>
          {managed(local, pending.item) &&
            (pending.remove ? (
              <>
                <p>
                  将停止本机同步并删除程序和索引缓存。同步目录中的文件会保留。
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={purge}
                    onChange={(e) => clear(e.target.checked)}
                  />
                  同时清除本机配对和同步规则
                </label>
                {purge && (
                  <small>此操作无法撤销。再次安装后需要重新配对。</small>
                )}
              </>
            ) : (
              <p>
                将从 GitHub 下载并启动独立的
                Syncthing。允许本机发现设备，按你添加的规则读写共享文件夹。退出
                AnyPath 时停止。
              </p>
            ))}
          {pending.remove ? (
            <p>
              卸载后将清除此插件在本空间保存的数据和旧版本。
              {windows &&
                pending.item.manifest.id === cloudID &&
                "本机网盘设置会保留，重新启用后将恢复之前的下载规则。"}
            </p>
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
                {managed(local, pending.item)
                  ? "仅管理本机同步组件和你指定的目录"
                  : pending.item.manifest.permissions
                      .map((k) => permissions[k])
                      .join("、") || "无需数据权限"}
              </p>
            </>
          )}
          <button
            disabled={busy}
            className="primary"
            onClick={() => accept(pending.item, pending.remove)}
          >
            {busy ? "处理中…" : pending.remove ? "确认卸载" : "确认安装"}
          </button>
        </Overlay>
      )}
    </div>
  );
}
