import { language, t, said } from "./i18n";
import { PluginBoundary } from "./platform/runtime";
import { target } from "./platform/target";
import { shortcutID } from "./platform/sdk";
import { useCatalog, applyStaged } from "./platform/catalog";
import { useIncoming } from "./platform/manager";
import { cachedInfo, probe, type SpaceInfo } from "./platform/workspaces";
import { DeviceAuthorization } from "./platform/authorize";
import { Frame } from "./frame";
import { useEffect, useRef, useState } from "react";
import { slim, stash, sweep, Unsaved } from "./platform/web/packages";
import { createRoot } from "react-dom/client";
import { Menu, X } from "lucide-react";
import { brand, type Page } from "./navigation";
import { Official } from "./platform/official";
import { subscribe } from "./realtime";
import { Connecting } from "./connecting";
import { Settings } from "./settings";
import { Sidebar, sidebarPlugins } from "./sidebar";
import { PluginPage } from "./platform/page";
import {
  authorized,
  entries,
  empty,
  restore,
  type Store,
} from "./platform/modules";

import { Extension } from "./platform/runtime";
import { AccountForm, type Send } from "./platform/account";
import { AccountDevices, useNode } from "./platform/devices";
import { ServiceContext } from "./platform/services";
import { forgetSync, syncKey } from "./platform/sync";
import {
  forgetSecrets,
  hasSecret,
  syncKeyText,
  vaultScope,
} from "./platform/vault";
import { forgetHotkeys, useHotkeys } from "./platform/hotkeys";
import { forgetDevices } from "./platform/background";
import { Backgrounds } from "./platform/web/background";
import { useNativePlugins } from "./platform/native";
import { ServerList } from "./platform/local";
import {
  Enter,
  accountsServer,
  windows,
  bundled,
  rememberSession,
  requestSpace,
  hasSession,
  type Active,
} from "./platform/transport";
import { invoke } from "./platform/invoke";
import { listen } from "@tauri-apps/api/event";
import { trayIcon } from "./platform/tray-icon";
import "./style.css";

class SignedOut extends Error {}
const official = bundled && !!accountsServer;
const desktop = bundled && target.platform !== "android";
const english = language === "en";
// The tray and the dialogs of the shell follow the interface language.
if (desktop)
  void Promise.resolve()
    .then(() => invoke("tray_plugins", { plugins: [], english }))
    .catch(() => {});
const selfHostedKey = "anypath.self-hosted";
const accountKey = (origin: string) => "anypath.account." + origin;
// Removes this device's copy of a space: plugin settings, staged updates and
// plugin data all live under the space slot.
function forgetSpace(slot: string) {
  localStorage.removeItem(slot);
  localStorage.removeItem("plugin-stage:" + slot);
  forgetSync(slot);
  forgetHotkeys(slot);
  forgetDevices(slot);
}
function Shell({ drag }: { drag?: string }) {
  const [active, setActive] = useState<Active>();
  const [incoming, clear] = useIncoming(bundled);
  const [selfHosted, host] = useState(
    () => !official || sessionStorage.getItem(selfHostedKey) === "1",
  );
  const [failure, fail] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (selfHosted || active) return;
    let current = true;
    fail("");
    invoke<string>("open_workspace", { server: accountsServer })
      .then((id) => {
        if (current)
          setActive({
            origin: accountsServer,
            name: "AnyPath",
            id,
          });
      })
      .catch((e) => current && fail(String(e)));
    return () => {
      current = false;
    };
  }, [selfHosted, active, attempt]);
  function leave() {
    if (!active) return;
    void invoke("close_workspace", {
      server: active.origin,
      id: active.id,
    }).catch(() => {});
    if (active.origin === accountsServer) servers();
    setActive(undefined);
  }
  function servers() {
    sessionStorage.setItem(selfHostedKey, "1");
    host(true);
  }
  function home() {
    sessionStorage.removeItem(selfHostedKey);
    fail("");
    host(false);
    if (!selfHosted) retry((n) => n + 1);
  }
  // The official space opens by itself; the saved servers stay reachable.
  if (bundled && !active && !selfHosted)
    return (
      <Connecting
        name="AnyPath"
        failure={failure}
        retry={home}
        leave={servers}
        drag={drag}
      />
    );
  // Native clients always work inside a space; without one they show the
  // saved servers (openspec/changes/remove-local-space).
  if (bundled && !active)
    return (
      <Enter.Provider value={setActive}>
        <div className="login self-hosted" data-tauri-drag-region={drag}>
          <article data-tauri-drag-region={drag && "false"}>
            {brand}
            <ServerList
              incoming={incoming}
              clear={clear}
              official={official ? home : undefined}
            />
          </article>
        </div>
      </Enter.Provider>
    );
  return (
    <Enter.Provider value={setActive}>
      <App
        key={active?.id || "home"}
        active={active}
        leave={leave}
        drag={drag}
        incoming={incoming}
        clear={clear}
      />
    </Enter.Provider>
  );
}
function App({
  drag,
  active,
  leave,
  incoming,
  clear,
}: {
  drag?: string;
  active?: Active;
  leave: () => void;
  incoming: string;
  clear: () => void;
}) {
  const slot = "anypath.v1." + (active ? "space." + active.origin : "remote");
  const [invalid, lock] = useState(false);
  const newest = useRef<Store | undefined>(undefined);
  const [store, setStore] = useState<Store>(empty),
    [ready, loaded] = useState(false);
  const origin = active?.origin || location.origin;
  // Features follow what the space declares, never its address
  // (docs/decisions/0012). The last declaration lets it open offline;
  // undefined while loading, null when unreachable and never seen.
  const [info, setInfo] = useState<SpaceInfo | null | undefined>(() =>
    cachedInfo(origin),
  );
  useEffect(() => {
    let current = true;
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 6000);
    probe(origin, control.signal)
      .then((i) => current && setInfo(i))
      .catch(() => current && setInfo((i) => i ?? null))
      .finally(() => clearTimeout(timer));
    return () => {
      current = false;
      clearTimeout(timer);
      control.abort();
    };
  }, []);
  // An unreachable space that was never seen is assumed current.
  const space = {
    ...(info ?? { accounts: 1 }),
    name: info?.name || active?.name || "AnyPath",
  };
  useEffect(() => {
    Promise.resolve()
      .then(async () => {
        let raw = localStorage.getItem(slot);
        // Plugins of the removed local space move into the first space
        // without settings, once.
        const legacy =
          raw === null ? localStorage.getItem("anypath.v1.local") : null;
        if (legacy !== null) raw = legacy;
        const initial = await restore(raw);
        const next = await applyStaged(slot, initial);
        setStore(next);
        if (next !== initial) {
          if (save(next)) localStorage.removeItem("plugin-stage:" + slot);
        } else if (
          legacy !== null ||
          !raw ||
          JSON.parse(raw).schema !== 2 ||
          // Retired or quarantined plugins left the list: store that.
          JSON.parse(raw).plugins.length !== next.plugins.length
        )
          save(next);
        if (legacy !== null) localStorage.removeItem("anypath.v1.local");
      })
      .catch(() => {
        lock(true);
        setError(t("无法读取插件配置，已暂停写入。请检查存储和插件签名"));
      })
      .finally(() => {
        loaded(true);
        void sweep().catch(() => {});
      });
  }, []);

  const catalog = useCatalog(store, save, ready && !invalid, slot);
  const pages = entries(store, windows);
  const visible = (p: Page) => pages.some((n) => n.id === p);
  function save(next: Store) {
    if (invalid) {
      setError(t("配置损坏，已暂停写入"));
      return false;
    }
    try {
      newest.current = next;
      try {
        localStorage.setItem(slot, JSON.stringify(slim(next)));
      } catch (e) {
        if (!(e instanceof Unsaved)) throw e;
        // A web package has to reach IndexedDB before the list can name it.
        stash(next.plugins)
          .then(() =>
            localStorage.setItem(slot, JSON.stringify(slim(newest.current!))),
          )
          .catch(() => setError(t("未能保存插件包，重启后该插件可能丢失")));
      }
      setStore(next);
      return true;
    } catch {
      setError(t("本机存储空间不足，未保存更改"));
      return false;
    }
  }
  const [auth, setAuth] = useState<boolean | null>(null),
    [offline, setOffline] = useState(false),
    [error, setError] = useState(""),
    [page, select] = useState<Page>("首页"),
    [menu, open] = useState(false),
    [theme, setTheme] = useState(() => {
      try {
        return localStorage.getItem("appearance") || "system";
      } catch {
        return "system";
      }
    }),
    [dataError, report] = useState(""),
    [attempt, again] = useState(0);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("appearance", theme);
    } catch {
      /* Storage may be unavailable in a private webview. */
    }
    // The Android shell colors the strips behind the system bars to match.
    if (target.platform !== "android") return;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const tell = () =>
      void invoke("set_appearance", {
        dark: theme === "dark" || (theme === "system" && system.matches),
      }).catch(() => {});
    tell();
    system.addEventListener("change", tell);
    return () => system.removeEventListener("change", tell);
  }, [theme]);
  function go(p: Page) {
    select(visible(p) ? p : "首页");
    open(false);
    setError("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (incoming && incoming !== "pending" && !active) go("首页");
  }, [incoming]);
  // The tray menu lists the sidebar's plugins and opens them
  // (openspec/changes/tray-plugin-menu).
  const tray =
    auth && ready && !invalid ? sidebarPlugins(pages, store.sidebarOrder) : [];
  // An icon component stays the same for as long as its drawing does.
  const shown = useRef(tray);
  if (
    shown.current.length !== tray.length ||
    tray.some((p, i) => {
      const old = shown.current[i];
      return p.id !== old.id || p.name !== old.name || p.icon !== old.icon;
    })
  )
    shown.current = tray;
  const trayList = shown.current;
  useEffect(() => {
    if (!desktop) return;
    let stale = false;
    void Promise.all(
      trayList.map(async ({ id, name, icon }) => ({
        id,
        name,
        icon: await trayIcon(icon),
      })),
    )
      .then((plugins) => {
        if (!stale) return invoke("tray_plugins", { plugins, english });
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [trayList]);
  useEffect(
    () => () => {
      if (desktop)
        void invoke("tray_plugins", { plugins: [], english }).catch(() => {});
    },
    [],
  );
  const goLatest = useRef(go);
  goLatest.current = go;
  useEffect(() => {
    if (!desktop) return;
    // Hosts without events throw at once; the menu then has no plugins.
    const stop = Promise.resolve()
      .then(() =>
        listen<Page>("tray-open", ({ payload }) => goLatest.current(payload)),
      )
      .catch(() => undefined);
    return () => void stop.then((f) => f?.());
  }, []);
  const shortcutsReady = store.plugins.some(
    (p) => p.current.manifest.id === shortcutID && authorized(p),
  );
  // Key mappings follow the plugin of whichever space is open, so a restart
  // restores them even offline.
  useEffect(() => {
    if (windows && ready)
      void invoke("activate_shortcuts", {
        enabled: shortcutsReady && !invalid,
      }).catch(() => setError(t("无法切换快捷键服务")));
  }, [windows, ready, shortcutsReady, invalid]);
  // Native clients join the account as a device once signed in.
  const node = useNode(active, bundled && !!auth && ready, !!space.mesh);
  // The bar stays quiet while the device network works. Joining happens at
  // every start, so it is only shown when it takes long.
  const mesh = node.report?.status?.mesh;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (mesh !== "joining") return;
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, [mesh]);
  // Native plugins of this space run while it is open and signed in.
  useNativePlugins(active?.origin, store, !!auth && ready && !invalid);
  // Web plugins with background permissions run, and plugins hold their
  // hotkeys, while the space is open and signed in.
  const running = !!auth && ready && !invalid;
  useHotkeys(slot, store, running);
  // Browsers open /device links from anypath-agent login.
  const [authorizing, setAuthorizing] = useState(
    () => !bundled && location.pathname === "/device",
  );
  function reset() {
    rememberSession(origin, false);
    setAuth(false);
    go("首页");
  }
  useEffect(() => {
    if (!auth) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") open(false);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [auth]);
  async function request(
    path: string,
    method = "GET",
    body = "",
    signal?: AbortSignal,
  ) {
    const r = await requestSpace(active, path, method, body, signal);
    if (r.status === 401 && path !== "login" && !signal?.aborted) {
      reset();
      throw new SignedOut(t("请登录"));
    }
    if (!r.ok) throw new Error(said(await r.text()));
    return r;
  }
  // Checks the session at start and whenever the event stream reconnects.
  useEffect(() => {
    if (!ready || auth === false) return;
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    let timer = 0,
      busy = false,
      dirty = false;
    const live = auth ? subscribe(poll, signal, active?.id) : () => false;
    async function poll() {
      if (signal.aborted) return;
      if (busy) {
        dirty = true;
        return;
      }
      busy = true;
      clearTimeout(timer);
      let failed = false;
      try {
        await request("session", "GET", "", signal);
        if (signal.aborted) return;
        report("");
        rememberSession(origin, true);
        setOffline(false);
        setAuth(true);
      } catch (error) {
        if (signal.aborted || error instanceof SignedOut) return;
        failed = true;
        if (auth) setOffline(true);
        else if (auth === null) {
          // A space this client is signed in to stays usable offline.
          if (active && hasSession(origin)) {
            setOffline(true);
            setAuth(true);
          } else if (active) {
            report(t("无法连接空间，请检查网络后重试"));
          } else {
            setAuth(false);
            setError(t("无法读取数据，请检查服务器连接"));
          }
        }
      } finally {
        busy = false;
      }
      if (!signal.aborted && (auth || (active && auth === null && failed))) {
        const delay = dirty ? 0 : live() && !failed ? 60000 : 4000;
        dirty = false;
        timer = window.setTimeout(poll, delay);
      }
    }
    poll();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [auth, ready, attempt]);
  const send: Send = async (path, method, body) => {
    const r = await requestSpace(active, path, method, body);
    return { status: r.status, text: said(await r.text()) };
  };
  // Account mode keeps one account per client. Its data leaves with it.
  async function signedOut() {
    if (vault) await forgetSecrets(vault).catch(() => {});
    rememberSession(origin, false);
    await node.forget();
    forgetSpace(slot);
    localStorage.removeItem(accountKey(origin));
    location.reload();
  }
  function signedIn(email: string) {
    const previous = localStorage.getItem(accountKey(origin));
    localStorage.setItem(accountKey(origin), email);
    know(email);
    if (previous && previous !== email) {
      forgetSpace(slot);
      location.reload();
    } else setAuth(true);
  }
  // Whose secrets this device keeps. Clients signed in before they were
  // remembered by name ask the space once.
  const [account, know] = useState(
    () => localStorage.getItem(accountKey(origin)) ?? "",
  );
  const vault = bundled && account ? vaultScope(slot, account) : undefined;
  useEffect(() => {
    if (!bundled || !auth || account || offline) return;
    request("account")
      .then((r) => r.json())
      .then(({ email }: { email: string }) => {
        localStorage.setItem(accountKey(origin), email.toLowerCase());
        know(email.toLowerCase());
      })
      .catch(() => {});
  }, [auth, account, offline]);
  async function logout() {
    if (vault) {
      const holding: string[] = [];
      for (const p of store.plugins)
        if (
          p.current.manifest.permissions.includes("secret") &&
          (await hasSecret(
            vault,
            syncKey(p.current.fingerprint, p.current.manifest.id),
          ).catch(() => true))
        )
          holding.push(p.current.manifest.name);
      const key = await syncKeyText(vault).catch(() => null);
      const lost = [
        holding.length &&
          t(
            "退出登录会删除本机加密保存的数据：{0}。没有同步或备份的内容将无法找回。",
            holding.join(t("、")),
          ),
        key && t("本机的同步密钥也会删除，请先确认已经抄下。"),
      ].filter(Boolean);
      if (lost.length && !window.confirm(lost.join("\n\n"))) return;
    }
    void action("logout");
  }
  async function action(path: string, body = "") {
    try {
      setError("");
      if (path === "logout") await node.leave(request);
      await request(path, "POST", body);
      if (path === "logout") {
        rememberSession(origin, false);
        void signedOut();
      }
    } catch (e) {
      if (active && path === "logout") reset();
      setError(said((e as Error).message));
    }
  }
  if (!ready || auth === null || info === undefined)
    return (
      <Connecting
        name={active?.name ?? "AnyPath"}
        failure={dataError}
        retry={() => {
          report("");
          again((n) => n + 1);
        }}
        leave={active && leave}
        drag={drag}
      />
    );
  // Servers before the account mode cannot sign this client in.
  if (space.accounts !== 1)
    return (
      <div className="login" data-tauri-drag-region={drag}>
        <article data-tauri-drag-region={drag && "false"}>
          {brand}
          <p>
            {t(
              "此空间的服务端版本过旧，不支持当前客户端登录。请联系空间管理员升级服务端。",
            )}
          </p>
          {active && <button onClick={leave}>{t("切换空间")}</button>}
        </article>
      </div>
    );
  if (!auth)
    return (
      <AccountForm
        space={space}
        send={send}
        done={signedIn}
        other={active ? leave : undefined}
        drag={drag}
      />
    );
  if (authorizing)
    return (
      <DeviceAuthorization
        request={request}
        drag={drag}
        close={() => {
          history.replaceState(null, "", "/");
          setAuthorizing(false);
        }}
      />
    );
  const plugin = pages.find((entry) => entry.id === page)?.plugin;
  // Devices name the services they publish after the plugin that offers them.
  const labels: Record<string, string> = {};
  for (const m of [
    ...catalog.items.map((i) => i.manifest),
    ...store.plugins.map((p) => p.current.manifest),
  ])
    if (m.view === "native")
      for (const s of m.services ?? []) labels[s] = m.name;
  const title = plugin?.current.manifest.name ?? t(page);
  return (
    <main>
      {menu && (
        <button
          className="shade"
          aria-label={t("收起导航")}
          onClick={() => open(false)}
        />
      )}
      <aside className={menu ? "open" : ""} data-tauri-drag-region={drag}>
        {brand}
        <Sidebar
          updates={catalog.plans.length}
          pages={pages}
          page={page}
          go={go}
          order={store.sidebarOrder}
          reorder={(sidebarOrder) => save({ ...store, sidebarOrder })}
        />
      </aside>
      <ServiceContext.Provider
        value={{
          origin,
          mesh: !!space.mesh,
          status: node.report?.status,
          request: (path) => request(path),
          sync: { slot, pluginData: !!space.pluginData, send },
          vault,
        }}
      >
        <Backgrounds store={store} save={save} on={running} />
        <section>
          <header className="bar" data-tauri-drag-region={drag}>
            <button
              className="menu"
              aria-label={t("打开导航")}
              onClick={() => open(true)}
            >
              <Menu />
            </button>
            <h1>{title}</h1>
            {offline ? (
              <span>
                <i />
                {t("离线")}
              </span>
            ) : (
              mesh &&
              mesh !== "online" &&
              (mesh !== "joining" || slow) && (
                <span
                  title={
                    mesh === "joining"
                      ? t("正在加入设备网络，暂时经服务器转发")
                      : t("设备网络未连接，设备之间经服务器转发，速度可能较慢")
                  }
                >
                  <i />
                  {mesh === "joining"
                    ? t("设备网络 连接中")
                    : t("经服务器转发")}
                </span>
              )
            )}
          </header>
          <div className="content">
            {active && incoming && incoming !== "pending" && (
              <button className="notice" onClick={leave}>
                {t("切换空间查看邀请")}
              </button>
            )}
            {(error || dataError) && (
              <button
                className="notice"
                onClick={() => {
                  setError("");
                  report("");
                }}
              >
                {error || dataError}
                <X />
              </button>
            )}
            {plugin ? (
              <PluginBoundary
                key={page + ":" + plugin.current.manifest.version}
                manage={() => go("插件中心")}
              >
                {plugin.current.manifest.view === "page" ? (
                  authorized(plugin) ? (
                    <PluginPage key={page} manifest={plugin.current.manifest} />
                  ) : (
                    <article>{t("权限已撤销，请在插件中心重新授权。")}</article>
                  )
                ) : (
                  <Extension
                    key={plugin.current.manifest.id}
                    plugin={plugin}
                    store={store}
                    save={save}
                  />
                )}
              </PluginBoundary>
            ) : page === "设置" ? (
              <Settings
                theme={theme}
                setTheme={setTheme}
                space={space.name}
                origin={origin}
                switchable={!!active}
                shareable={!!active || location.protocol === "https:"}
                mail={!!space.reset}
                request={request}
                send={send}
                leave={leave}
                logout={() => void logout()}
                deleted={() => void signedOut()}
                passwordChanged={node.join}
              />
            ) : (
              <Official
                catalog={catalog}
                page={page}
                store={store}
                pages={pages}
                save={save}
                go={go}
                devices={
                  <AccountDevices
                    request={request}
                    node={node}
                    native={bundled && !!active}
                    mesh={!!space.mesh}
                    active={active}
                    labels={labels}
                  />
                }
              />
            )}
          </div>
        </section>
      </ServiceContext.Provider>
    </main>
  );
}
// Plugin pages take dropped files (tauri.conf.json, dragDropEnabled). Anywhere
// else the webview would open the file in place of the app.
for (const type of ["dragover", "drop"] as const)
  addEventListener(type, (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "none";
  });
createRoot(document.getElementById("root")!).render(
  <Frame>{(drag) => <Shell drag={drag} />}</Frame>,
);
