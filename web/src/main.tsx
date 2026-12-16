import { PluginBoundary } from "./platform/runtime";
import { target } from "./platform/target";
import { shortcutID, rollback, incompatibility } from "./platform/sdk";
import { useCatalog, applyStaged } from "./platform/catalog";
import { useIncoming } from "./platform/manager";
import { cachedInfo, probe, type SpaceInfo } from "./platform/workspaces";
import { Share } from "./platform/invitation";
import { Frame } from "./frame";
import { useEffect, useRef, useState } from "react";
import { slim, stash, sweep, Unsaved } from "./platform/web/packages";
import { createRoot } from "react-dom/client";
import {
  Search,
  ArrowLeftRight,
  Monitor,
  Menu,
  LogOut,
  X,
  Sun,
  Moon,
} from "lucide-react";
import { brand, Overlay, Palette, type Page } from "./navigation";
import { Official } from "./platform/official";
import { subscribe } from "./realtime";
import { AppUpdates } from "./updates";
import { Sidebar } from "./sidebar";
import { PluginPage } from "./platform/page";
import {
  authorized,
  entries,
  empty,
  restore,
  type Store,
} from "./platform/modules";

import { Extension } from "./platform/runtime";
import { AccountForm, AccountSettings, type Send } from "./platform/account";
import { AccountDevices, useNode } from "./platform/devices";
import { ServiceContext } from "./platform/services";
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
import { invoke } from "@tauri-apps/api/core";
import "./style.css";

const themes = [
  ["system", "跟随系统", Monitor],
  ["light", "浅色", Sun],
  ["dark", "深色", Moon],
] as const;
class SignedOut extends Error {}
const official = bundled && !!accountsServer;
const selfHostedKey = "anypath.self-hosted";
const accountKey = (origin: string) => "anypath.account." + origin;
// Removes this device's copy of a space: plugin settings, staged updates and
// plugin data all live under the space slot.
function forgetSpace(slot: string) {
  localStorage.removeItem(slot);
  localStorage.removeItem("plugin-stage:" + slot);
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
    if (active.origin === accountsServer) {
      sessionStorage.setItem(selfHostedKey, "1");
      host(true);
    }
    setActive(undefined);
  }
  function home() {
    sessionStorage.removeItem(selfHostedKey);
    fail("");
    host(false);
    if (!selfHosted) retry((n) => n + 1);
  }
  // Native clients always work inside a space; without one they show the
  // saved servers (openspec/changes/remove-local-space).
  if (bundled && !active)
    return (
      <Enter.Provider value={setActive}>
        <div className="login self-hosted" data-tauri-drag-region={drag}>
          <article data-tauri-drag-region={drag && "false"}>
            {brand}
            {selfHosted ? (
              <ServerList
                incoming={incoming}
                clear={clear}
                official={official ? home : undefined}
              />
            ) : failure ? (
              <>
                <p>{failure}</p>
                <button onClick={home}>重试</button>
              </>
            ) : null}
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
        setError("无法读取插件配置，已暂停写入。请检查存储和插件签名");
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
      setError("配置损坏，已暂停写入");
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
          .catch(() => setError("未能保存插件包，重启后该插件可能丢失"));
      }
      setStore(next);
      return true;
    } catch {
      setError("本机存储空间不足，未保存更改");
      return false;
    }
  }
  const [auth, setAuth] = useState<boolean | null>(null),
    [offline, setOffline] = useState(false),
    [error, setError] = useState(""),
    [page, select] = useState<Page>("首页"),
    [menu, open] = useState(false),
    [palette, command] = useState(false),
    [theme, setTheme] = useState(() => {
      try {
        return localStorage.getItem("appearance") || "system";
      } catch {
        return "system";
      }
    }),
    [dataError, report] = useState("");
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
    command(false);
    open(false);
    setError("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (incoming && incoming !== "pending" && !active) go("首页");
  }, [incoming]);
  const shortcutsReady = store.plugins.some(
    (p) => p.current.manifest.id === shortcutID && authorized(p),
  );
  // Key mappings follow the plugin of whichever space is open, so a restart
  // restores them even offline.
  useEffect(() => {
    if (windows && ready)
      void invoke("activate_shortcuts", {
        enabled: shortcutsReady && !invalid,
      }).catch(() => setError("无法切换快捷键服务"));
  }, [windows, ready, shortcutsReady, invalid]);
  // Native clients join the account as a device once signed in.
  const node = useNode(active, bundled && !!auth && ready, !!space.mesh);
  // Native plugins of this space run while it is open and signed in.
  useNativePlugins(active?.origin, store, !!auth && ready && !invalid);
  const [sharing, share] = useState(false);
  function reset() {
    rememberSession(origin, false);
    setAuth(false);
    go("首页");
  }
  useEffect(() => {
    if (!auth) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") open(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        command((v) => !v);
        open(false);
      }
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
      throw new SignedOut("请登录");
    }
    if (!r.ok) throw new Error(await r.text());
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
            report("无法连接空间，请检查网络后重试");
          } else {
            setAuth(false);
            setError("无法读取数据，请检查服务器连接");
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
  }, [auth, ready]);
  const send: Send = async (path, method, body) => {
    const r = await requestSpace(active, path, method, body);
    return { status: r.status, text: await r.text() };
  };
  // Account mode keeps one account per client. Its data leaves with it.
  async function signedOut() {
    rememberSession(origin, false);
    await node.forget();
    forgetSpace(slot);
    localStorage.removeItem(accountKey(origin));
    location.reload();
  }
  function signedIn(email: string) {
    const previous = localStorage.getItem(accountKey(origin));
    localStorage.setItem(accountKey(origin), email);
    if (previous && previous !== email) {
      forgetSpace(slot);
      location.reload();
    } else setAuth(true);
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
      setError((e as Error).message);
    }
  }
  if (!ready || auth === null || info === undefined)
    return (
      <div className="login" data-tauri-drag-region={drag}>
        {active ? (
          <article>
            {brand}
            <p>{dataError || "正在连接 " + active.name}</p>
            <button onClick={leave}>切换空间</button>
          </article>
        ) : (
          brand
        )}
      </div>
    );
  // Servers before the account mode cannot sign this client in.
  if (space.accounts !== 1)
    return (
      <div className="login" data-tauri-drag-region={drag}>
        <article data-tauri-drag-region={drag && "false"}>
          {brand}
          <p>
            此空间的服务端版本过旧，不支持当前客户端登录。请联系空间管理员升级服务端。
          </p>
          {active && <button onClick={leave}>切换空间</button>}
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
  const plugin = pages.find((entry) => entry.id === page)?.plugin;
  const mesh = node.report?.status?.mesh;
  const title =
    page === "首页" ? "空间概览" : (plugin?.current.manifest.name ?? page);
  return (
    <main>
      {menu && (
        <button
          className="shade"
          aria-label="收起导航"
          onClick={() => open(false)}
        />
      )}
      <aside className={menu ? "open" : ""} data-tauri-drag-region={drag}>
        {brand}
        <button
          className="find"
          title="快速前往 (Ctrl / ⌘ + K)"
          aria-label="快速前往"
          onClick={() => {
            open(false);
            command(true);
          }}
        >
          <Search />
          <span>快速前往</span>
          <kbd>⌘ K</kbd>
        </button>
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
        }}
      >
        <section>
          <header className="bar" data-tauri-drag-region={drag}>
            <button
              className="menu"
              aria-label="打开导航"
              onClick={() => open(true)}
            >
              <Menu />
            </button>
            <h1>{title}</h1>
            {offline ? (
              <span>
                <i />
                离线
              </span>
            ) : (
              mesh && (
                <span className={mesh === "online" ? "online" : ""}>
                  <i />
                  {mesh === "online"
                    ? "设备网络 已连接"
                    : mesh === "joining"
                      ? "设备网络 连接中"
                      : "经服务器转发"}
                </span>
              )
            )}
          </header>
          <div className="content">
            {active && incoming && incoming !== "pending" && (
              <button className="notice" onClick={leave}>
                切换空间查看邀请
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
                recover={
                  plugin.previous &&
                  (plugin.previousData === undefined ||
                    plugin.previousData === plugin.data) &&
                  !incompatibility(plugin.previous.manifest, target)
                    ? () => {
                        const ok = save({
                          ...store,
                          plugins: store.plugins.map((p) =>
                            p === plugin ? rollback(p) : p,
                          ),
                        });
                        if (ok) setError("插件运行失败，已恢复到上一版本");
                        return ok;
                      }
                    : undefined
                }
              >
                {plugin.current.manifest.view === "page" ? (
                  authorized(plugin) ? (
                    <PluginPage key={page} manifest={plugin.current.manifest} />
                  ) : (
                    <article>权限已撤销，请在插件中心重新授权。</article>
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
              <article className="appearance">
                <h2>外观</h2>
                <p>仅应用于当前设备</p>
                <div className="choices">
                  {themes.map(([id, name, Icon]) => (
                    <button
                      key={id}
                      aria-pressed={theme === id}
                      className={theme === id ? "active" : ""}
                      onClick={() => setTheme(id)}
                    >
                      <span className={"sample " + id}>
                        <Icon />
                      </span>
                      {name}
                    </button>
                  ))}
                </div>
                <div className="info">
                  快捷导航　<kbd>Ctrl / ⌘ + K</kbd>
                </div>
                {active && (
                  <section className="space-settings">
                    <h2>空间</h2>
                    <p>
                      <b>{space.name}</b>
                      <span>{active.origin.replace(/^https?:\/\//, "")}</span>
                    </p>
                    <button onClick={leave}>
                      <ArrowLeftRight />
                      切换空间
                    </button>
                  </section>
                )}
                <AppUpdates />
                <AccountSettings
                  request={request}
                  send={send}
                  mail={!!space.reset}
                  deleted={() => void signedOut()}
                  passwordChanged={node.join}
                />
                {(active || location.protocol === "https:") && (
                  <div className="info">
                    <button onClick={() => share(true)}>分享空间邀请</button>
                    {sharing && (
                      <Share
                        close={() => share(false)}
                        space={{ name: space.name, origin }}
                      />
                    )}
                  </div>
                )}
                <div className="info">
                  <button className="logout" onClick={() => action("logout")}>
                    <LogOut />
                    退出登录
                  </button>
                </div>
              </article>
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
                  />
                }
              />
            )}
          </div>
        </section>
      </ServiceContext.Provider>
      {palette && (
        <Overlay close={() => command(false)}>
          <Palette
            key={pages.length}
            pages={pages}
            go={go}
            commands={[
              ...themes.map(([id, name, Icon]) => ({
                name: "外观：" + name,
                icon: Icon,
                run: () => {
                  setTheme(id);
                  command(false);
                },
              })),
              ...(active
                ? [
                    {
                      name: "切换空间",
                      icon: ArrowLeftRight,
                      run: () => {
                        command(false);
                        leave();
                      },
                    },
                  ]
                : []),
            ]}
          />
        </Overlay>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <Frame>{(drag) => <Shell drag={drag} />}</Frame>,
);
