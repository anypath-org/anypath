import { managed, consent, stopSync, useBoot, syncID } from "./sync";
import { cloudID } from "./services";
import { bundled, windows } from "./transport";
import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Blocks, Globe, PackageOpen, Search, ShieldCheck } from "lucide-react";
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
  incompatibility,
  systems,
  compare,
  shortcutID,
  permissions,
  rollback,
  verify,
  type Verified,
  type Installed,
  type Package,
} from "./sdk";
import { grouped, type Catalog } from "./catalog";
import { target } from "./target";
const labels = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  web: "Web",
  android: "Android",
};
// Same marks as the website download section.
const marks: Partial<Record<keyof typeof labels, string>> = {
  windows:
    "M2 4l8-1v8H2zm10-1.3L22 1v10H12zM2 13h8v8l-8-1zm10 0h10v10l-10-1.7z",
  macos:
    "M17.6 12.6c0-3 2.5-4.5 2.6-4.6-1.4-2-3.5-2.3-4.2-2.3-1.8-.2-3.5 1.1-4.4 1.1-.9 0-2.3-1.1-3.8-1-2 0-3.9 1.2-5 3-2.1 3.7-.5 9.1 1.5 12 .9 1.3 2 2.8 3.5 2.7 1.4-.1 1.9-.9 3.7-.9 1.7 0 2.2.9 3.7.9s2.5-1.3 3.5-2.7c1.1-1.6 1.6-3.2 1.6-3.3-.1 0-2.7-1.1-2.7-4.9M15.4 3.8C16.2 2.8 16.7 1.5 16.5.2 15.4.3 14 1 13.2 2c-.7.8-1.4 2.2-1.2 3.4 1.3.1 2.6-.6 3.4-1.6",
  linux:
    "M2 3h20a1 1 0 011 1v16a1 1 0 01-1 1H2a1 1 0 01-1-1V4a1 1 0 011-1zm3 5 4 4-4 4 1.5 1.5L12 12 6.5 6.5zM12 16v2h7v-2z",
  android:
    "M1 18c0-4 2.3-7.5 5.6-9.4L4.3 4.5l1.2-.7L8 8a12 12 0 018 0l2.5-4.2 1.2.7-2.3 4.1A10.8 10.8 0 0123 18zm6-4a1.1 1.1 0 100-2.2A1.1 1.1 0 007 14zm10 0a1.1 1.1 0 100-2.2 1.1 1.1 0 000 2.2",
};
function support(m: Verified["manifest"]) {
  const list =
    m.platforms ?? (m.id === shortcutID ? (["windows"] as const) : systems);
  const names = list.map((k) => labels[k]).join("、");
  return (
    <span className="platforms" title={names} aria-label={"支持 " + names}>
      {list.map((k) =>
        marks[k] ? (
          <svg
            key={k}
            viewBox="0 0 24 24"
            fill="currentColor"
            fillRule="evenodd"
            aria-hidden="true"
          >
            <path d={marks[k]} />
          </svg>
        ) : (
          <Globe key={k} aria-hidden="true" />
        ),
      )}
      {m.architectures && <span>{m.architectures.join(", ")}</span>}
    </span>
  );
}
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
export function Market({
  catalog,
  local,
  store,
  save,
}: {
  catalog: Catalog;
  local: boolean;
  store: Store;
  save: Change;
}) {
  const [tab, switchTab] = useState("全部"),
    [all, showAll] = useState(false),
    [url, setUrl] = useState(""),
    [search, find] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [revert, confirmRevert] = useState<Installed>();
  const boot = useBoot();
  const [purge, clear] = useState(false);
  const [pending, set] = useState<{ item: Verified; remove?: boolean }>();
  const report = (e: unknown) =>
    fail(e instanceof Error ? e.message : String(e));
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
      windows &&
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
      const reason = incompatibility(m, target);
      if (reason) throw Error(reason);
      if (old && old.current.fingerprint !== item.fingerprint)
        throw Error("发布者不匹配");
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
  const results = grouped(catalog.items, store).filter(
    ({ item: p }) =>
      match(p.manifest.name + " " + p.manifest.id) &&
      (all ||
        (!incompatibility(p.manifest, target) &&
          usable(p.manifest, local, windows, bundled))) &&
      (tab !== "可更新" || catalog.plans.some((plan) => plan.item === p)),
  );
  const installed = store.plugins.filter(
    (p) =>
      (all ||
        (usable(p.current.manifest, local, windows, bundled) &&
          p.blocked !== "不支持当前平台")) &&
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
                const reason = incompatibility(item.manifest, target);
                if (reason) throw Error(reason);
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
      <div className="plugin-tabs">
        {["全部", "已安装", "插件市场", "可更新"].map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => switchTab(name)}
          >
            {name}
            {name === "可更新" ? " " + catalog.plans.length : ""}
          </button>
        ))}
        <button
          disabled={catalog.busy || busy}
          onClick={() =>
            catalog.refresh(catalog.source || catalog.official, !catalog.source)
          }
        >
          {catalog.busy
            ? "检查中…"
            : catalog.source
              ? "检查插件更新"
              : "启用在线检查"}
        </button>
        {catalog.safe.length > 0 && (
          <button disabled={busy} onClick={catalog.batch}>
            更新已授权插件
          </button>
        )}
      </div>
      <div className="plugin-options">
        <label>
          <input
            type="checkbox"
            checked={!!store.auto}
            onChange={(e) => save({ ...store, auto: e.target.checked })}
          />
          自动更新已授权插件
        </label>
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={(e) => showAll(e.target.checked)}
          />
          显示全部平台
        </label>
      </div>
      <small role="status">
        {catalog.source ? "启动和每 6 小时检查 · " : "在线检查关闭 · "}
        {catalog.message}
        {catalog.plans.length > catalog.safe.length
          ? " · 部分更新需要单独确认"
          : ""}
      </small>
      {!!store.quarantine?.length && (
        <small>
          隔离了 {store.quarantine.length}{" "}
          个异常插件，已保留原始数据，下次启动重试。
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      {bundled && local && (
        <small>
          本地空间可管理远程功能的入口。连接后，在对应空间管理实际使用的插件。
        </small>
      )}
      {tab === "已安装" && !installed.length && <p>未找到已安装的插件</p>}
      {(tab === "全部" || tab === "已安装") && installed.length > 0 && (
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
                      {p.blocked
                        ? "已暂停"
                        : !p.enabled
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
                  {p.blocked && <small>{p.blocked}，配置已保留</small>}
                  <small>
                    {m.view === "script" ? "脚本 · " : ""}
                    {support(m)}
                  </small>
                  {!p.blocked &&
                    managed(local, p.current) &&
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
                    {!p.blocked && (
                      <>
                        <button
                          aria-label={
                            (p.enabled ? "停用" : "启用") + " · " + m.name
                          }
                          onClick={() =>
                            change(p, { ...p, enabled: !p.enabled })
                          }
                        >
                          {p.enabled ? "停用" : "启用"}
                        </button>
                        {m.permissions.length > 0 && (
                          <button
                            aria-label={
                              (p.grants.length ? "撤销" : "授权") +
                              " · " +
                              m.name
                            }
                            onClick={() =>
                              change(p, {
                                ...p,
                                grants: p.grants.length
                                  ? []
                                  : [...m.permissions],
                              })
                            }
                          >
                            {p.grants.length ? "撤销" : "授权"}
                          </button>
                        )}
                      </>
                    )}
                    {p.previous &&
                      !incompatibility(p.previous.manifest, target) && (
                        <button
                          onClick={() =>
                            p.previousData !== undefined &&
                            p.previousData !== p.data
                              ? confirmRevert(p)
                              : change(p, rollback(p))
                          }
                        >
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
      {tab !== "已安装" && (
        <>
          <h2>{tab === "可更新" ? "可更新" : "插件市场"}</h2>
          <div className="catalog">
            {results.map(({ item, versions }) => {
              const m = item.manifest,
                Icon = iconFor(m);
              const old = store.plugins.find(
                (p) => p.current.manifest.id === m.id,
              );
              const same =
                !!old && compare(m.version, old.current.manifest.version) <= 0;
              const reason =
                incompatibility(m, target) ||
                (!usable(m, local, windows, bundled) ? "请连接远程空间" : "");
              return (
                <article key={m.id + item.fingerprint}>
                  <header>
                    <h2>
                      <Icon />
                      {m.name}
                    </h2>
                    <small>
                      {old && !same
                        ? "v" + old.current.manifest.version + " → "
                        : ""}
                      v{m.version}
                    </small>
                  </header>
                  <small>
                    {m.view === "script" ? "脚本 · " : ""}
                    {support(m)}
                  </small>
                  <p>{description(m, local)}</p>
                  {m.changelog && <small>{m.changelog}</small>}
                  {versions.length > 1 && (
                    <details>
                      <summary>版本记录 · {versions.length}</summary>
                      {versions.map((v) => (
                        <small key={v.manifest.version}>
                          v{v.manifest.version} ·{" "}
                          {incompatibility(v.manifest, target) || "兼容"}{" "}
                          {v.manifest.changelog}
                        </small>
                      ))}
                    </details>
                  )}
                  <button
                    disabled={same || busy || !!reason}
                    onClick={() => {
                      fail("");
                      set({ item });
                    }}
                  >
                    {reason || (same ? "已安装" : old ? "升级" : "安装")} ·{" "}
                    {m.name}
                  </button>
                </article>
              );
            })}
          </div>
          {!results.length && (
            <p>
              {tab === "可更新" && !search && !catalog.plans.length
                ? "当前目录暂无可用更新"
                : "没有匹配的插件"}
            </p>
          )}
        </>
      )}
      <details>
        <summary>切换注册表</summary>
        <small>{catalog.source || "仅内置目录"}</small>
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
            onClick={() => catalog.refresh(url, true)}
          >
            读取市场
          </button>
          <button disabled={busy} onClick={() => catalog.refresh("", true)}>
            恢复内置市场
          </button>
          <button onClick={() => catalog.refresh(catalog.official, true)}>
            使用官方市场
          </button>
        </div>
      </details>
      {revert && store.plugins.includes(revert) && (
        <Overlay close={() => confirmRevert(undefined)}>
          <h2>回滚 · {revert.current.manifest.name}</h2>
          <p>将恢复升级前的数据，升级后编辑的内容将丢失。</p>
          <button onClick={() => confirmRevert(undefined)}>取消</button>
          <button
            className="primary"
            onClick={() => {
              confirmRevert(undefined);
              void change(revert, rollback(revert));
            }}
          >
            确认回滚
          </button>
        </Overlay>
      )}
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
          {!pending.remove &&
            store.plugins
              .filter((p) => p.current.manifest.id === pending.item.manifest.id)
              .map((p) => (
                <p key={p.current.manifest.id}>
                  新增或需重新授权的权限 ·{" "}
                  {pending.item.manifest.permissions
                    .filter((k) => !p.grants.includes(k))
                    .map((k) => permissions[k])
                    .join("、") || "无"}
                  {p.current.manifest.view !== pending.item.manifest.view
                    ? "。视图改变，将备份旧数据并使用空白数据。"
                    : ""}
                </p>
              ))}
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
                {pending.item.manifest.view === "script" && (
                  <strong>
                    脚本插件将在隔离环境中运行。请勿在插件中输入密码或密钥。
                  </strong>
                )}
                签名有效。请与发布者核对 SHA-256
                指纹，签名本身不能证明作者身份。
              </p>
              <small style={{ overflowWrap: "anywhere" }}>
                {pending.item.fingerprint}
              </small>
              <div>
                {!pending.remove &&
                  store.plugins
                    .filter(
                      (p) => p.current.manifest.id === pending.item.manifest.id,
                    )
                    .map((p) => (
                      <p key={p.current.manifest.id}>
                        新增或需重新授权的权限 ·{" "}
                        {pending.item.manifest.permissions
                          .filter((k) => !p.grants.includes(k))
                          .map((k) => permissions[k])
                          .join("、") || "无"}
                        {p.current.manifest.view !== pending.item.manifest.view
                          ? "。视图改变，将备份旧数据并使用空白数据。"
                          : ""}
                      </p>
                    ))}
                {managed(local, pending.item)
                  ? "仅管理本机同步组件和你指定的目录"
                  : pending.item.manifest.permissions
                      .map((k) => permissions[k])
                      .join("、") || "无需数据权限"}
              </div>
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
