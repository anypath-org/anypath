import { useIncoming } from "./platform/manager";
import { Share } from "./platform/invitation";
import { Frame } from "./frame";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Search,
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
import { Shortcuts } from "./shortcuts";
import { entries, empty, restore, type Store } from "./platform/modules";

import { Extension } from "./platform/runtime";
import { local, bundled } from "./platform/local";
import "./style.css";

const themes = [
  ["system", "跟随系统", Monitor],
  ["light", "浅色", Sun],
  ["dark", "深色", Moon],
] as const;
class SignedOut extends Error {}
function App({ drag }: { drag?: string }) {
  const slot = "anypath.v1." + (local ? "local" : "remote");
  const [store, setStore] = useState<Store>(empty),
    [ready, loaded] = useState(false);
  useEffect(() => {
    Promise.resolve()
      .then(() => restore(localStorage.getItem(slot)))
      .then(setStore)
      .catch(() => setError("无法读取插件配置，请检查存储和插件签名"))
      .finally(() => loaded(true));
  }, []);
  const pages = entries(store, local);
  const visible = (p: Page) => pages.some((n) => n.id === p);
  const records = visible("数据看板");
  function save(next: Store) {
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
  const [incoming, clear] = useIncoming(bundled, () => go("首页"));
  const [sharing, share] = useState(false);
  useEffect(() => {
    if (local || !auth || window !== window.top) return;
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
    const r = await fetch("/api/" + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body || undefined,
      signal,
    });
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
    const live = auth ? subscribe(poll, signal) : () => false;
    async function poll(device: boolean) {
      if (signal.aborted) return;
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
          setAuth(false);
          setError("无法读取数据，请检查服务器连接");
        } else report("看板暂时无法刷新");
      } finally {
        busy[i] = false;
      }
      if (!signal.aborted && auth) {
        const delay = dirty[i] ? 0 : live() && !fallback ? 60000 : 4000;
        dirty[i] = false;
        timers[i] = window.setTimeout(() => poll(device), delay);
      }
    }
    poll(false);
    if (auth) poll(true);
    return () => {
      ctrl.abort();
      timers.forEach((t) => clearTimeout(t));
    };
  }, [auth, records, ready]);
  async function action(path: string, body = "") {
    try {
      setError("");
      await request(path, "POST", body);
      if (path === "login") setAuth(true);
      else if (path === "logout") reset();
      else if (path.startsWith("download")) {
        if (visible("下载任务")) go("下载任务");
        update(await (await request("state")).json());
      } else if (path === "refresh") setError("已请求刷新，稍后自动更新列表");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function navButton(p: Page) {
    const entry = pages.find((n) => n.id === p)!;
    const Icon = entry.icon;
    return (
      <button
        title={entry.name}
        aria-label={entry.name}
        aria-current={page === p ? "page" : undefined}
        className={page === p ? "active" : ""}
        onClick={() => go(p)}
      >
        <Icon />
        <span>{entry.name}</span>
      </button>
    );
  }
  if (!ready || auth === null)
    return (
      <div className="login" data-tauri-drag-region={drag}>
        {brand}
      </div>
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
          <button type="button" onClick={() => location.assign("/?local=1")}>
            本地空间
          </button>
          <div role="alert">{error}</div>
        </form>
      </div>
    );
  const plugin = store.plugins.find(
    (p) => "plugin:" + p.current.manifest.id === page && p.enabled,
  );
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
      <aside className={menu ? "open" : ""}>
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
        <nav>
          <div className="nav-pages">
            {pages
              .filter((p) => p.id !== "设置")
              .map(({ id: p }, i) => (
                <div key={p}>
                  {(i === 0 || p === "我的设备") && (
                    <small>{i === 0 ? "工作区" : "管理"}</small>
                  )}
                  {navButton(p)}
                </div>
              ))}
          </div>
          {navButton("设置")}
        </nav>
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
          <span className={state ? "online" : ""}>
            <i />
            {local ? "本地模式" : "下载设备 " + connection}
          </span>
          <button aria-label="切换外观" onClick={() => go("设置")}>
            {theme === "dark" ? <Moon /> : <Sun />}
          </button>
        </header>
        <div className="content">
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
            <Extension
              key={plugin.current.manifest.id}
              plugin={plugin}
              store={store}
              save={save}
              records={records ? rows.length : undefined}
              tasks={state ? Object.keys(state.tasks).length : undefined}
            />
          ) : page === "设置" ? (
            <article className="appearance">
              <h2>外观</h2>
              <p>仅应用于当前浏览器</p>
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
              {!store.off.includes("按键重映射") && <Shortcuts />}
              <AppUpdates />
              {!local && location.protocol === "https:" && (
                <div className="info">
                  <button onClick={() => share(true)}>分享空间邀请</button>
                  {sharing && (
                    <Share
                      close={() => share(false)}
                      space={{
                        name: location.host.slice(0, 48),
                        origin: location.origin,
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
              incoming={incoming}
              clear={clear}
              page={page}
              state={state}
              rows={rows}
              store={store}
              pages={pages}
              save={save}
              visible={visible}
              go={go}
              preview={preview}
              action={action}
              connection={connection}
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
            <video controls autoPlay playsInline src={url(media)} />
          ) : (
            <img alt={media} src={url(media)} />
          )}
        </Overlay>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <Frame>{(drag) => <App drag={drag} />}</Frame>,
);
