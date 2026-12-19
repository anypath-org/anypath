import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Ellipsis, Monitor, Server } from "lucide-react";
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
        if (payload.error) fail(payload.error);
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
  server: "服务器",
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
  local: "本机",
  direct: "直连",
  relay: "组网中继",
  mesh: "组网",
  server: "经服务器转发",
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
  if (days === 0) return "今天 " + clock;
  if (days === 1) return "昨天 " + clock;
  const date = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getFullYear() === now.getFullYear()
    ? `${date} ${clock}`
    : `${d.getFullYear()}-${date}`;
}
const time = (v: string) => new Date(v).getTime() || 0;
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
    [offered, offer] = useState<
      Record<string, { services: string[]; route: string }>
    >({});
  const status = node.report?.status;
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
            (list ? "暂时无法刷新设备列表：" : "") +
              ((e as Error).message || "无法读取设备列表"),
          ),
      );
  }, [tick]);
  // Services each online device publishes, as reported by the device.
  useEffect(() => {
    if (!list || !mesh) return;
    const host: ServiceHost = {
      origin: active?.origin || location.origin,
      mesh,
      status,
      request,
    };
    if (bundled && !status) return;
    listDevices(host)
      .then(
        (d) =>
          live.current &&
          offer(
            Object.fromEntries(
              d.map((x) => [x.id, { services: x.services, route: x.route }]),
            ),
          ),
      )
      .catch(() => {});
  }, [list, mesh, status?.proxy]);
  const online = list?.filter((d) => d.online).length ?? 0;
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
            ? "此空间的服务器暂不支持修改设备名称，请先更新服务器。"
            : text || "改名失败",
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
    // Relays and the server are slower; flag them only where this client
    // could have connected directly.
    const slow =
      !self && bundled && mesh && (route === "relay" || route === "server");
    const state = self
      ? "本机"
      : d.online
        ? routeText[route] || "在线"
        : seen || "离线";
    const same = self
      ? undefined
      : list?.find((x) => x.id !== d.id && named(x) === named(d));
    const twin = same
      ? same.id === status?.id
        ? "与本机同名"
        : "有同名设备"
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
                aria-label="设备名称"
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
                  保存
                </button>
                <button type="button" onClick={() => edit(undefined)}>
                  取消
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
            <span className="device-services" title="设备提供的服务">
              {offered[d.id].services.map((s) => (
                <i key={s}>{labels[s] || s}</i>
              ))}
            </span>
          )}
        </div>
        <span
          className={
            d.online ? "device-on" + (slow ? " slow" : "") : "device-off"
          }
          title={
            slow
              ? `未能直连，${state}，速度可能较慢`
              : !d.online && seen
                ? "最后在线 " + seen
                : undefined
          }
        >
          {state}
        </span>
        <details className="device-menu">
          <summary aria-label={"更多 " + d.name} title="更多">
            <Ellipsis />
          </summary>
          <div>
            <button
              aria-label={"重命名 " + d.name}
              onClick={(e) => {
                e.currentTarget.closest("details")!.open = false;
                say("");
                type(d.name);
                edit(d.id);
              }}
            >
              重命名
            </button>
            {/* This client leaves the account by signing out. */}
            {!self && (
              <button
                className="logout"
                aria-label={"移除 " + d.name}
                onClick={(e) => {
                  e.currentTarget.closest("details")!.open = false;
                  if (!confirm(`移除「${d.name}」？该设备需重新登录才能使用。`))
                    return;
                  say("");
                  request(`devices/${d.id}/revoke`, "POST")
                    .then(() => refresh((n) => n + 1))
                    .catch((e) => say((e as Error).message || "移除失败"));
                }}
              >
                移除设备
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
        <h2>我的设备</h2>
        {list && list.length > 0 && (
          <small className="home-count">
            {list.length} 台，{online} 台在线
          </small>
        )}
      </header>
      {!mesh && (
        <p className="home-note">
          此空间未启用设备组网，设备之间经服务器转发。
        </p>
      )}
      {native && (node.failure || node.report?.revoked) && (
        <p className="device-warning">
          {node.report?.revoked ? "本机已从账号设备中移除。" : node.failure}
          <button onClick={node.join}>重新加入</button>
        </p>
      )}
      {!!awake.length && (
        <ul className="device-list home-grid">{awake.map(item)}</ul>
      )}
      {!!asleep.length && (
        <>
          <h3 className="device-group">离线 {asleep.length} 台</h3>
          <ul className="device-list device-rows">{asleep.map(item)}</ul>
        </>
      )}
      {list?.length === 0 && <p>还没有设备加入此账号。</p>}
      <div role="alert">{message || unread}</div>
    </article>
  );
}
