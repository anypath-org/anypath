import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ChevronLeft,
  File,
  Folder,
  FolderPlus,
  Monitor,
  Smartphone,
  Server,
  Trash2,
} from "lucide-react";
import { bundled, type Active } from "./transport";

// Devices of the official account (docs/decisions/0009-device-mesh.md).
// Native clients join the account as a device after sign-in. The host keeps
// the device credential; the page only sees the local proxy and its token.
export type Share = { name: string; path: string };
export type NodeStatus = {
  id: string;
  proxy: string;
  token: string;
  mesh: "" | "joining" | "online" | "offline" | "disabled";
};
export type NodeReport = {
  status?: NodeStatus;
  shares?: Share[];
  os?: string;
  error?: string;
  revoked?: boolean;
  // Download service settings in effect on this device, and why it is not
  // offered despite them.
  cloud?: { account: string; auto: string; folder: string };
  cloudProblem?: string;
};
export type Device = {
  id: string;
  name: string;
  platform: string;
  online: boolean;
  created: number;
  seen: number;
  services?: string[];
  // The account's download device, whether it was chosen or picked.
  downloader?: boolean;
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
  share: (shares: Share[]) => Promise<void>;
};

export function useNode(active: Active | undefined, enabled: boolean): Node {
  const [report, set] = useState<NodeReport>(),
    [failure, fail] = useState(""),
    [attempt, retry] = useState(0);
  const server = active?.origin || "";
  const on = enabled && !!active;
  useEffect(() => {
    if (!on) return;
    let current = true;
    const join = () =>
      invoke<NodeReport | null>("node_join", { id: active!.id })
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
  }, [on, active?.id, attempt]);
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
    async share(shares) {
      const r = await invoke<NodeReport | null>("node_shares", { shares });
      if (r) set(r);
    },
  };
}

const segment = (s: string) => s.split("/").map(encodeURIComponent).join("/");
// Address of a device service path such as "files/movies/a.mp4". Native
// clients go through the local proxy, which picks the private network or
// falls back to the account server; browsers use the account server.
export function deviceURL(
  status: NodeStatus | undefined,
  device: string,
  path: string,
) {
  if (status)
    return `${status.proxy}/d/${device}/${segment(path)}?t=${status.token}`;
  return `/api/devices/${device}/svc/${segment(path)}`;
}

const meshText: Record<string, string> = {
  joining: "正在加入设备网络",
  online: "设备网络已连接",
  offline: "设备网络暂不可用，经账号服务器转发",
  disabled: "账号服务器未开启设备网络，经账号服务器转发",
};
const platformText: Record<string, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
  android: "Android",
  server: "服务器",
};
const icon = (platform: string) =>
  platform === "android" ? (
    <Smartphone />
  ) : platform === "server" ? (
    <Server />
  ) : (
    <Monitor />
  );
const media = /\.(mp4|webm|m4v|mov|mp3|m4a|ogg|wav|flac|png|jpe?g|gif|webp)$/i;

type Entry = { name: string; dir?: boolean; size?: number };
function size(n = 0) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return (i ? n.toFixed(1) : n) + " " + units[i];
}

function Browser({
  device,
  status,
  close,
}: {
  device: Device;
  status?: NodeStatus;
  close: () => void;
}) {
  const [path, go] = useState(""),
    [items, load] = useState<Entry[]>(),
    [message, say] = useState(""),
    [open, show] = useState(""),
    [route, setRoute] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    load(undefined);
    say("");
    fetch(deviceURL(status, device.id, "files/" + path + (path ? "/" : "")), {
      signal: ctrl.signal,
      credentials: "same-origin",
    })
      .then(async (r) => {
        setRoute(r.headers.get("X-AnyPath-Route") || "");
        if (!r.ok) throw Error((await r.text()) || "无法读取目录");
        load((await r.json()) as Entry[]);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) say((e as Error).message || "无法读取目录");
      });
    return () => ctrl.abort();
  }, [path, device.id, status?.proxy]);
  const parts = path ? path.split("/") : [];
  const url = (name: string) =>
    deviceURL(status, device.id, "files/" + (path ? path + "/" : "") + name);
  return (
    <div className="device-browser">
      <header>
        <button
          aria-label={path ? "上一级" : "返回设备列表"}
          onClick={() => (path ? go(parts.slice(0, -1).join("/")) : close())}
        >
          <ChevronLeft />
        </button>
        <b>{device.name}</b>
        <span>{path ? "/ " + parts.join(" / ") : "共享目录"}</span>
        {route && (
          <small title="连接路径">
            {route === "server"
              ? "经账号服务器"
              : route === "local"
                ? "本机"
                : "设备网络"}
          </small>
        )}
      </header>
      {open && (
        <div className="device-preview">
          {/\.(png|jpe?g|gif|webp)$/i.test(open) ? (
            <img alt={open} src={url(open)} />
          ) : (
            <video controls autoPlay playsInline src={url(open)} />
          )}
          <button onClick={() => show("")}>关闭预览</button>
        </div>
      )}
      {items === undefined && !message && <p>读取中</p>}
      {items?.length === 0 && (
        <p>{path ? "目录为空" : "这台设备还没有共享目录"}</p>
      )}
      <ul className="device-files">
        {items?.map((e) => (
          <li key={e.name}>
            {e.dir ? (
              <button onClick={() => go((path ? path + "/" : "") + e.name)}>
                <Folder />
                {e.name}
              </button>
            ) : media.test(e.name) ? (
              <button onClick={() => show(e.name)}>
                <File />
                {e.name}
                <small>{size(e.size)}</small>
              </button>
            ) : (
              <a href={url(e.name)} target="_blank" rel="noreferrer">
                <File />
                {e.name}
                <small>{size(e.size)}</small>
              </a>
            )}
          </li>
        ))}
      </ul>
      <div role="alert">{message}</div>
    </div>
  );
}

function Shares({ node }: { node: Node }) {
  const shares = node.report?.shares ?? [];
  const [message, say] = useState("");
  async function save(next: Share[]) {
    say("");
    try {
      await node.share(next);
    } catch (e) {
      say(String(e));
    }
  }
  return (
    <div className="info account-section">
      <h3>本机共享目录</h3>
      <p>同账号的其他设备可以只读访问这些目录。默认不共享任何目录。</p>
      <ul className="device-shares">
        {shares.map((s) => (
          <li key={s.name}>
            <Folder />
            <b>{s.name}</b>
            <span>{s.path}</span>
            <button
              aria-label={"停止共享 " + s.name}
              onClick={() => void save(shares.filter((x) => x !== s))}
            >
              <Trash2 />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="account-inline"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const name = String(data.get("name")).trim(),
            path = String(data.get("path")).trim();
          void save([...shares, { name, path }]).then(() => form.reset());
        }}
      >
        <input
          name="name"
          required
          maxLength={64}
          placeholder="共享名称"
          aria-label="共享名称"
        />
        <input
          name="path"
          required
          placeholder={
            node.report?.os === "windows" ? "D:\\Videos" : "/home/me/Videos"
          }
          aria-label="目录完整路径"
        />
        <button>
          <FolderPlus />
          共享
        </button>
      </form>
      <div role="alert">{message}</div>
    </div>
  );
}

export function AccountDevices({
  request,
  node,
  native,
}: {
  request: Request;
  node: Node;
  native: boolean;
}) {
  const [list, load] = useState<Device[]>(),
    [message, say] = useState(""),
    [browsing, browse] = useState<Device>(),
    [tick, refresh] = useState(0);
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
      .then((d: Device[]) => live.current && load(d))
      .catch(
        (e) => live.current && say((e as Error).message || "无法读取设备列表"),
      );
  }, [tick]);
  if (browsing)
    return (
      <article className="device-card">
        <Browser
          device={browsing}
          status={status}
          close={() => browse(undefined)}
        />
      </article>
    );
  return (
    <article className="device-card account-devices">
      <header>
        <h2>账号设备</h2>
        {native && (
          <span className="device-badge">
            {node.report?.revoked
              ? "本机已被移除"
              : status
                ? meshText[status.mesh] || "本机已加入"
                : node.failure
                  ? "本机未加入"
                  : "正在加入"}
          </span>
        )}
      </header>
      <p>
        同一账号登录的电脑、手机和服务器。服务器上运行{" "}
        <code>anypath-agent login</code> 即可加入。
      </p>
      {native && (node.failure || node.report?.revoked) && (
        <p className="device-warning">
          {node.report?.revoked ? "本机已从账号设备中移除。" : node.failure}
          <button onClick={node.join}>重新加入</button>
        </p>
      )}
      <ul className="device-list">
        {list?.map((d) => {
          const self = d.id === status?.id;
          return (
            <li key={d.id}>
              {icon(d.platform)}
              <div>
                <b>{d.name}</b>
                <small>
                  {platformText[d.platform] || d.platform}
                  {self ? " · 本机" : ""}
                </small>
              </div>
              {d.downloader && <span className="device-badge">下载设备</span>}
              <span className={d.online ? "device-on" : "device-off"}>
                {d.online ? "在线" : "离线"}
              </span>
              {!d.downloader && d.services?.includes("cloud") && (
                <button
                  onClick={() => {
                    say("");
                    request(`devices/${d.id}/downloader`, "POST")
                      .then(() => refresh((n) => n + 1))
                      .catch((e) => say((e as Error).message || "设置失败"));
                  }}
                >
                  设为下载设备
                </button>
              )}
              <button disabled={!d.online} onClick={() => browse(d)}>
                浏览
              </button>
              {!self && (
                <button
                  className="logout"
                  aria-label={"移除 " + d.name}
                  onClick={() => {
                    if (
                      !confirm(`移除「${d.name}」？该设备需重新登录才能使用。`)
                    )
                      return;
                    say("");
                    request(`devices/${d.id}/revoke`, "POST")
                      .then(() => refresh((n) => n + 1))
                      .catch((e) => say((e as Error).message || "移除失败"));
                  }}
                >
                  移除
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {list?.length === 0 && <p>还没有设备加入此账号。</p>}
      {list && list.length > 0 && !list.some((d) => d.downloader) && (
        <p>
          还没有下载设备。在装有 rclone 的电脑上启用 PikPak 插件，或在服务器运行{" "}
          <code>anypath-agent download enable</code>
          ，这台设备就能下载网盘文件。
        </p>
      )}
      <div role="alert">{message}</div>
      {native && !android && status && <Shares node={node} />}
    </article>
  );
}
