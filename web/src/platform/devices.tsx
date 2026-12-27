import { t, said } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";
import { Ellipsis, LoaderCircle, Monitor, Server } from "lucide-react";
import { Overlay } from "../navigation";
import { hasLogo, SystemLogo } from "./logos";
import { bundled, type Active } from "./transport";
import { listDevices, type ServiceHost } from "./services";

// Devices of the account in a space (docs/decisions/0009-device-mesh.md).
// Native clients join the account as a device after sign-in in any space;
// without a device network devices reach each other through the server. The host keeps
// the device credential; the page only sees the local proxy and its token.
// Devices publish the services of native plugins (docs/decisions/0011).
export type NodeStatus = {
  id: string;
  proxy: string;
  token: string;
  mesh: "" | "joining" | "online" | "offline" | "disabled";
};
export type NodeReport = {
  status?: NodeStatus;
  os?: string;
  error?: string;
  revoked?: boolean;
};
export type Device = {
  id: string;
  name: string;
  platform: string;
  online: boolean;
  // RFC 3339 times.
  created: string;
  seen: string;
};
type Request = (
  path: string,
  method?: string,
  body?: string,
) => Promise<Response>;

export const android = bundled && navigator.userAgent.includes("Android");
const devicesEvent = "anypath-devices";
export const devicesChanged = () =>
  window.dispatchEvent(new Event(devicesEvent));

export type Node = {
  report?: NodeReport;
  failure: string;
  join: () => void;
  // Removes this client from the account before signing out.
  leave: (request: Request) => Promise<void>;
  forget: () => Promise<void>;
};

// publish: the space declares a device network, so native plugin services
// are published.
export function useNode(
  active: Active | undefined,
  enabled: boolean,
  publish: boolean,
): Node {
  const [report, set] = useState<NodeReport>(),
    [failure, fail] = useState(""),
    [attempt, retry] = useState(0);
  const server = active?.origin || "";
  const on = enabled && !!active;
  useEffect(() => {
    if (!on) return;
    let current = true;
    const join = () =>
      invoke<NodeReport | null>("node_join", { id: active!.id, publish })
        .then((r) => {
          if (!current) return;
          fail("");
          set(r ?? undefined);
        })
        .catch((e) => current && fail(String(e)));
    void join();
    // A revocation is confirmed with the host, which may already run a
    // newer device after a password change.
    const check = () =>
      invoke<NodeReport | null>("node_status").then((r) => {
        if (!current) return;
        if (r?.revoked) {
          void invoke("node_stop", { server, forget: true });
          set({ revoked: true });
        } else if (r) set(r);
      });
    const timer = window.setInterval(() => void check().catch(() => {}), 5000);
    const unlisten = listen<NodeReport & { stopped?: boolean }>(
      "node",
      ({ payload }) => {
        if (!current) return;
        if (payload.error) fail(said(payload.error));
        else if (payload.status) {
          fail("");
          set(payload);
        } else if (payload.revoked) void check();
      },
    ).catch(() => () => {});
    // Android runs the device only while the app is in front.
    function visibility() {
      if (document.hidden)
        void invoke("node_stop", { server, forget: false }).catch(() => {});
      else void join();
    }
    if (android) document.addEventListener("visibilitychange", visibility);
    return () => {
      current = false;
      clearInterval(timer);
      void unlisten.then((f) => f());
      if (android) document.removeEventListener("visibilitychange", visibility);
    };
  }, [on, active?.id, attempt, publish]);
  async function forget() {
    if (!server) return;
    await invoke("node_stop", { server, forget: true }).catch(() => {});
    set(undefined);
  }
  return {
    report: on ? report : undefined,
    failure: on ? failure : "",
    join: () => {
      set(undefined);
      retry((n) => n + 1);
    },
    async leave(request) {
      const id = report?.status?.id;
      if (id)
        await request(`devices/${id}/revoke`, "POST").catch(() => undefined);
      await forget();
    },
    forget,
  };
}

export const platformText: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  server: t("服务器"),
};
const icon = (platform: string) =>
  hasLogo(platform) ? (
    <SystemLogo platform={platform} />
  ) : platform === "server" ? (
    <Server />
  ) : (
    <Monitor />
  );
// How this client reaches another device right now.
export const routeText: Record<string, string> = {
  local: t("本机"),
  direct: t("直连"),
  relay: t("组网中继"),
  mesh: t("组网"),
  server: t("经服务器转发"),
};
// 今天 09:05, 昨天 18:22, 12-13 16:58, or the date in earlier years.
export function lastSeen(value: string, now = new Date()) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days === 0) return t("今天 {0}", clock);
  if (days === 1) return t("昨天 {0}", clock);
  const date = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getFullYear() === now.getFullYear()
    ? `${date} ${clock}`
    : `${d.getFullYear()}-${date}`;
}
const time = (v: string) => new Date(v).getTime() || 0;
// How this client reaches a device: the local proxy's connection check
// (GET /net/{id}) and the firewall state the device reports in its info.
export type PathCheck = {
  mesh: string;
  peer: boolean;
  online: boolean;
  route: string;
  endpoint?: string;
  latency?: number;
  relay?: string;
  lan: boolean;
  // A proxy's virtual adapter (TUN) on this device or the other one.
  selfTun?: boolean;
  peerTun?: boolean;
  firewall?: string;
};
async function checkPath(status: NodeStatus, id: string): Promise<PathCheck> {
  const get = (path: string) =>
    fetch(status.proxy + path, {
      headers: { "X-AnyPath-Token": status.token },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  const [net, info] = await Promise.all([
    get("/net/" + id).then((r) => {
      if (!r.ok) throw Error(t("检测失败（{0}）", r.status));
      return r.json() as Promise<PathCheck>;
    }),
    get(`/d/${id}/info`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})) as Promise<{ firewall?: unknown }>,
  ]);
  return {
    ...net,
    firewall: typeof info.firewall === "string" ? info.firewall : undefined,
  };
}
// What a connection check found, and what may help. tone: ok for a direct
// path, slow otherwise.
export function explain(c: PathCheck, name: string) {
  const ms = c.latency ? t("{0} 毫秒", Math.max(1, Math.round(c.latency))) : "";
  const slow = (title: string, hints: string[]) => ({
    title,
    tone: "slow",
    facts: [] as [string, string][],
    hints,
  });
  if (c.mesh !== "online")
    return slow(t("本机未加入设备网络，经服务器转发"), [
      t("稍后再试；一直如此时在首页重新加入。"),
    ]);
  if (!c.peer)
    return slow(t("「{0}」没有加入设备网络，经服务器转发", name), [
      t("确认「{0}」上的 AnyPath 已更新并保持运行。", name),
    ]);
  const facts = (list: [string, string | undefined][]) =>
    list.filter((f): f is [string, string] => !!f[1]);
  if (c.route === "direct")
    return {
      title: t("已直连"),
      tone: "ok",
      facts: facts([
        [t("地址"), c.endpoint],
        [t("延迟"), ms],
      ]),
      hints: [] as string[],
    };
  if (c.route !== "relay")
    return slow(t("设备网络中联系不上「{0}」，经服务器转发", name), [
      t("对方可能刚断开网络或正在休眠，稍后再试。"),
    ]);
  const hints: string[] = [];
  if (c.lan) hints.push(t("两台设备似乎在同一局域网，但没能直接连通。"));
  if (c.firewall === "missing")
    hints.push(
      t(
        "「{0}」的 Windows 防火墙没有放行 AnyPath：在该电脑上重新运行 AnyPath 安装包，并在授权提示中选择「是」；或在 Windows 防火墙设置中允许 anypath-agent 通过。",
        name,
      ),
    );
  const tun = [c.selfTun && t("本机"), c.peerTun && t("「{0}」", name)].filter(
    Boolean,
  );
  if (tun.length)
    hints.push(
      t(
        "{0}开着代理软件的虚拟网卡（TUN），设备之间的连接可能被它接管：在代理软件中开启「绕过局域网」（也叫「绕过私有网络」），或把 AnyPath 设为不走代理的应用。",
        tun.join(t("和")),
      ),
    );
  if (c.lan)
    hints.push(
      t("检查路由器是否开启了 AP 隔离或访客网络。"),
      ...(tun.length
        ? []
        : [
            t(
              "如果任一设备开着代理或 VPN 的虚拟网卡（TUN）模式，请让局域网地址直连，或暂时关闭后再试。",
            ),
          ]),
    );
  else
    hints.push(
      t(
        "两台设备不在同一网络，所在网络不允许直接打通，只能经中继，速度取决于中继线路。",
      ),
    );
  return {
    title: t("未能直连，经组网中继"),
    tone: "slow",
    facts: facts([
      [t("中继"), c.relay],
      [t("延迟"), ms],
    ]),
    hints,
  };
}
type Offer = { services: string[]; route: string };
// What each device offered when last probed, per space, kept while the app
// runs so that returning to the home page shows the last known route instead
// of a bare 在线 until the devices are probed again.
const offers = new Map<string, Record<string, Offer>>();
export function AccountDevices({
  request,
  node,
  native,
  mesh,
  active,
  labels = {},
}: {
  request: Request;
  node: Node;
  native: boolean;
  active?: Active;
  // The space declares a device network.
  mesh: boolean;
  // Names for the services devices publish, from the plugins that offer them.
  labels?: Record<string, string>;
}) {
  const [list, load] = useState<Device[]>(),
    [message, say] = useState(""),
    // Why the list could not be read last time; cleared when it can.
    [unread, fail] = useState(""),
    [tick, refresh] = useState(0),
    // The device being renamed and the name typed so far.
    [editing, edit] = useState<string>(),
    [draft, type] = useState(""),
    [saving, save] = useState(false),
    origin = active?.origin || location.origin,
    [offered, offer] = useState<Record<string, Offer>>(
      () => offers.get(origin) ?? {},
    ),
    // Devices that answered since the page opened.
    [answered, answer] = useState<Record<string, true>>({}),
    // The connection check shown, at most one.
    [checking, look] = useState<{
      id: string;
      result?: PathCheck;
      error?: string;
    }>();
  const status = node.report?.status;
  // Devices are probed only through this client's device, once it runs.
  const probing = mesh && (!bundled || !!status);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    const changed = () => refresh((n) => n + 1);
    window.addEventListener(devicesEvent, changed);
    const timer = window.setInterval(changed, 15000);
    return () => {
      live.current = false;
      window.removeEventListener(devicesEvent, changed);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    request("devices")
      .then((r) => r.json())
      .then((d: Device[]) => {
        if (!live.current) return;
        load(Array.isArray(d) ? d : []);
        fail("");
      })
      .catch(
        (e) =>
          live.current &&
          fail(
            (list ? t("暂时无法刷新设备列表：") : "") +
              ((e as Error).message || t("无法读取设备列表")),
          ),
      );
  }, [tick]);
  // Services each online device publishes, as reported by the device.
  useEffect(() => {
    if (!list || !mesh) return;
    const host: ServiceHost = { origin, mesh, status, request };
    if (!probing) return;
    // Each device shows its route as soon as it answers.
    listDevices(host, false, (x) =>
      remember(x.id, { services: x.services, route: x.route }),
    ).catch(() => {});
  }, [list, mesh, status?.proxy]);
  useEffect(() => {
    offer(offers.get(origin) ?? {});
    answer({});
  }, [origin]);
  const online = list?.filter((d) => d.online).length ?? 0;
  const checked = list?.find((d) => d.id === checking?.id);
  function remember(id: string, o: Offer) {
    offers.set(origin, { ...offers.get(origin), [id]: o });
    if (!live.current) return;
    offer((x) => ({ ...x, [id]: o }));
    answer((a) => ({ ...a, [id]: true }));
  }
  function inspect(id: string) {
    if (!status) return;
    look({ id });
    checkPath(status, id)
      .then((result) => {
        if (!live.current) return;
        look((c) => (c?.id === id ? { id, result } : c));
        if (["direct", "relay", "server"].includes(result.route))
          remember(id, {
            services: offers.get(origin)?.[id]?.services ?? [],
            route: result.route,
          });
      })
      .catch(
        (e) =>
          live.current &&
          look((c) =>
            c?.id === id
              ? { id, error: said((e as Error).message) || t("检测失败") }
              : c,
          ),
      );
  }
  function rename(d: Device) {
    const name = draft.trim();
    if (!name || saving) return;
    if (name === d.name) return edit(undefined);
    save(true);
    say("");
    request(`devices/${d.id}/name`, "POST", JSON.stringify({ name }))
      .then(() => {
        if (!live.current) return;
        load((l) => l?.map((x) => (x.id === d.id ? { ...x, name } : x)));
        edit(undefined);
        refresh((n) => n + 1);
      })
      .catch((e) => {
        const text = (e as Error).message || "";
        say(
          /not (allowed|found)/i.test(text)
            ? t("此空间的服务器暂不支持修改设备名称，请先更新服务器。")
            : text || t("改名失败"),
        );
      })
      .finally(() => save(false));
  }
  // Online devices first, this one leading; offline ones by last seen.
  const mine = (d: Device) => d.id === status?.id;
  const awake = (list ?? [])
    .filter((d) => d.online)
    .sort((a, b) => Number(mine(b)) - Number(mine(a)));
  const asleep = (list ?? [])
    .filter((d) => !d.online)
    .sort((a, b) => time(b.seen) - time(a.seen));
  const named = (d: Device) => d.name.trim().toLowerCase();
  function item(d: Device) {
    const self = d.id === status?.id;
    const seen = lastSeen(d.seen);
    const route = offered[d.id]?.route ?? "";
    // Online, but this client does not know yet how it reaches the device.
    const pending = !self && d.online && probing && !route && !answered[d.id];
    // Relays and the server are slower; flag them only where this client
    // could have connected directly.
    const slow =
      !self && bundled && mesh && (route === "relay" || route === "server");
    const state = self
      ? t("本机")
      : d.online
        ? routeText[route] || (pending ? t("连接中") : t("在线"))
        : seen || t("离线");
    const same = self
      ? undefined
      : list?.find((x) => x.id !== d.id && named(x) === named(d));
    const twin = same
      ? same.id === status?.id
        ? t("与本机同名")
        : t("有同名设备")
      : "";
    return (
      <li key={d.id} className={"home-card" + (d.online ? "" : " off")}>
        <span className="home-icon device-icon" data-platform={d.platform}>
          {icon(d.platform)}
        </span>
        <div className="home-text">
          {editing === d.id ? (
            <form
              className="device-rename"
              onSubmit={(e) => {
                e.preventDefault();
                rename(d);
              }}
            >
              <input
                aria-label={t("设备名称")}
                value={draft}
                maxLength={48}
                autoFocus
                disabled={saving}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => type(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.preventDefault();
                  e.stopPropagation();
                  edit(undefined);
                }}
              />
              <span>
                <button
                  type="submit"
                  className="primary"
                  disabled={saving || !draft.trim()}
                >
                  {t("保存")}
                </button>
                <button type="button" onClick={() => edit(undefined)}>
                  {t("取消")}
                </button>
              </span>
            </form>
          ) : (
            <b>{d.name}</b>
          )}
          <small>
            {platformText[d.platform] || d.platform}
            {twin && <em className="device-twin">{twin}</em>}
          </small>
          {!!offered[d.id]?.services.length && (
            <span className="device-services" title={t("设备提供的服务")}>
              {offered[d.id].services.map((s) => (
                <i key={s}>{labels[s] || s}</i>
              ))}
            </span>
          )}
        </div>
        <span
          className={
            d.online
              ? "device-on" + (slow ? " slow" : pending ? " pending" : "")
              : "device-off"
          }
          title={
            slow
              ? t("未能直连，{0}，速度可能较慢", state)
              : !d.online && seen
                ? t("最后在线 {0}", seen)
                : undefined
          }
        >
          {state}
        </span>
        <details className="device-menu">
          <summary aria-label={t("更多 {0}", d.name)} title={t("更多")}>
            <Ellipsis />
          </summary>
          <div>
            <button
              aria-label={t("重命名 {0}", d.name)}
              onClick={(e) => {
                e.currentTarget.closest("details")!.open = false;
                say("");
                type(d.name);
                edit(d.id);
              }}
            >
              {t("重命名")}
            </button>
            {/* Only through this client's own device. */}
            {!self && d.online && bundled && probing && (
              <button
                aria-label={t("检测连接 {0}", d.name)}
                onClick={(e) => {
                  e.currentTarget.closest("details")!.open = false;
                  inspect(d.id);
                }}
              >
                {t("检测连接")}
              </button>
            )}
            {/* This client leaves the account by signing out. */}
            {!self && (
              <button
                className="logout"
                aria-label={t("移除 {0}", d.name)}
                onClick={(e) => {
                  e.currentTarget.closest("details")!.open = false;
                  if (
                    !confirm(
                      t("移除「{0}」？该设备需重新登录才能使用。", d.name),
                    )
                  )
                    return;
                  say("");
                  request(`devices/${d.id}/revoke`, "POST")
                    .then(() => refresh((n) => n + 1))
                    .catch((e) => say((e as Error).message || t("移除失败")));
                }}
              >
                {t("移除设备")}
              </button>
            )}
          </div>
        </details>
      </li>
    );
  }
  return (
    <article className="home-section account-devices">
      <header>
        <h2>{t("我的设备")}</h2>
        {list && list.length > 0 && (
          <small className="home-count">
            {t("{0} 台，{1} 台在线", list.length, online)}
          </small>
        )}
      </header>
      {!mesh && (
        <p className="home-note">
          {t("此空间未启用设备组网，设备之间经服务器转发。")}
        </p>
      )}
      {native && (node.failure || node.report?.revoked) && (
        <p className="device-warning">
          {node.report?.revoked ? t("本机已从账号设备中移除。") : node.failure}
          <button onClick={node.join}>{t("重新加入")}</button>
        </p>
      )}
      {!!awake.length && (
        <ul className="device-list home-grid">{awake.map(item)}</ul>
      )}
      {!!asleep.length && (
        <>
          <h3 className="device-group">{t("离线 {0} 台", asleep.length)}</h3>
          <ul className="device-list device-rows">{asleep.map(item)}</ul>
        </>
      )}
      {list?.length === 0 && <p>{t("还没有设备加入此账号。")}</p>}
      <div role="alert">{message || unread}</div>
      {checked && checking && (
        <PathDialog
          device={checked}
          result={checking.result}
          error={checking.error}
          again={() => inspect(checked.id)}
          close={() => look(undefined)}
        />
      )}
    </article>
  );
}

// The result of a connection check, over the page.
function PathDialog({
  device,
  result,
  error,
  again,
  close,
}: {
  device: Device;
  result?: PathCheck;
  error?: string;
  again: () => void;
  close: () => void;
}) {
  const found = result && explain(result, device.name);
  const title = t("与「{0}」的连接", device.name);
  return (
    <Overlay close={close} label={title} className="plugin-confirm path-check">
      <header className="plugin-head">
        <span className="home-icon device-icon" data-platform={device.platform}>
          {icon(device.platform)}
        </span>
        <div>
          <h2>{title}</h2>
          <small>{platformText[device.platform] || device.platform}</small>
        </div>
      </header>
      {found ? (
        <div className={"path-summary " + found.tone}>
          <b>{found.title}</b>
          {!!found.facts.length && (
            <dl>
              {found.facts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ) : error ? (
        <p className="callout danger">
          <b>{error}</b>
        </p>
      ) : (
        <p className="path-running" role="status">
          <LoaderCircle className="spin" />
          {t("正在检测连接…")}
        </p>
      )}
      {!!found?.hints.length && (
        <section>
          <h3>{t("可能的原因与处理")}</h3>
          <ul className="path-hints">
            {found.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </section>
      )}
      <footer>
        <button type="button" disabled={!found && !error} onClick={again}>
          {t("重新检测")}
        </button>
        <button type="button" className="primary" onClick={close}>
          {t("完成")}
        </button>
      </footer>
    </Overlay>
  );
}
