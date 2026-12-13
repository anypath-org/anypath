import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { authorized, type Store } from "./modules";
import { businessPublisher, type Verified } from "./sdk";
import { bundled } from "./transport";

export const syncID = "org.anypath.business.sync";
export const consent = "managed-sync-v1";
export function managed(local: boolean, item: Verified) {
  return (
    local &&
    bundled &&
    !/Android|iPad|iPhone|iPod/i.test(navigator.userAgent) &&
    item.manifest.id === syncID &&
    item.fingerprint === businessPublisher
  );
}
export type Folder = {
  id: string;
  path: string;
  mode: string;
  peer: string;
  state: string | null;
  errors: number;
  paused: boolean;
  total: number;
  remaining: number;
  pending: number;
};
export type Status = {
  running: boolean;
  id: string;
  version: string;
  sent: number;
  received: number;
  peers: { name: string; id: string; online: boolean }[];
  folders: Folder[];
};
export function sync<T = Status>(
  op: string,
  params: Record<string, unknown> = {},
) {
  return invoke<T>("sync_engine", { action: { op, ...params } });
}

type Boot = { pending?: boolean; error?: string };
let boot: Boot = {};
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
function update(next: Boot) {
  boot = next;
  listeners.forEach((fn) => fn());
}
export function useBoot() {
  return useSyncExternalStore(subscribe, () => boot);
}
export async function startSync() {
  if (boot.pending) return;
  update({ pending: true });
  try {
    await sync("start");
    update({});
  } catch (e) {
    update({ error: String(e) });
  }
}
export function useSyncBoot(local: boolean, store: Store, ready: boolean) {
  const enabled =
    ready &&
    store.plugins.some(
      (p) => managed(local, p.current) && p.data === consent && authorized(p),
    );
  useEffect(() => {
    if (enabled) void startSync();
  }, [enabled]);
}
export async function stopSync(remove: boolean, purge: boolean) {
  await (remove ? sync("remove", { purge }) : sync("stop"));
  update({});
}
