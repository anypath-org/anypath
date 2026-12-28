import { original } from "../i18n";
import type { SyncSpace } from "./sync";
import { createContext } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { bundled } from "./transport";
import type { NodeStatus } from "./devices";

// Device services for web views (openspec file-plugins). The host reaches
// devices for the plugin: desktops and Android through the local proxy,
// browsers through the space server. The plugin never sees the proxy
// token, the session or a device credential.
export type ServiceHost = {
  origin: string;
  // The space declares a device network; services are published only then.
  mesh: boolean;
  status?: NodeStatus;
  request: (path: string) => Promise<Response>;
  // Synced plugin data of the space (openspec/changes/pomodoro-plugin).
  sync?: SyncSpace;
  // Whose secrets this device keeps: the space and the account
  // (openspec/changes/sync-key). Unset in browsers.
  vault?: string;
};
export const ServiceContext = createContext<ServiceHost | undefined>(undefined);

export type DeviceInfo = {
  id: string;
  name: string;
  platform: string;
  online: boolean;
  self: boolean;
  services: string[];
  // How this device is reached now: local, direct, relay, mesh or server.
  route: string;
};

const requestLimit = 64 * 1024 * 1024;
const responseLimit = 32 * 1024 * 1024;
const passHeaders = ["range", "content-type", "if-match", "if-none-match"];
const keepHeaders = [
  "content-type",
  "content-length",
  "content-range",
  "etag",
  "last-modified",
  "x-anypath-route",
];

// A service path with an optional query, such as "v1/docs/a b.txt?upload".
function address(
  h: ServiceHost,
  device: string,
  service: string,
  path: string,
) {
  if (!/^[a-f0-9]{32}$/.test(device)) throw Error(original("设备无效"));
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(service))
    throw Error(original("服务无效"));
  const at = path.indexOf("?");
  const [raw, query] =
    at < 0 ? [path, ""] : [path.slice(0, at), path.slice(at + 1)];
  const trimmed = raw.replace(/^\/+/, "");
  const parts = trimmed ? trimmed.split("/") : [];
  if (parts.some((p) => p === "." || p === ".."))
    throw Error(original("路径无效"));
  if (/[#\s]/.test(query)) throw Error(original("路径无效"));
  const rest = [service, ...parts].map(encodeURIComponent).join("/");
  if (h.status)
    return `${h.status.proxy}/d/${device}/${rest}${query ? "?" + query : ""}`;
  if (bundled) throw Error(original("本机设备未运行，请稍后重试"));
  return `/api/devices/${device}/svc/${rest}${query ? "?" + query : ""}`;
}

// An address the player loads by itself. Desktops and Android get one signed
// by the shell for this file alone, so the proxy token never reaches a media
// element or another program; browsers go through the space server with the
// session cookie.
export async function playAddress(
  h: ServiceHost,
  device: string,
  service: string,
  path: string,
) {
  if (/[?#]/.test(path)) throw Error(original("路径无效"));
  const plain = address(h, device, service, path);
  if (!bundled) return plain;
  return invoke<string>("play_address", { device, service, path });
}

export type CallInit = {
  method: string;
  headers: Record<string, string>;
  body: Blob | ArrayBuffer | string | null;
};
export type CallResult = {
  status: number;
  headers: Record<string, string>;
  body: ArrayBuffer;
};

export async function callService(
  h: ServiceHost,
  device: string,
  service: string,
  path: string,
  init: CallInit,
  signal?: AbortSignal,
): Promise<CallResult> {
  const method = init.method;
  if (!["GET", "HEAD", "PUT", "POST", "DELETE"].includes(method))
    throw Error(original("不支持的请求方法"));
  const body = init.body;
  if (body !== null && (method === "GET" || method === "HEAD"))
    throw Error(original("此请求不能带内容"));
  const size =
    body === null
      ? 0
      : typeof body === "string"
        ? body.length * 3
        : body instanceof Blob
          ? body.size
          : body.byteLength;
  if (size > requestLimit) throw Error(original("单次请求内容超过 64 MB"));
  const headers = new Headers();
  for (const [k, v] of Object.entries(init.headers ?? {}))
    if (passHeaders.includes(k.toLowerCase()) && typeof v === "string")
      headers.set(k, v);
  if (h.status) headers.set("X-AnyPath-Token", h.status.token);
  const r = await fetch(address(h, device, service, path), {
    method,
    headers,
    body,
    credentials: h.status ? "omit" : "same-origin",
    cache: "no-store",
    signal,
  });
  const out: Record<string, string> = {};
  for (const k of keepHeaders) {
    const v = r.headers.get(k);
    if (v !== null) out[k] = v;
  }
  if (!h.status) out["x-anypath-route"] = "server";
  const reader = r.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    if (!reader) break;
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > responseLimit) {
      await reader.cancel();
      throw Error(original("响应超过 32 MB，请分段读取或保存到本机"));
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    buf.set(c, at);
    at += c.byteLength;
  }
  return { status: r.status, headers: out, body: buf.buffer };
}

const cacheKey = (origin: string) => "anypath.services." + origin;
function cached(origin: string): Record<string, string[]> {
  try {
    const v = JSON.parse(localStorage.getItem(cacheKey(origin)) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

// Devices of the account with the services each publishes. Offline
// devices keep the services they had when last seen. With `own`, only this
// device. `each` receives every device as soon as it is known, so a slow
// device does not hold back the others.
export async function listDevices(
  h: ServiceHost,
  own = false,
  each?: (d: DeviceInfo) => void,
): Promise<DeviceInfo[]> {
  if (!h.mesh) return [];
  const r = await h.request("devices");
  const list = (
    (await r.json()) as {
      id: string;
      name: string;
      platform: string;
      online: boolean;
    }[]
  ).filter((d) => !own || d.id === h.status?.id);
  const known = cached(h.origin);
  const out = await Promise.all(
    list.map(async (d) => {
      let services = Array.isArray(known[d.id]) ? known[d.id] : [];
      let route = "";
      if (d.online) {
        try {
          const res = await callService(
            h,
            d.id,
            "info",
            "",
            { method: "GET", headers: {}, body: null },
            AbortSignal.timeout(5000),
          );
          const info = JSON.parse(new TextDecoder().decode(res.body));
          if (res.status === 200 && Array.isArray(info.services)) {
            services = info.services.filter(
              (s: unknown) => typeof s === "string",
            );
            known[d.id] = services;
          }
          route = res.headers["x-anypath-route"] ?? "";
        } catch {
          /* Unreachable now: keep what was known. */
        }
      }
      const info: DeviceInfo = {
        id: d.id,
        name: d.name,
        platform: d.platform,
        online: d.online,
        self: d.id === h.status?.id,
        services,
        route,
      };
      each?.(info);
      return info;
    }),
  );
  try {
    localStorage.setItem(cacheKey(h.origin), JSON.stringify(known));
  } catch {
    /* The cache is optional. */
  }
  return out;
}

export type Progress = { received: number; total?: number };
let saves = 0;

// Saves a service file to this device. Desktops ask where; Android puts it
// in Downloads; browsers download it themselves. The content never passes
// through the plugin.
export async function saveFile(
  h: ServiceHost,
  device: string,
  service: string,
  path: string,
  name: string,
  progress: (p: Progress) => void,
): Promise<{ name: string } | null> {
  const clean =
    name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 200) || "download";
  if (!bundled) {
    const a = document.createElement("a");
    a.href = address(h, device, service, path);
    a.download = clean;
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
    return { name: clean };
  }
  address(h, device, service, path);
  const id = ++saves;
  const stop = await listen<Progress & { id: number }>(
    "save",
    ({ payload }) => {
      if (payload.id === id)
        progress({
          received: payload.received,
          total: payload.total ?? undefined,
        });
    },
  ).catch(() => () => {});
  try {
    const saved = await invoke<string | null>("service_save", {
      id,
      device,
      service,
      path,
      name: clean,
    });
    return saved === null ? null : { name: saved };
  } finally {
    stop();
  }
}
