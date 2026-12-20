// State of background instances and plugin device IDs
// (openspec/changes/pomodoro-plugin, plugin-background).
import { useSyncExternalStore } from "react";

// A random ID per space and plugin on this device, so a plugin can tell its
// devices apart without learning the account's device ID. It outlives the
// plugin and leaves with the space's data.
const devicePrefix = (slot: string) => "plugin-device:" + slot + ":";
export function pluginDevice(slot: string, plugin: string) {
  const name = devicePrefix(slot) + plugin;
  try {
    const saved = localStorage.getItem(name);
    if (saved && /^[A-Za-z0-9_-]{22}$/.test(saved)) return saved;
  } catch {
    /* Falls through to a fresh ID for this run. */
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  try {
    localStorage.setItem(name, id);
  } catch {
    /* Stays the same for this run only. */
  }
  return id;
}
export function forgetDevices(slot: string) {
  const prefix = devicePrefix(slot);
  for (const k of Object.keys(localStorage))
    if (k.startsWith(prefix)) localStorage.removeItem(k);
}

// Why a plugin's background instance stopped, for its details.
const failures = new Map<string, string>();
let version = 0;
const watchers = new Set<() => void>();
export function reportBackground(plugin: string, error: string | undefined) {
  if ((failures.get(plugin) ?? undefined) === error) return;
  if (error === undefined) failures.delete(plugin);
  else failures.set(plugin, error);
  version++;
  for (const fn of watchers) fn();
}
export function useBackgroundError(plugin: string) {
  useSyncExternalStore(
    (fn) => {
      watchers.add(fn);
      return () => watchers.delete(fn);
    },
    () => version,
  );
  return failures.get(plugin);
}
