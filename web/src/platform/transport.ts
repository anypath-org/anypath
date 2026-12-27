import { locale, t } from "../i18n";
import { createContext } from "react";
import { invoke } from "./invoke";
import { normalize, type Space } from "./workspaces";

export type Active = Space & { id: string };
export const Enter = createContext<(space: Active) => void>(() => {
  throw Error(t("无法切换空间"));
});
export const bundled =
  ["tauri:", "https:", "http:"].includes(location.protocol) &&
  ["localhost", "tauri.localhost"].includes(location.hostname) &&
  "__TAURI_INTERNALS__" in window;
export const windows = bundled && navigator.userAgent.includes("Windows");
// Official builds set VITE_ACCOUNTS_URL. They open the account space at
// start and offer no signed-out local space (docs/decisions/0008).
export const accountsServer = (() => {
  try {
    return normalize(import.meta.env.VITE_ACCOUNTS_URL || "");
  } catch {
    return "";
  }
})();
// A space this client is signed in to. It opens offline at start; signing
// out or a rejected session clears it (openspec/changes/remove-local-space).
const sessionKey = (origin: string) => "anypath.session." + origin;
export const hasSession = (origin: string) =>
  localStorage.getItem(sessionKey(origin)) === "1";
export function rememberSession(origin: string, on: boolean) {
  try {
    if (on) localStorage.setItem(sessionKey(origin), "1");
    else localStorage.removeItem(sessionKey(origin));
  } catch {
    // Without storage the space simply does not open offline.
  }
}
type Reply = { status: number; body: string };
export async function requestSpace(
  active: Active | undefined,
  path: string,
  method: string,
  body: string,
  signal?: AbortSignal,
) {
  if (!active) {
    if (bundled) throw Error(t("请先连接空间"));
    return fetch("/api/" + path, {
      method,
      headers: {
        ...(body && { "Content-Type": "application/json" }),
        "Accept-Language": locale, // of the letters it sends
      },
      body: body || undefined,
      signal,
    });
  }
  signal?.throwIfAborted();
  // Synced plugin data takes its own command, which carries the method.
  const data = path.startsWith("plugin-data/");
  const reply = await invoke<Reply>(
    data ? "workspace_plugin_data" : "workspace_request",
    data
      ? { id: active.id, key: path.slice(12), method, body }
      : { id: active.id, path, body, language: locale },
  ).catch((e) => {
    throw Error(String(e));
  });
  signal?.throwIfAborted();
  return new Response(reply.status === 204 ? null : reply.body, {
    status: reply.status,
  });
}
