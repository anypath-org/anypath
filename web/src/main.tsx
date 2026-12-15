import { PluginBoundary } from "./platform/runtime";
import { target } from "./platform/target";
import { shortcutID, rollback, incompatibility } from "./platform/sdk";
import { useCatalog, applyStaged } from "./platform/catalog";
import { useSyncBoot } from "./platform/sync";
import { useDeviceServices } from "./platform/services";
import { useIncoming } from "./platform/manager";
import { Share } from "./platform/invitation";
import { Frame } from "./frame";
import { useEffect, useState } from "react";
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
  ArrowRight,
  KeyRound,
  User,
} from "lucide-react";
import { brand, Overlay, Palette, type Page } from "./navigation";
import { url, type Row, type State } from "./files";
import { Official } from "./platform/official";
import { subscribe } from "./realtime";
import { AppUpdates } from "./updates";
import { Sidebar } from "./sidebar";
import { PluginPage } from "./platform/page";
import {
  authorized,
  contributions,
  entries,
  empty,
  restore,
  type Store,
} from "./platform/modules";

import { Extension } from "./platform/runtime";
import { AccountForm, AccountSettings, type Send } from "./platform/account";
import { AccountDevices, useNode } from "./platform/devices";
import { Manager } from "./platform/manager";
import {
  Enter,
  accountsServer,
  localStart,
  windows,
  bundled,
  requestSpace,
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
    // The account space needs no pairing: downloads belong to account
    // devices (openspec device-download).
    invoke<string>("open_workspace", { server: accountsServer, pair: false })
      .then((id) => {
        if (current)
          setActive({
            origin: accountsServer,
            name: "AnyPath",
            pair: false,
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
  if (official && !active)
    return (
      <Enter.Provider value={setActive}>
        <div className="login self-hosted" data-tauri-drag-region={drag}>
          <article data-tauri-drag-region={drag && "false"}>
            {brand}
            {selfHosted ? (
              <>
                <Manager
                  bundled={bundled}
                  preset=""
                  incoming={incoming}
                  clear={clear}
                />
                <button onClick={home}>返回 AnyPath 账号登录</button>
              </>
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
  const local = localStart && !active;
  const [fileBase, files] = useState(active ? "" : "/api/file");
  const slot =
    "anypath.v1." +
    (active ? "space." + active.origin : local ? "local" : "remote");
  const [invalid, lock] = useState(false);
  const [store, setStore] = useState<Store>(empty),
    [ready, loaded] = useState(false);
  // Same-origin browsers learn the server mode from /workspace/info.
  const [probe, probed] = useState<boolean | null>(
    bundled || local || active ? false : null,
  );
  useEffect(() => {
    if (probe !== null) return;
    fetch("/workspace/info")
      .then((r) => r.json())
      .then((info) => probed(info?.accounts === 1))
      .catch(() => probed(false));
  }, []);
  const accountMode = active
    ? !!accountsServer && active.origin === accountsServer
    : !!probe;
  const origin = active?.origin || location.origin;
  useEffect(() => {
    Promise.resolve()
      .then(async () => {
        let raw = localStorage.getItem(slot);
        // Upgrading clients carry their local plugins into the account space
        // once; official builds no longer have a local space.
        const legacy =
          raw === null && active?.origin === accountsServer && accountsServer
            ? localStorage.getItem("anypath.v1.local")
            : null;
        if (legacy !== null) raw = legacy;
        const initial = await restore(raw);
        const next = await applyStaged(slot, initial);
        setStore(next);
        if (next !== initial) {
          if (save(next)) localStorage.removeItem("plugin-stage:" + slot);
        } else if (legacy !== null || !raw || JSON.parse(raw).schema !== 2)
          save(next);
        if (legacy !== null) localStorage.removeItem("anypath.v1.local");
      })
      .catch(() => {
        lock(true);
        setError("无法读取插件配置，已暂停写入。请检查存储和插件签名");
      })
      .finally(() => loaded(true));
  }, []);

  const catalog = useCatalog(store, save, ready && !invalid, slot);
  const pages = entries(store, local, bundled, windows);
  const visible = (p: Page) => pages.some((n) => n.id === p);
  const widgets = contributions(pages);
  const records = widgets.some((w) => w.block.type === "records");
  const mediaEnabled = widgets.some(
    ({ block }) =>
      block.type === "files" &&
      (block.actions.includes("save") || block.actions.includes("preview")),
  );
  function save(next: Store) {
    if (invalid) {
      setError("配置损坏，已暂停写入");
      return false;
    }
    try {
      localStorage.setItem(slot, JSON.stringify(next));
      setStore(next);
      return true;
    } catch {
      setError("本机存储空间不足，未保存更改");
      return false;
    }
  }
  const [auth, setAuth] = useState<boolean | null>(local ? true : null),
    [error, setError] = useState(""),
    [page, select] = useState<Page>("首页"),
    [media, preview] = useState(""),
    [state, update] = useState<State>(),
    [rows, setRows] = useState<Row[]>([]),
    [menu, open] = useState(false),
    [palette, command] = useState(false),
    [theme, setTheme] = useState(() => {
      try {
        return localStorage.getItem("appearance") || "system";
      } catch {
        return "system";
      }
    }),
    [connection, status] = useState("连接中"),
    [dataError, report] = useState("");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("appearance", theme);
    } catch {
      /* Storage may be unavailable in a private webview. */
    }
  }, [theme]);
  function go(p: Page) {
    select(visible(p) ? p : "首页");
    command(false);
    open(false);
    preview("");
    setError("");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (incoming && incoming !== "pending" && !active) go("首页");
  }, [incoming]);
  const shortcutsReady = store.plugins.some(
    (p) => p.current.manifest.id === shortcutID && authorized(p),
  );
  useEffect(() => {
    if (windows && local && ready)
      void invoke("activate_shortcuts", {
        enabled: shortcutsReady && !invalid,
      }).catch(() => setError("无法切换快捷键服务"));
  }, [windows, local, ready, shortcutsReady, invalid]);
  useSyncBoot(local, store, ready && !invalid);
  // Native official clients join the account as a device once signed in.
  const node = useNode(active, bundled && accountMode && !!auth && ready);
  useDeviceServices(
    store,
    active,
    ready && !!auth,
    setError,
    node.report?.status?.id,
  );
  // Only plugins that list or download files need the download device.
  // Without them the account space neither polls nor reports it.
  const needsDevice =
    !accountMode ||
    widgets.some(({ block }) => block.type === "files") ||
    pages.some((entry) => entry.plugin?.current.manifest.view === "device");
  useEffect(() => {
    if (!active || !auth || !state || !mediaEnabled) return;
    let current = true;
    invoke<string>("workspace_files", { id: active.id })
      .then((v) => {
        if (current) files(v);
      })
      .catch(() => {
        if (current) setError("文件预览服务不可用，请重新连接空间");
      });
    return () => {
      current = false;
    };
  }, [auth, !!state, mediaEnabled]);
  const [sharing, share] = useState(false);
  useEffect(() => {
    if (bundled || local || !auth || window !== window.top) return;
    const challenge = (window as Window & { __ANYPATH_PAIR__?: string })
      .__ANYPATH_PAIR__;
    if (!challenge || !/^[0-9a-f]{64}$/.test(challenge)) return;
    const abort = new AbortController();
    request(
      "device/pair",
      "POST",
      JSON.stringify({ challenge }),
      abort.signal,
    ).catch(() => {
      if (!abort.signal.aborted)
        setError("配对未完成，请关闭远程窗口后重新打开空间");
    });
    return () => abort.abort();
  }, [auth]);
  function reset() {
    setAuth(false);
    if (active) files("");
    update(undefined);
    setRows([]);
    status("连接中");
    go("首页");
  }
  useEffect(() => {
    if (!auth) return;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") open(false);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !media) {
        e.preventDefault();
        command((v) => !v);
        open(false);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [auth, media]);
  async function request(
    path: string,
    method = "GET",
    body = "",
    signal?: AbortSignal,
  ) {
    const r = await requestSpace(active, path, method, body, signal);
    if (
      r.status === 401 &&
      path !== "login" &&
      path !== "state" &&
      !signal?.aborted
    ) {
      reset();
      throw new SignedOut("请登录");
    }
    if (!r.ok) throw new Error(await r.text());
    return r;
  }
  useEffect(() => {
    if (local || !ready || auth === false) return;
    if (!records) setRows([]);
    const ctrl = new AbortController(),
      timers: number[] = [];
    const signal = ctrl.signal;
    const busy = [false, false],
      dirty = [false, false];
    const live = auth ? subscribe(poll, signal, active?.id) : () => false;
    async function poll(device: boolean) {
      if (signal.aborted || (device && !needsDevice)) return;
      const i = Number(device);
      if (busy[i]) {
        dirty[i] = true;
        return;
      }
      busy[i] = true;
      clearTimeout(timers[i]);
      let fallback = false;
      try {
        const response = await request(
          device ? "state" : records ? "records" : "session",
          "GET",
          "",
          signal,
        );
        fallback = response.headers.get("X-AnyPath-Transport") === "poll";
        const data = device || records ? await response.json() : [];
        if (
          device
            ? !data?.tasks || !Array.isArray(data.local) || !data.cloud
            : !Array.isArray(data)
        )
          throw Error("空间数据格式不兼容");
        if (signal.aborted) return;
        if (device) {
          update(data);
          status("在线");
        } else {
          setRows(data);
          report("");
          setAuth(true);
        }
      } catch (error) {
        if (signal.aborted || error instanceof SignedOut) return;
        fallback = true;
        if (device) {
          update(undefined);
          status("未连接");
        } else if (auth === null) {
          if (active) {
            report("无法连接空间，请检查网络后重试");
          } else {
            setAuth(false);
            setError("无法读取数据，请检查服务器连接");
          }
        } else report("看板暂时无法刷新");
      } finally {
        busy[i] = false;
      }
      if (!signal.aborted && (auth || (active && auth === null && fallback))) {
        const delay = dirty[i] ? 0 : live() && !fallback ? 60000 : 4000;
        dirty[i] = false;
        timers[i] = window.setTimeout(() => poll(device), delay);
      }
    }
    poll(false);
    if (auth) poll(true);
    if (!needsDevice) update(undefined);
    return () => {
      ctrl.abort();
      timers.forEach((t) => clearTimeout(t));
    };
  }, [auth, records, ready, needsDevice]);
  const send: Send = async (path, method, body) => {
    const r = await requestSpace(active, path, method, body);
    return { status: r.status, text: await r.text() };
  };
  // Account mode keeps one account per client. Its data leaves with it.
  async function signedOut() {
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
      if (path === "logout" && accountMode) await node.leave(request);
      await request(path, "POST", body);
      if (path === "login") setAuth(true);
      else if (path === "logout" && accountMode) void signedOut();
      else if (path === "logout") reset();
      else if (path.startsWith("download")) {
        const destination = widgets.find(
          ({ block }) => block.type === "files" && block.source === "tasks",
        );
        if (destination) go(destination.page);
        update(await (await request("state")).json());
      } else if (path === "refresh") setError("已请求刷新，稍后自动更新列表");
    } catch (e) {
      if (active && path === "logout") reset();
      setError((e as Error).message);
    }
  }
  if (!ready || auth === null || probe === null)
    return (
      <div className="login" data-tauri-drag-region={drag}>
        {active ? (
          <article>
            {brand}
            <p>{dataError || "正在连接 " + active.name}</p>
            <button onClick={leave}>
              {accountMode ? "使用自建服务器" : "返回本地空间"}
            </button>
          </article>
        ) : (
          brand
        )}
      </div>
    );
  if (!auth && accountMode)
    return (
      <AccountForm
        send={send}
        done={signedIn}
        other={active ? leave : undefined}
        drag={drag}
      />
    );
  if (!auth)
    return (
      <div className="login" data-tauri-drag-region={drag}>
        <form
          data-tauri-drag-region={drag && "false"}
          onSubmit={(e) => {
            e.preventDefault();
            action(
              "login",
              JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
            );
          }}
        >
          {brand}
          <h1>登录个人空间</h1>
          {active && <small className="login-origin">{active.origin}</small>}
          <label>
            <User />
            <input
              name="username"
              autoComplete="username"
              required
              placeholder="用户名"
              aria-label="用户名"
            />
          </label>
          <label>
            <KeyRound />
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="密码"
              aria-label="密码"
            />
          </label>
          <button className="primary">
            登录
            <ArrowRight />
          </button>
          <button
            type="button"
            onClick={active ? leave : () => location.assign("/?local=1")}
          >
            本地空间
          </button>
          <div role="alert">{error}</div>
        </form>
      </div>
    );
  const plugin = pages.find((entry) => entry.id === page)?.plugin;
  // Shown instead of the download device when no plugin needs one.
  const mesh = node.report?.status?.mesh;
  const title =
    page === "首页"
      ? local
        ? "本地空间"
        : "空间概览"
      : (plugin?.current.manifest.name ?? page);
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
          {local ? (
            <span>
              <i />
              本地模式
            </span>
          ) : needsDevice ? (
            <span className={state ? "online" : ""}>
              <i />
              {(accountMode ? "下载设备 " : "设备 ") + connection}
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
          {active && (
            <button
              className="space-switch"
              aria-label="切换空间"
              title={
                active.origin +
                (accountMode ? " · 使用自建服务器" : " · 返回本地空间")
              }
              onClick={leave}
            >
              <ArrowLeftRight />
              <b>{active.name}</b>
            </button>
          )}
          <button aria-label="切换外观" onClick={() => go("设置")}>
            {theme === "dark" ? <Moon /> : <Sun />}
          </button>
        </header>
        <div className="content">
          {active && incoming && incoming !== "pending" && (
            <button className="notice" onClick={leave}>
              返回本地空间查看邀请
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
                  <PluginPage
                    save={save}
                    key={page}
                    manifest={plugin.current.manifest}
                    active={active}
                    local={local}
                    widgets={widgets}
                    store={store}
                    connect={() => go(local ? "首页" : "我的设备")}
                    state={state}
                    connection={connection}
                    account={accountMode}
                    node={node.report}
                    rows={rows}
                    preview={preview}
                    action={action}
                    fileBase={fileBase}
                  />
                ) : (
                  <article>权限已撤销，请在插件中心重新授权。</article>
                )
              ) : (
                <Extension
                  key={plugin.current.manifest.id}
                  plugin={plugin}
                  store={store}
                  save={save}
                  records={records ? rows.length : undefined}
                  tasks={state ? Object.keys(state.tasks).length : undefined}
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
              <AppUpdates />
              {accountMode && (
                <AccountSettings
                  request={request}
                  send={send}
                  deleted={() => void signedOut()}
                  passwordChanged={node.join}
                />
              )}
              {!local &&
                !accountMode &&
                (active || location.protocol === "https:") && (
                  <div className="info">
                    <button onClick={() => share(true)}>分享空间邀请</button>
                    {sharing && (
                      <Share
                        close={() => share(false)}
                        space={{
                          name: active?.name || location.host.slice(0, 48),
                          origin: active?.origin || location.origin,
                          pair: false,
                        }}
                      />
                    )}
                  </div>
                )}
              <div className="info">
                {local ? (
                  <button
                    onClick={() =>
                      bundled ? go("首页") : location.assign("/")
                    }
                  >
                    连接服务
                  </button>
                ) : (
                  <button className="logout" onClick={() => action("logout")}>
                    <LogOut />
                    退出登录
                  </button>
                )}
              </div>
            </article>
          ) : (
            <Official
              catalog={catalog}
              active={active}
              leave={leave}
              local={local}
              widgets={widgets}
              incoming={incoming}
              clear={clear}
              page={page}
              state={state}
              rows={rows}
              store={store}
              pages={pages}
              save={save}
              go={go}
              devices={
                accountMode && (
                  <AccountDevices
                    request={request}
                    node={node}
                    native={bundled && !!active}
                  />
                )
              }
            />
          )}
        </div>
      </section>
      {palette && (
        <Overlay close={() => command(false)}>
          <Palette key={pages.length} pages={pages} go={go} />
        </Overlay>
      )}
      {media && (
        <Overlay close={() => preview("")}>
          <h2>{media.split("/").pop()}</h2>
          {/\.(mp4|webm|mp3)$/i.test(media) ? (
            <video controls autoPlay playsInline src={url(media, fileBase)} />
          ) : (
            <img alt={media} src={url(media, fileBase)} />
          )}
        </Overlay>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <Frame>{(drag) => <Shell drag={drag} />}</Frame>,
);
