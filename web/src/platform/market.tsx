import { windows } from "./transport";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ServiceContext } from "./services";
import { clearSync, syncKey } from "./sync";
import { hotkeyList } from "./hotkeys";
import { useBackgroundError } from "./background";
import { PluginHotkeys } from "./hotkey-settings";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  CircleAlert,
  ClipboardCopy,
  ClipboardPaste,
  Database,
  Ellipsis,
  FileText,
  Keyboard,
  MonitorSmartphone,
  PackageOpen,
  QrCode,
  RefreshCw,
  Replace,
  Search,
  Settings2,
  TriangleAlert,
  X,
  AppWindow,
  Bell,
  Command,
} from "lucide-react";
import { Overlay } from "../navigation";
import {
  authorized,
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
  shortcutID,
  permissions,
  verify,
  hasProgram,
  replacedBy,
  businessPublisher,
  type Verified,
  type Offer,
  type Installed,
  type Package,
  type Permission,
} from "./sdk";
import { grouped, obtain, type Catalog } from "./catalog";
import { target } from "./target";
import { stash } from "./web/packages";
import {
  choosesProxy,
  nativeHost,
  nativeText,
  runsHere,
  stateText,
  useNativeStates,
} from "./native";
import type { Network } from "../updates";

// What a permission allows, naming the services it covers.
export function permissionText(k: Permission, m: Verified["manifest"]) {
  if (k === "services" && (m.view === "web" || m.view === "native"))
    return "访问账号内设备的 " + (m.services ?? []).join("、") + " 服务";
  if (k === "hotkeys" && (m.view === "web" || m.view === "native"))
    return (
      "注册全局快捷键 " +
      hotkeyList(m) +
      "，按下时通知此插件" +
      (nativeHost ? "" : "（只在电脑上生效）")
    );
  return permissions[k];
}
type Manifest = Verified["manifest"];
// A native plugin without a program for this device runs only its view.
const kindText = (m: Manifest) =>
  m.view === "script"
    ? "脚本"
    : m.view === "web"
      ? "网页"
      : m.view === "native"
        ? hasProgram(m, target)
          ? "本机程序"
          : "网页"
        : "";
const frameView = (m: Manifest) => m.view === "web" || m.view === "native";
// Positive when version a is later than b, zero when equal.
function newer(a: string, b: string) {
  const x = a.split(".").map(Number),
    y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
const permissionIcons: Record<Permission, typeof Check> = {
  "clipboard.read": ClipboardPaste,
  "clipboard.write": ClipboardCopy,
  "file.pick": FileText,
  "qr.scan": QrCode,
  "shortcuts.manage": Keyboard,
  storage: Database,
  services: MonitorSmartphone,
  sync: RefreshCw,
  background: AppWindow,
  notifications: Bell,
  hotkeys: Command,
};
const names = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  web: "浏览器",
  android: "Android",
};
// Without a list of its own, a native plugin runs where it ships a program.
const platformsOf = (m: Manifest): readonly (typeof systems)[number][] =>
  m.platforms ??
  (m.id === shortcutID
    ? ["windows"]
    : m.view === "native"
      ? systems.filter((k) =>
          Object.keys(m.programs).some((t) => t.startsWith(k + "-")),
        )
      : systems);
// A short note only when a plugin does not run everywhere.
export function platformLimit(m: Manifest) {
  const list = platformsOf(m);
  if (systems.every((k) => list.includes(k))) return "";
  if (list.length === 1) return "仅 " + names[list[0]];
  const desktop = ["windows", "macos", "linux"] as const;
  if (desktop.every((k) => list.includes(k)) && !list.includes("android"))
    return list.includes("web") ? "电脑和浏览器" : "电脑";
  return list.map((k) => names[k]).join("、");
}
const platformDetail = (m: Manifest) =>
  platformsOf(m)
    .map((k) => names[k])
    .join("、") +
  (m.architectures ? "（" + m.architectures.join("、") + "）" : "");
// How one plugin's program reaches the internet (openspec plugin-proxy).
function NetworkChoice({
  value,
  disabled,
  choose,
}: {
  value: Installed["network"];
  disabled: boolean;
  choose: (v: Installed["network"]) => void;
}) {
  const [proxy, load] = useState<Network>();
  useEffect(() => {
    invoke<Network>("read_proxy")
      .then((p) => load(p ?? { enabled: false, address: "" }))
      .catch(() => load({ enabled: false, address: "" }));
  }, []);
  if (!proxy) return null;
  const { enabled, address } = proxy;
  return (
    <section className="plugin-network">
      <h3>网络</h3>
      {(
        [
          [
            undefined,
            "跟随 AnyPath",
            "AnyPath 当前" + (enabled ? "使用代理 " + address : "直连"),
          ],
          [
            "proxy",
            "走代理",
            address || "先在「设置」的「网络代理」里填写代理地址",
          ],
          ["direct", "直连", "不使用代理"],
        ] as const
      ).map(([id, name, note]) => (
        <label key={name}>
          <input
            type="radio"
            name="plugin-network"
            aria-label={name}
            checked={value === id}
            disabled={disabled || (id === "proxy" && !address)}
            onChange={() => choose(id)}
          />
          <span>
            {name}
            <small>{note}</small>
          </span>
        </label>
      ))}
    </section>
  );
}
// A side panel over the page; on phones it fills the screen.
function Drawer({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="drawer"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="drawer-body">
        <button className="close" onClick={close} aria-label="关闭详情">
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
// Why the background instance stopped (plugin-background).
function BackgroundError({ plugin }: { plugin: Installed }) {
  const error = useBackgroundError(
    syncKey(plugin.current.fingerprint, plugin.current.manifest.id),
  );
  return error ? <small role="alert">{error}</small> : null;
}
// Signed shortcut packages from 1.0.2 describe the previous host location.
const description = (m: Verified["manifest"]) =>
  m.id === shortcutID
    ? "通过侧栏的键盘图标管理 Windows 全局快捷键。"
    : m.description;
export type Change = (s: Store) => boolean;
export function Market({
  catalog,
  store,
  save,
}: {
  catalog: Catalog;
  store: Store;
  save: Change;
}) {
  const [tab, switchTab] = useState<"已安装" | "发现">(),
    [shown, view] = useState<string>(),
    [all, showAll] = useState(false),
    [url, setUrl] = useState(""),
    [search, find] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [pending, set] = useState<{ item: Verified; remove?: boolean }>();
  const [cleared, tell] = useState("");
  // Installed just now; the device program reports it a moment later.
  const [added, note] = useState<string>();
  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => note(undefined), 3000);
    return () => clearTimeout(timer);
  }, [added]);
  const states = useNativeStates();
  const space = useContext(ServiceContext)?.sync;
  // Synced data stays on the space server after uninstalling; this removes it
  // for every device (openspec/changes/pomodoro-plugin).
  async function clear(item: Offer) {
    if (
      !space ||
      !window.confirm(
        `清除「${item.manifest.name}」的同步数据？账号内所有设备上的这份数据都会删除，无法恢复。`,
      )
    )
      return;
    tell("");
    try {
      await clearSync(space, syncKey(item.fingerprint, item.manifest.id));
      tell("已清除同步数据");
    } catch (e) {
      tell(e instanceof Error ? e.message : "清除失败");
    }
  }
  // Opening the plugin center checks for updates (throttled by the catalog).
  const visit = useRef(catalog.visit);
  useEffect(() => visit.current(), []);
  const report = (e: unknown) =>
    fail(e instanceof Error ? e.message : String(e));
  async function change(old: Installed, next?: Installed) {
    if (busy) return;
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
    if (!next) view(undefined);
    if (!next && old.current.manifest.view === "native" && nativeHost)
      void invoke("plugin_uninstall", { id: old.current.manifest.id }).catch(
        () => {},
      );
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
  // Downloads the package, if the market only told about it, and asks to
  // confirm what that really contains.
  const [fetching, setFetching] = useState<string>();
  async function choose(item: Offer) {
    if (fetching || busy) return;
    fail("");
    setFetching(item.manifest.id);
    try {
      set({ item: await obtain(item) });
    } catch (e) {
      report(e);
    } finally {
      setFetching(undefined);
    }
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
      // Plugins this one takes over leave the space; their data stays for
      // the device program to hand over, so they are not uninstalled.
      const replaced = replacedBy(item, store.plugins);
      if (m.view === "native")
        for (const p of store.plugins) {
          const o = p.current.manifest;
          const taken =
            p !== old && !replaced.includes(p) && o.view === "native"
              ? (m.services ?? []).find((s) => o.services?.includes(s))
              : undefined;
          if (taken) throw Error(`服务名冲突：${taken} 已由「${o.name}」提供`);
        }
      const entry = install(item, old);
      if (old && !replaced.length) return change(old, entry);
      if (!old && store.plugins.length - replaced.length >= maxPlugins)
        throw Error("已达到插件数量上限");
      const gone = new Set(
        replaced.map((p) => "plugin:" + p.current.manifest.id),
      );
      const add = () => {
        if (
          save({
            ...store,
            sidebarOrder: store.sidebarOrder.filter((id) => !gone.has(id)),
            plugins: [
              ...store.plugins.flatMap((p) =>
                replaced.includes(p) ? [] : p === old ? [entry] : [p],
              ),
              ...(old ? [] : [entry]),
            ],
          })
        ) {
          if (runsHere(m)) note(m.id);
          set(undefined);
        }
      };
      if (m.view !== "web" && m.view !== "native") return add();
      // The package goes to IndexedDB first; without it nothing is installed.
      wait(true);
      void stash([entry])
        .then(add, () => {
          set(undefined);
          report(Error("此设备无法保存网页插件"));
        })
        .finally(() => wait(false));
    } catch (e) {
      set(undefined);
      report(e);
    }
  }
  const match = (n: string) =>
    n.toLowerCase().includes(search.trim().toLowerCase());
  const groups = grouped(catalog.items, store);
  // A plugin replaced by one this device can install is no longer offered;
  // an installed copy points to its successor.
  const successor = (id: string, fingerprint: string) =>
    groups.find(
      ({ item: g }) =>
        g.fingerprint === fingerprint &&
        g.manifest.replaces?.includes(id) &&
        !incompatibility(g.manifest, target),
    )?.item.manifest.name;
  const results = groups.filter(
    ({ item: p }) =>
      !successor(p.manifest.id, p.fingerprint) &&
      match(p.manifest.name + " " + p.manifest.id) &&
      (all ||
        (!incompatibility(p.manifest, target) && usable(p.manifest, windows))),
  );
  const installed = store.plugins.filter(
    (p) =>
      (all ||
        (usable(p.current.manifest, windows) &&
          p.blocked !== "不支持当前平台")) &&
      match(p.current.manifest.name + " " + p.current.manifest.id),
  );
  const current = tab ?? (store.plugins.length ? "已安装" : "发现");
  const planOf = (p: Installed) => catalog.plans.find((r) => r.old === p);
  const stateOf = (m: Manifest) => states?.find((s) => s.id === m.id);
  // One word for the row; failures and reasons are spelled out in details.
  function status(p: Installed): [string, string] | undefined {
    const m = p.current.manifest;
    if (p.blocked) return ["已暂停", "warn"];
    if (!p.enabled) return ["已停用", "off"];
    if (!authorized(p)) return ["未授权", "warn"];
    const s = m.view === "native" ? stateOf(m) : undefined;
    if (s)
      return [
        stateText(s),
        s.state === "running" ? "run" : s.state === "failed" ? "warn" : "",
      ];
  }
  // A plugin with a program is installed once that has been downloaded and
  // started, not when it was added to the list.
  function progress(p: Installed): [string, string] {
    const m = p.current.manifest,
      s = p.enabled && !p.blocked && runsHere(m) ? stateOf(m) : undefined;
    if (s?.state === "failed") return ["无法运行", "warn"];
    if (s?.state === "downloading" || s?.state === "starting")
      return [stateText(s), "wait"];
    return !s && added === m.id ? ["正在安装", "wait"] : ["已安装", "done"];
  }
  const settings = useRef<HTMLDetailsElement>(null);
  const shut = () => {
    if (settings.current) settings.current.open = false;
  };
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const d = settings.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  const open = shown
    ? {
        old: store.plugins.find((p) => p.current.manifest.id === shown),
        group: groups.find((g) => g.item.manifest.id === shown),
      }
    : undefined;
  // Confirms an install, upgrade or removal: who signed it, what it may do,
  // what changes, and the fingerprint folded behind the signature badge.
  function confirm(item: Verified, remove?: boolean) {
    const m = item.manifest,
      Icon = iconFor(m),
      old = store.plugins.find((p) => p.current.manifest.id === m.id),
      from = old?.current.manifest,
      order = from ? newer(m.version, from.version) : 0,
      verb = remove
        ? "卸载"
        : !from
          ? "安装"
          : order === 0
            ? "重新安装"
            : order > 0
              ? "升级"
              : "降级",
      action = remove
        ? "卸载"
        : !from || order === 0
          ? verb
          : verb + "到 " + m.version,
      // Permissions an upgrade adds or asks to grant again.
      fresh = (k: Permission) =>
        !!old &&
        (!old.grants.includes(k) ||
          (k === "services" &&
            frameView(m) &&
            (m.services ?? []).some((n) => !old.services?.includes(n)))),
      retyped =
        from && from.view !== m.view && !(frameView(from) && frameView(m)),
      risk =
        m.view === "web"
          ? [
              "可显示任意界面并访问互联网",
              "AnyPath 不审查其行为。只安装你信任的发布者的插件。",
            ]
          : m.view === "script"
            ? ["在隔离环境中运行", "请勿在插件中输入密码或密钥。"]
            : hasProgram(m, target)
              ? [
                  "会在本机运行程序",
                  "可以读写本机用户可访问的全部文件。" +
                    (choosesProxy(m) ? "程序会访问互联网。" : ""),
                ]
              : undefined,
      close = () => {
        if (!busy) set(undefined);
      };
    return (
      <Overlay
        close={close}
        label={verb + "「" + m.name + "」"}
        className="plugin-confirm"
      >
        <header className="plugin-head">
          <span className="plugin-icon">
            <Icon />
          </span>
          <div>
            <h2>
              {verb}「{m.name}」
            </h2>
            <small>
              {from && from.version !== m.version && "v" + from.version + " → "}
              <b>v{m.version}</b>
              {kindText(m) && " · " + kindText(m)}
            </small>
          </div>
        </header>
        {remove ? (
          <p className="callout danger">
            <CircleAlert />
            <b>
              卸载后将清除此插件在本空间保存的数据。
              {item.manifest.permissions.includes("sync") &&
                "同步数据保留在空间服务器上，可在插件详情中清除。"}
            </b>
          </p>
        ) : (
          <>
            <details>
              <summary className="plugin-signer" title="查看签名指纹">
                <Check />
                {item.fingerprint === businessPublisher
                  ? "AnyPath 官方发布者 · 签名有效"
                  : "签名有效"}
              </summary>
              <div>
                <code>{m.id}</code>
                <code>{item.fingerprint.match(/.{1,8}/g)?.join(" ")}</code>
                <p>可与发布者核对。签名能证明包未被篡改，不能证明作者身份。</p>
              </div>
            </details>
            {retyped && (
              <p className="callout danger">
                <CircleAlert />
                <b>插件类型改变，升级后将清除它在本空间保存的数据。</b>
              </p>
            )}
            {replacedBy(item, store.plugins).map((r) => (
              <p className="callout info" key={r.current.manifest.id}>
                <Replace />
                <span>
                  将取代「{r.current.manifest.name}
                  」，其设置和数据由新插件接管。
                </span>
              </p>
            ))}
            <section>
              <h3>权限</h3>
              {risk || m.permissions.length ? (
                <ul>
                  {risk && (
                    <li className="risk">
                      <TriangleAlert />
                      <span>
                        <b>{risk[0]}</b>
                        {risk[1]}
                      </span>
                    </li>
                  )}
                  {m.permissions.map((k) => {
                    const Mark = permissionIcons[k];
                    return (
                      <li key={k}>
                        <Mark />
                        <span>{permissionText(k, m)}</span>
                        {fresh(k) && (
                          <small>
                            {from?.permissions.includes(k)
                              ? "需重新授权"
                              : "新增"}
                          </small>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>无需数据权限</p>
              )}
            </section>
            {from && order !== 0 && m.changelog && (
              <section>
                <h3>本次更新</h3>
                <p className="plugin-notes">{m.changelog}</p>
              </section>
            )}
          </>
        )}
        <footer>
          <button disabled={busy} onClick={close}>
            取消
          </button>
          <button
            disabled={busy}
            className={remove ? "danger" : "primary"}
            onClick={() => accept(item, remove)}
          >
            {busy ? "处理中…" : action}
          </button>
        </footer>
      </Overlay>
    );
  }
  function details() {
    if (!open) return null;
    const { old: p, group } = open;
    const item = p?.current ?? group?.item;
    if (!item) return null;
    const m = item.manifest,
      Icon = iconFor(m),
      plan = p && planOf(p),
      state = p && m.view === "native" && p.enabled ? stateOf(m) : undefined,
      reason =
        !p && group
          ? incompatibility(m, target) ||
            (!usable(m, windows) ? "仅支持 Windows 客户端" : "")
          : "";
    const meta = [
      kindText(m),
      p && (status(p)?.[0] ?? "已启用"),
      "v" + m.version,
    ].filter(Boolean);
    return (
      <Drawer close={() => view(undefined)}>
        <header className="plugin-head">
          <span className="plugin-icon">
            <Icon />
          </span>
          <div>
            <h2>{m.name}</h2>
            <small>{meta.join(" · ")}</small>
          </div>
        </header>
        <p>{description(m)}</p>
        {error && <small role="alert">{error}</small>}
        {p?.blocked && <small role="alert">{p.blocked}，配置已保留</small>}
        {state?.error && (
          <small role="alert">
            {nativeText[state.state]} · {state.error}
          </small>
        )}
        {p && <BackgroundError plugin={p} />}
        {windows && m.id === shortcutID && (
          <small>关闭按键重映射会停用本机所有映射并保留规则。</small>
        )}
        {(plan || (!p && group)) && (
          <div className="plugin-actions" inert={busy}>
            {plan && (
              <button
                className="primary"
                disabled={!!fetching}
                onClick={() => void choose(plan.item)}
              >
                {fetching === m.id
                  ? "正在下载…"
                  : "更新到 " + plan.item.manifest.version}
              </button>
            )}
            {!p && group && (
              <button
                className="primary"
                aria-label={reason || "安装 · " + m.name}
                disabled={!!reason || !!fetching}
                onClick={() => void choose(group.item)}
              >
                {reason || (fetching === m.id ? "正在下载…" : "安装")}
              </button>
            )}
          </div>
        )}
        {p && !p.blocked && choosesProxy(m) && (
          <NetworkChoice
            value={p.network}
            disabled={busy}
            choose={(network) => change(p, { ...p, network })}
          />
        )}
        {m.permissions.length > 0 && (
          <section>
            <h3>权限</h3>
            {m.permissions.map((k) => (
              <div className="plugin-fact permission" key={k}>
                <span>{permissionText(k, m)}</span>
                {p && <span>{p.grants.includes(k) ? "已允许" : "未允许"}</span>}
              </div>
            ))}
            {p && !p.blocked && (
              <button
                aria-label={
                  (p.grants.length ? "收回权限" : "授权") + " · " + m.name
                }
                onClick={() =>
                  change(p, {
                    ...p,
                    grants: p.grants.length ? [] : [...m.permissions],
                  })
                }
              >
                {p.grants.length ? "收回权限" : "授权"}
              </button>
            )}
          </section>
        )}
        {p && !p.blocked && space && (
          <PluginHotkeys plugin={p} slot={space.slot} />
        )}
        {m.permissions.includes("sync") && space?.pluginData && (
          <section>
            <h3>同步数据</h3>
            <p>
              保存在空间服务器上，账号内的设备共用一份。卸载插件不会删除它。
            </p>
            <button
              className="danger"
              aria-label={"清除同步数据 · " + m.name}
              onClick={() => void clear(item)}
            >
              清除同步数据
            </button>
            {cleared && <small role="status">{cleared}</small>}
          </section>
        )}
        {!!group?.versions.length && (
          <section>
            <h3>版本记录</h3>
            {group.versions.map((v) => {
              const no = incompatibility(v.manifest, target);
              return (
                <div className="plugin-version" key={v.manifest.version}>
                  <b>{v.manifest.version}</b>
                  <span>
                    {p?.current.manifest.version === v.manifest.version
                      ? "当前安装" + (v.manifest.changelog ? " · " : "")
                      : no
                        ? no + " · "
                        : ""}
                    {v.manifest.changelog}
                  </span>
                </div>
              );
            })}
          </section>
        )}
        <section>
          <h3>详细信息</h3>
          <div className="plugin-fact">
            <span>标识</span>
            <code>{m.id}</code>
          </div>
          <div className="plugin-fact">
            <span>适用平台</span>
            <span>{platformDetail(m)}</span>
          </div>
          <div className="plugin-fact">
            <span>SHA-256</span>
            <code>{item.fingerprint}</code>
          </div>
        </section>
        {p && (
          <div className="plugin-actions" inert={busy}>
            {!p.blocked && (
              <button onClick={() => change(p, { ...p, enabled: !p.enabled })}>
                {p.enabled ? "停用" : "启用"}
              </button>
            )}
            <button
              className="danger"
              aria-label={"卸载 · " + m.name}
              onClick={() => set({ item: p.current, remove: true })}
            >
              卸载
            </button>
          </div>
        )}
      </Drawer>
    );
  }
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
                if (f.size > 3_000_000) throw Error("插件包过大");
                const item = await verify(
                  JSON.parse(await f.text()) as Package,
                );
                const reason = incompatibility(item.manifest, target);
                if (reason) throw Error(reason);
                if (!usable(item.manifest, windows))
                  throw Error("仅支持 Windows 客户端");
                fail("");
                set({ item });
              } catch (e) {
                report(e);
              }
            }}
          />
        </label>
        <details className="plugin-settings" ref={settings}>
          <summary aria-label="插件设置" title="插件设置">
            <Settings2 />
          </summary>
          <div className="plugin-menu">
            {!catalog.source && (
              <button
                disabled={catalog.busy || busy}
                onClick={() => catalog.refresh(catalog.official, true)}
              >
                {catalog.busy ? "检查中…" : "启用在线检查"}
              </button>
            )}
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
              显示其他平台的插件
            </label>
            <small>
              {catalog.source
                ? "启动后、打开插件中心时和每 6 小时自动检查。"
                : "在线检查已关闭。"}
              插件按空间安装，每个空间分别管理。
            </small>
            <h3>插件来源</h3>
            <small>{catalog.source || "仅内置目录"}</small>
            <input
              aria-label="注册表地址"
              placeholder="https://example.org/registry.json"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <div className="plugin-actions">
              <button
                disabled={busy || !url}
                onClick={() => {
                  shut();
                  void catalog.refresh(url, true);
                }}
              >
                读取市场
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  shut();
                  void catalog.refresh("", true);
                }}
              >
                恢复内置市场
              </button>
              <button
                onClick={() => {
                  shut();
                  void catalog.refresh(catalog.official, true);
                }}
              >
                使用官方市场
              </button>
            </div>
          </div>
        </details>
      </header>
      <div className="plugin-tabs">
        {(["已安装", "发现"] as const).map((name) => (
          <button
            key={name}
            aria-label={name}
            aria-pressed={current === name}
            onClick={() => switchTab(name)}
          >
            {name}
            {name === "已安装" && catalog.plans.length > 0 && (
              <span className="count" title="可更新">
                {catalog.plans.length}
              </span>
            )}
          </button>
        ))}
        <small role="status">{catalog.message}</small>
        {catalog.source && (
          <button
            className="check"
            disabled={catalog.busy || busy}
            onClick={() => void catalog.refresh()}
          >
            <RefreshCw className={catalog.busy ? "spin" : undefined} />
            {catalog.busy ? "检查中…" : "检查更新"}
          </button>
        )}
      </div>
      {!!store.quarantine?.length && (
        <small>
          隔离了 {store.quarantine.length}{" "}
          个异常插件，已保留原始数据，下次启动重试。
        </small>
      )}
      {error && !shown && <p role="alert">{error}</p>}
      {current === "已安装" && (
        <>
          {catalog.plans.length > 0 && (
            <div className="plugin-banner">
              <span>
                <b>{catalog.plans.length} 个插件有新版本</b>{" "}
                {catalog.plans
                  .map(
                    (r) => r.item.manifest.name + " " + r.item.manifest.version,
                  )
                  .join("、")}
                {catalog.plans.length > catalog.safe.length
                  ? "。部分更新需要重新确认权限，请单独更新。"
                  : ""}
              </span>
              {catalog.safe.length > 0 && (
                <button
                  className="primary"
                  disabled={busy || catalog.updating}
                  onClick={() => void catalog.batch()}
                >
                  {catalog.updating
                    ? "正在更新…"
                    : catalog.safe.length === catalog.plans.length
                      ? "全部更新"
                      : `更新 ${catalog.safe.length} 个已授权插件`}
                </button>
              )}
            </div>
          )}
          {installed.length > 0 ? (
            <ul className="installed-rows">
              {installed.map((p) => {
                const m = p.current.manifest,
                  Icon = iconFor(m),
                  plan = planOf(p),
                  st = status(p),
                  kind = kindText(m),
                  limit = platformLimit(m),
                  run =
                    m.view === "native" && p.enabled ? stateOf(m) : undefined;
                const merged = successor(m.id, p.current.fingerprint);
                // Problems replace the description so they stay visible.
                const fault = p.blocked
                  ? p.blocked + "，配置已保留"
                  : run?.state === "failed" && run.error
                    ? run.error
                    : "";
                return (
                  <li key={m.id} onClick={() => view(m.id)}>
                    <span className="plugin-icon">
                      <Icon />
                    </span>
                    <div className="plugin-info">
                      <div className="plugin-name">
                        <b>{m.name}</b>
                        {kind && <span className="tag">{kind}</span>}
                        {limit && <span className="tag">{limit}</span>}
                        {st && <span className={"tag " + st[1]}>{st[0]}</span>}
                      </div>
                      {fault ? (
                        <small className="warn" role="alert">
                          {fault}
                        </small>
                      ) : merged ? (
                        <small>
                          已并入「{merged}」，安装或更新「{merged}
                          」后自动迁移设置。
                        </small>
                      ) : (
                        <small>{description(m)}</small>
                      )}
                    </div>
                    <div
                      className="plugin-side"
                      inert={busy}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <small>{m.version}</small>
                      {plan && (
                        <button
                          aria-label={"升级 · " + m.name}
                          disabled={!!fetching}
                          onClick={() => void choose(plan.item)}
                        >
                          {fetching === m.id
                            ? "正在下载…"
                            : "更新到 " + plan.item.manifest.version}
                        </button>
                      )}
                      {!p.blocked && (
                        <button
                          className="switch"
                          aria-pressed={p.enabled}
                          aria-label={
                            (p.enabled ? "停用" : "启用") + " · " + m.name
                          }
                          title={p.enabled ? "已启用" : "已停用"}
                          onClick={() =>
                            change(p, { ...p, enabled: !p.enabled })
                          }
                        />
                      )}
                      <button
                        className="more"
                        aria-label={"详情 · " + m.name}
                        title="详情"
                        onClick={() => view(m.id)}
                      >
                        <Ellipsis />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="plugin-empty">
              {search ? "没有匹配的插件。" : "还没有安装插件。"}
              {!search && (
                <button onClick={() => switchTab("发现")}>去发现</button>
              )}
            </p>
          )}
        </>
      )}
      {current === "发现" && (
        <>
          <ul className="plugin-cards">
            {results.map(({ item }) => {
              const m = item.manifest,
                Icon = iconFor(m);
              const old = store.plugins.find(
                (p) => p.current.manifest.id === m.id,
              );
              const reason =
                incompatibility(m, target) ||
                (!usable(m, windows) ? "仅支持 Windows 客户端" : "");
              return (
                <li key={m.id + item.fingerprint} onClick={() => view(m.id)}>
                  <header className="plugin-head">
                    <span className="plugin-icon">
                      <Icon />
                    </span>
                    <div>
                      <b>{m.name}</b>
                      <small>
                        {[kindText(m), m.version].filter(Boolean).join(" · ")}
                      </small>
                    </div>
                  </header>
                  <p>{description(m)}</p>
                  <footer>
                    <small>{platformLimit(m) || "所有平台"}</small>
                    {old ? (
                      <small className={progress(old)[1]} role="status">
                        {progress(old)[0]}
                      </small>
                    ) : (
                      <button
                        className="primary"
                        aria-label={"安装 · " + m.name}
                        disabled={busy || !!reason || !!fetching}
                        onClick={(e) => {
                          e.stopPropagation();
                          void choose(item);
                        }}
                      >
                        {reason || (fetching === m.id ? "正在下载…" : "安装")}
                      </button>
                    )}
                  </footer>
                </li>
              );
            })}
          </ul>
          {!results.length && <p className="plugin-empty">没有匹配的插件。</p>}
        </>
      )}
      {details()}
      {pending && confirm(pending.item, pending.remove)}
    </div>
  );
}
