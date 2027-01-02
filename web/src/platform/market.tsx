import { t, said } from "../i18n";
import { windows } from "./transport";
import { useContext, useEffect, useRef, useState } from "react";
import { ServiceContext } from "./services";
import { clearSync, syncKey } from "./sync";
import { forgetSecrets } from "./vault";
import { hotkeyList } from "./hotkeys";
import { useBackgroundError } from "./background";
import { PluginHotkeys } from "./hotkey-settings";
import { invoke } from "./invoke";
import {
  Check,
  CircleAlert,
  ClipboardCopy,
  ClipboardPaste,
  Database,
  FileText,
  Globe,
  Keyboard,
  LockKeyhole,
  MonitorSmartphone,
  PackageOpen,
  QrCode,
  RefreshCw,
  Replace,
  Search,
  Settings2,
  TriangleAlert,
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
  brief,
  findable,
  incompatibility,
  systems,
  shortcutID,
  permissions,
  verify,
  hasProgram,
  weigh,
  sizeText,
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
import { SystemLogo } from "./logos";
import type { Network } from "../updates";

// What a permission allows, naming the services it covers.
export function permissionText(k: Permission, m: Verified["manifest"]) {
  if (k === "services" && (m.view === "web" || m.view === "native"))
    return t("访问账号内设备的 {0} 服务", (m.services ?? []).join(t("、")));
  if (k === "hotkeys" && (m.view === "web" || m.view === "native"))
    return t(
      "注册全局快捷键 {0}，按下时通知此插件{1}",
      hotkeyList(m),
      nativeHost ? "" : t("（只在电脑上生效）"),
    );
  return said(permissions[k]);
}
type Manifest = Verified["manifest"];
// A native plugin without a program for this device runs only its view.
const kindText = (m: Manifest) =>
  m.view === "script"
    ? t("脚本")
    : m.view === "web"
      ? t("网页")
      : m.view === "native"
        ? hasProgram(m, target)
          ? t("本机程序")
          : t("网页")
        : "";
function sizeDetail(item: Offer) {
  const { page, program, total } = weigh(item, target);
  return program
    ? t(
        "{0}（程序 {1}，页面 {2}）",
        sizeText(total),
        sizeText(program),
        sizeText(page),
      )
    : sizeText(total);
}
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
  secret: LockKeyhole,
  background: AppWindow,
  notifications: Bell,
  hotkeys: Command,
};
const names = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  web: t("浏览器"),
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
  if (list.length === 1) return t("仅 {0}", names[list[0]]);
  const desktop = ["windows", "macos", "linux"] as const;
  if (desktop.every((k) => list.includes(k)) && !list.includes("android"))
    return list.includes("web") ? t("电脑和浏览器") : t("电脑");
  return list.map((k) => names[k]).join(t("、"));
}
// The systems a plugin runs on, as logos; browsers have a globe.
function PlatformLogos({ m }: { m: Manifest }) {
  const list = platformsOf(m);
  return (
    <span
      className="plugin-platforms"
      role="img"
      aria-label={platformLimit(m) || t("所有平台")}
    >
      {(["windows", "macos", "linux", "android", "web"] as const)
        .filter((k) => list.includes(k))
        .map((k) => (
          <span key={k} title={names[k]}>
            {k === "web" ? <Globe /> : <SystemLogo platform={k} />}
          </span>
        ))}
    </span>
  );
}
const platformDetail = (m: Manifest) =>
  platformsOf(m)
    .map((k) => names[k])
    .join(t("、")) +
  (m.architectures ? "（" + m.architectures.join(t("、")) + "）" : "");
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
      <h3>{t("网络")}</h3>
      {(
        [
          [
            undefined,
            t("跟随 AnyPath"),
            t(
              "AnyPath 当前{0}",
              enabled ? t("使用代理 {0}", address) : t("直连"),
            ),
          ],
          [
            "proxy",
            t("走代理"),
            address || t("先在「设置」的「网络代理」里填写代理地址"),
          ],
          ["direct", t("直连"), t("不使用代理")],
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
    ? t("通过侧栏的键盘图标管理 Windows 全局快捷键。")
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
  const services = useContext(ServiceContext);
  const space = services?.sync;
  // Synced data stays on the space server after uninstalling; this removes it
  // for every device (openspec/changes/pomodoro-plugin).
  async function clear(item: Offer) {
    if (
      !space ||
      !window.confirm(
        t(
          "清除「{0}」的同步数据？账号内所有设备上的这份数据都会删除，无法恢复。",
          item.manifest.name,
        ),
      )
    )
      return;
    tell("");
    try {
      await clearSync(space, syncKey(item.fingerprint, item.manifest.id));
      tell(t("已清除同步数据"));
    } catch (e) {
      tell(e instanceof Error ? said(e.message) : t("清除失败"));
    }
  }
  // Opening the plugin center checks for updates (throttled by the catalog).
  const visit = useRef(catalog.visit);
  useEffect(() => visit.current(), []);
  const report = (e: unknown) =>
    fail(said(e instanceof Error ? e.message : String(e)));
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
    ) {
      set(undefined);
      if (
        !next &&
        services?.vault &&
        old.current.manifest.permissions.includes("secret")
      )
        await forgetSecrets(
          services.vault,
          syncKey(old.current.fingerprint, old.current.manifest.id),
        ).catch(report);
    }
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
        throw Error(t("名称已被占用"));
      const reason = incompatibility(m, target);
      if (reason) throw Error(reason);
      if (old && old.current.fingerprint !== item.fingerprint)
        throw Error(t("发布者不匹配"));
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
          if (taken)
            throw Error(t("服务名冲突：{0} 已由「{1}」提供", taken, o.name));
        }
      const entry = install(item, old);
      if (old && !replaced.length) return change(old, entry);
      if (!old && store.plugins.length - replaced.length >= maxPlugins)
        throw Error(t("已达到插件数量上限"));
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
          report(Error(t("此设备无法保存网页插件")));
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
      match(findable(p.manifest)) &&
      (all ||
        (!incompatibility(p.manifest, target) && usable(p.manifest, windows))),
  );
  const installed = store.plugins.filter(
    (p) =>
      (all ||
        (usable(p.current.manifest, windows) &&
          p.blocked !== "不支持当前平台")) &&
      match(findable(p.current.manifest)),
  );
  const current = tab ?? (store.plugins.length ? "已安装" : "发现");
  const planOf = (p: Installed) => catalog.plans.find((r) => r.old === p);
  const stateOf = (m: Manifest) => states?.find((s) => s.id === m.id);
  // One word; failures and reasons are spelled out in details. Cards leave
  // out what goes without saying: running, and off, which their group says.
  function status(p: Installed): [string, string] | undefined {
    const m = p.current.manifest;
    if (p.blocked) return [t("已暂停"), "warn"];
    if (!p.enabled) return [t("已停用"), "off"];
    if (!authorized(p)) return [t("未授权"), "warn"];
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
    if (s?.state === "failed") return [t("无法运行"), "warn"];
    if (s?.state === "downloading" || s?.state === "starting")
      return [stateText(s), "wait"];
    return !s && added === m.id
      ? [t("正在安装"), "wait"]
      : [t("已安装"), "done"];
  }
  // What needs the user comes first, what is switched off last. A plugin that
  // is off waits with its update until it is used again.
  const place = (id: string) => {
    const at = store.sidebarOrder.indexOf("plugin:" + id);
    return at < 0 ? Infinity : at;
  };
  const sections = (
    [
      [t("需要处理"), "act"],
      [t("使用中"), "use"],
      [t("已停用"), "off"],
    ] as const
  )
    .map(([title, group]) => ({
      title,
      group,
      list: installed
        .filter((p) => groupOf(p) === group)
        .sort((a, b) => {
          const x = place(a.current.manifest.id),
            y = place(b.current.manifest.id);
          return x === y ? 0 : x - y;
        }),
    }))
    .filter((s) => s.list.length > 0);
  function groupOf(p: Installed) {
    const m = p.current.manifest;
    if (p.blocked) return "act";
    if (!p.enabled) return "off";
    return planOf(p) ||
      !authorized(p) ||
      (m.view === "native" && stateOf(m)?.state === "failed") ||
      successor(m.id, p.current.fingerprint)
      ? "act"
      : "use";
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
        ? t("卸载")
        : !from
          ? t("安装")
          : order === 0
            ? t("重新安装")
            : order > 0
              ? t("升级")
              : t("降级"),
      action = remove
        ? t("卸载")
        : !from || order === 0
          ? verb
          : t("{0}到 {1}", verb, m.version),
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
              t("可显示任意界面并访问互联网"),
              t("AnyPath 不审查其行为。只安装你信任的发布者的插件。"),
            ]
          : m.view === "script"
            ? [t("在隔离环境中运行"), t("请勿在插件中输入密码或密钥。")]
            : hasProgram(m, target)
              ? [
                  t("会在本机运行程序"),
                  t(
                    "可以读写本机用户可访问的全部文件。{0}",
                    choosesProxy(m) ? t("程序会访问互联网。") : "",
                  ),
                ]
              : undefined,
      close = () => {
        if (!busy) set(undefined);
      };
    return (
      <Overlay
        close={close}
        label={t("{0}「{1}」", verb, m.name)}
        className="plugin-confirm"
      >
        <header className="plugin-head">
          <span className="plugin-icon">
            <Icon />
          </span>
          <div>
            <h2>{t("{0}「{1}」", verb, m.name)}</h2>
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
              {t(
                "卸载后将清除此插件在本空间保存的数据。{0}",
                item.manifest.permissions.includes("sync") &&
                  t("同步数据保留在空间服务器上，可在插件详情中清除。"),
              )}
              {item.manifest.permissions.includes("secret") &&
                " " +
                  t("本机加密保存的内容会一起删除，没有同步或备份就无法找回。")}
            </b>
          </p>
        ) : (
          <>
            <details>
              <summary className="plugin-signer" title={t("查看签名指纹")}>
                <Check />
                {item.fingerprint === businessPublisher
                  ? t("AnyPath 官方发布者 · 签名有效")
                  : t("签名有效")}
              </summary>
              <div>
                <code>{m.id}</code>
                <code>{item.fingerprint.match(/.{1,8}/g)?.join(" ")}</code>
                <p>
                  {t(
                    "可与发布者核对。签名能证明包未被篡改，不能证明作者身份。",
                  )}
                </p>
              </div>
            </details>
            {retyped && (
              <p className="callout danger">
                <CircleAlert />
                <b>{t("插件类型改变，升级后将清除它在本空间保存的数据。")}</b>
              </p>
            )}
            {replacedBy(item, store.plugins).map((r) => (
              <p className="callout info" key={r.current.manifest.id}>
                <Replace />
                <span>
                  {t(
                    "将取代「{0}」，其设置和数据由新插件接管。",
                    r.current.manifest.name,
                  )}
                </span>
              </p>
            ))}
            <section>
              <h3>{t("权限")}</h3>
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
                              ? t("需重新授权")
                              : t("新增")}
                          </small>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>{t("无需数据权限")}</p>
              )}
            </section>
            {from && order !== 0 && m.changelog && (
              <section>
                <h3>{t("本次更新")}</h3>
                <p className="plugin-notes">{m.changelog}</p>
              </section>
            )}
          </>
        )}
        <footer>
          <button disabled={busy} onClick={close}>
            {t("取消")}
          </button>
          <button
            disabled={busy}
            className={remove ? "danger" : "primary"}
            onClick={() => accept(item, remove)}
          >
            {busy ? t("处理中…") : action}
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
          ? said(incompatibility(m, target)) ||
            (!usable(m, windows) ? t("仅支持 Windows 客户端") : "")
          : "";
    const meta = [
      kindText(m),
      p && (status(p)?.[0] ?? t("已启用")),
      "v" + m.version,
    ].filter(Boolean);
    return (
      <Overlay
        close={() => view(undefined)}
        label={m.name}
        closeLabel={t("关闭详情")}
        className="plugin-details"
      >
        <header className="plugin-head">
          <span className="plugin-icon">
            <Icon />
          </span>
          <div>
            <h2>{m.name}</h2>
            <small>{meta.join(" · ")}</small>
          </div>
        </header>
        <div className="details-body">
          <p>{description(m)}</p>
          {error && <small role="alert">{error}</small>}
          {p?.blocked && (
            <small role="alert">{t("{0}，配置已保留", said(p.blocked))}</small>
          )}
          {state?.error && (
            <small role="alert">
              {nativeText[state.state]} · {state.error}
            </small>
          )}
          {p && <BackgroundError plugin={p} />}
          {windows && m.id === shortcutID && (
            <small>{t("关闭按键重映射会停用本机所有映射并保留规则。")}</small>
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
                    ? t("正在下载…")
                    : t("更新到 {0}", plan.item.manifest.version)}
                </button>
              )}
              {!p && group && (
                <button
                  className="primary"
                  aria-label={reason || t("安装 · {0}", m.name)}
                  disabled={!!reason || !!fetching}
                  onClick={() => void choose(group.item)}
                >
                  {reason || (fetching === m.id ? t("正在下载…") : t("安装"))}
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
              <h3>{t("权限")}</h3>
              {m.permissions.map((k) => (
                <div className="plugin-fact permission" key={k}>
                  <span>{permissionText(k, m)}</span>
                  {p && (
                    <span>
                      {p.grants.includes(k) ? t("已允许") : t("未允许")}
                    </span>
                  )}
                </div>
              ))}
              {p && !p.blocked && (
                <button
                  aria-label={
                    (p.grants.length ? t("收回权限") : t("授权")) +
                    " · " +
                    m.name
                  }
                  onClick={() =>
                    change(p, {
                      ...p,
                      grants: p.grants.length ? [] : [...m.permissions],
                    })
                  }
                >
                  {p.grants.length ? t("收回权限") : t("授权")}
                </button>
              )}
            </section>
          )}
          {p && !p.blocked && space && (
            <PluginHotkeys plugin={p} slot={space.slot} />
          )}
          {m.permissions.includes("sync") && space?.pluginData && (
            <section>
              <h3>{t("同步数据")}</h3>
              <p>
                {t(
                  "保存在空间服务器上，账号内的设备共用一份。卸载插件不会删除它。",
                )}
              </p>
              <button
                className="danger"
                aria-label={t("清除同步数据 · {0}", m.name)}
                onClick={() => void clear(item)}
              >
                {t("清除同步数据")}
              </button>
              {cleared && <small role="status">{cleared}</small>}
            </section>
          )}
          {!!group?.versions.length && (
            <section>
              <h3>{t("版本记录")}</h3>
              {group.versions.map((v) => {
                const no = said(incompatibility(v.manifest, target));
                return (
                  <div className="plugin-version" key={v.manifest.version}>
                    <b>{v.manifest.version}</b>
                    <span>
                      {p?.current.manifest.version === v.manifest.version
                        ? t("当前安装") + (v.manifest.changelog ? " · " : "")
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
            <h3>{t("详细信息")}</h3>
            <div className="plugin-fact">
              <span>{t("标识")}</span>
              <code>{m.id}</code>
            </div>
            <div className="plugin-fact">
              <span>{t("适用平台")}</span>
              <span>{platformDetail(m)}</span>
            </div>
            {!reason && (
              <div className="plugin-fact">
                <span>{t("大小")}</span>
                <span>{sizeDetail(item)}</span>
              </div>
            )}
            <div className="plugin-fact">
              <span>SHA-256</span>
              <code>{item.fingerprint}</code>
            </div>
          </section>
          {p && (
            <div className="plugin-actions" inert={busy}>
              {!p.blocked && (
                <button
                  onClick={() => change(p, { ...p, enabled: !p.enabled })}
                >
                  {p.enabled ? t("停用") : t("启用")}
                </button>
              )}
              <button
                className="danger"
                aria-label={t("卸载 · {0}", m.name)}
                onClick={() => set({ item: p.current, remove: true })}
              >
                {t("卸载")}
              </button>
            </div>
          )}
        </div>
      </Overlay>
    );
  }
  return (
    <div className="market" aria-busy={busy}>
      <header>
        <label>
          <Search />
          <input
            placeholder={t("搜索插件")}
            aria-label={t("搜索插件")}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <label className="import-package">
          <PackageOpen />
          {t("导入插件")}
          <input
            disabled={busy}
            type="file"
            accept=".json"
            aria-label={t("导入插件")}
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (!f) return;
              try {
                if (f.size > 3_000_000) throw Error(t("插件包过大"));
                const item = await verify(
                  JSON.parse(await f.text()) as Package,
                );
                const reason = incompatibility(item.manifest, target);
                if (reason) throw Error(reason);
                if (!usable(item.manifest, windows))
                  throw Error(t("仅支持 Windows 客户端"));
                fail("");
                set({ item });
              } catch (e) {
                report(e);
              }
            }}
          />
        </label>
        <details className="plugin-settings" ref={settings}>
          <summary aria-label={t("插件设置")} title={t("插件设置")}>
            <Settings2 />
          </summary>
          <div className="plugin-menu">
            {!catalog.source && (
              <button
                disabled={catalog.busy || busy}
                onClick={() => catalog.refresh(catalog.official, true)}
              >
                {catalog.busy ? t("检查中…") : t("启用在线检查")}
              </button>
            )}
            <label>
              <input
                type="checkbox"
                checked={!!store.auto}
                onChange={(e) => save({ ...store, auto: e.target.checked })}
              />
              {t("自动更新已授权插件")}
            </label>
            <label>
              <input
                type="checkbox"
                checked={all}
                onChange={(e) => showAll(e.target.checked)}
              />
              {t("显示其他平台的插件")}
            </label>
            <small>
              {t(
                "{0}插件按空间安装，每个空间分别管理。",
                catalog.source
                  ? t("启动后、打开插件中心时和每 6 小时自动检查。")
                  : t("在线检查已关闭。"),
              )}
            </small>
            <h3>{t("插件来源")}</h3>
            <small>{catalog.source || t("仅内置目录")}</small>
            <input
              aria-label={t("注册表地址")}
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
                {t("读取市场")}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  shut();
                  void catalog.refresh("", true);
                }}
              >
                {t("恢复内置市场")}
              </button>
              <button
                onClick={() => {
                  shut();
                  void catalog.refresh(catalog.official, true);
                }}
              >
                {t("使用官方市场")}
              </button>
            </div>
          </div>
        </details>
      </header>
      <div className="plugin-tabs">
        {(["已安装", "发现"] as const).map((name) => (
          <button
            key={name}
            aria-label={t(name)}
            aria-pressed={current === name}
            onClick={() => switchTab(name)}
          >
            {t(name)}
            {name === "已安装" && catalog.plans.length > 0 && (
              <span className="count" title={t("可更新")}>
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
            {catalog.busy ? t("检查中…") : t("检查更新")}
          </button>
        )}
      </div>
      {!!store.quarantine?.length && (
        <small>
          {t(
            "隔离了 {0} 个异常插件，已保留原始数据，下次启动重试。",
            store.quarantine.length,
          )}
        </small>
      )}
      {error && !shown && <p role="alert">{error}</p>}
      {current === "已安装" && (
        <>
          {catalog.plans.length > 0 && (
            <div className="plugin-banner">
              <span>
                <b>{t("{0} 个插件有新版本", catalog.plans.length)}</b>{" "}
                {catalog.plans
                  .map(
                    (r) => r.item.manifest.name + " " + r.item.manifest.version,
                  )
                  .join(t("、"))}
                {catalog.plans.length > catalog.safe.length
                  ? t("。部分更新需要重新确认权限，请单独更新。")
                  : ""}
              </span>
              {catalog.safe.length > 0 && (
                <button
                  className="primary"
                  disabled={busy || catalog.updating}
                  onClick={() => void catalog.batch()}
                >
                  {catalog.updating
                    ? t("正在更新…")
                    : catalog.safe.length === catalog.plans.length
                      ? t("全部更新")
                      : t("更新 {0} 个已授权插件", catalog.safe.length)}
                </button>
              )}
            </div>
          )}
          {installed.length > 0 ? (
            sections.map((s) => (
              <section className="installed-group" key={s.group}>
                <h2>
                  {s.title} <small>{s.list.length}</small>
                </h2>
                <ul className={"installed-rows " + s.group}>
                  {s.list.map((p) => {
                    const m = p.current.manifest,
                      Icon = iconFor(m),
                      plan = planOf(p),
                      st = status(p),
                      run =
                        m.view === "native" && p.enabled
                          ? stateOf(m)
                          : undefined;
                    const merged = successor(m.id, p.current.fingerprint);
                    // Problems replace the description so they stay visible.
                    const fault = p.blocked
                      ? t("{0}，配置已保留", said(p.blocked))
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
                            {/* The click reaches the card, which opens. */}
                            <button aria-label={t("详情 · {0}", m.name)}>
                              <b>{m.name}</b>
                            </button>
                            {st && st[1] !== "run" && st[1] !== "off" && (
                              <span className={"tag " + st[1]}>{st[0]}</span>
                            )}
                          </div>
                          {fault ? (
                            <small className="warn" role="alert">
                              {fault}
                            </small>
                          ) : merged ? (
                            <small>
                              {t(
                                "已并入「{0}」，安装或更新「{1}」后自动迁移设置。",
                                merged,
                                merged,
                              )}
                            </small>
                          ) : (
                            <small>
                              {plan
                                ? t("有新版本 {0}", plan.item.manifest.version)
                                : brief(m)}
                            </small>
                          )}
                        </div>
                        <div
                          className="plugin-side"
                          inert={busy}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {plan && (
                            <button
                              aria-label={t("升级 · {0}", m.name)}
                              disabled={!!fetching}
                              onClick={() => void choose(plan.item)}
                            >
                              {fetching === m.id ? t("正在下载…") : t("更新")}
                            </button>
                          )}
                          {!p.blocked && (
                            <button
                              className="switch"
                              aria-pressed={p.enabled}
                              aria-label={
                                (p.enabled ? t("停用") : t("启用")) +
                                " · " +
                                m.name
                              }
                              title={p.enabled ? t("已启用") : t("已停用")}
                              onClick={() =>
                                change(p, { ...p, enabled: !p.enabled })
                              }
                            />
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          ) : (
            <p className="plugin-empty">
              {search ? t("没有匹配的插件。") : t("还没有安装插件。")}
              {!search && (
                <button onClick={() => switchTab("发现")}>{t("去发现")}</button>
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
                said(incompatibility(m, target)) ||
                (!usable(m, windows) ? t("仅支持 Windows 客户端") : "");
              return (
                <li key={m.id + item.fingerprint} onClick={() => view(m.id)}>
                  <header className="plugin-head">
                    <span className="plugin-icon">
                      <Icon />
                    </span>
                    <div>
                      <b>{m.name}</b>
                      <small>
                        {[
                          kindText(m),
                          m.version,
                          !reason && sizeText(weigh(item, target).total),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </div>
                  </header>
                  <p>{description(m)}</p>
                  <footer>
                    <PlatformLogos m={m} />
                    {old ? (
                      <small className={progress(old)[1]} role="status">
                        {progress(old)[0]}
                      </small>
                    ) : (
                      <button
                        className="primary"
                        aria-label={t("安装 · {0}", m.name)}
                        disabled={busy || !!reason || !!fetching}
                        onClick={(e) => {
                          e.stopPropagation();
                          void choose(item);
                        }}
                      >
                        {reason ||
                          (fetching === m.id ? t("正在下载…") : t("安装"))}
                      </button>
                    )}
                  </footer>
                </li>
              );
            })}
          </ul>
          {!results.length && (
            <p className="plugin-empty">{t("没有匹配的插件。")}</p>
          )}
        </>
      )}
      {details()}
      {pending && confirm(pending.item, pending.remove)}
    </div>
  );
}
