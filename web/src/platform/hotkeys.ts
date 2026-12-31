import { t } from "../i18n";
// Global hotkeys of web plugins (openspec/changes/pomodoro-plugin,
// plugin-hotkeys) and native plugins (openspec/changes/screenshot-plugin). The page is the only one to decide: from the open space,
// the plugins' state and this device's key settings it works out the full
// list and hands it to the shell, which registers the difference.
import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";
import { nativeHost } from "./native";
import { target } from "./target";
import { syncKey } from "./sync";
import {
  hasProgram,
  hotkeysIn,
  parseHotkey,
  permit,
  type Installed,
  type Manifest,
  type Target,
} from "./sdk";
import type { Store } from "./modules";

// ok, busy (taken by the system, another program, key mappings or another
// plugin of this space), invalid, unsupported (Wayland), or off (disabled
// here by the user).
export type HotkeyState = "ok" | "busy" | "invalid" | "unsupported" | "off";
type Binding = { plugin: string; action: string; key: string };
type Outcome = { plugin: string; action: string; state: HotkeyState };

export const pluginKey = (p: Installed) =>
  syncKey(p.current.fingerprint, p.current.manifest.id);

// Key settings of this device: per space slot, plugin and action, a key or
// null for disabled. Absent means the plugin's default.
type Settings = Record<string, Record<string, string | null>>;
const settingsKey = (slot: string) => "plugin-hotkeys:" + slot;
function readSettings(slot: string): Settings {
  try {
    const v = JSON.parse(localStorage.getItem(settingsKey(slot)) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
export function forgetHotkeys(slot: string) {
  localStorage.removeItem(settingsKey(slot));
}

// What the details panel shows, and who to tell when it changes.
// Two counters: settings changes make the page register again, outcomes
// only redraw.
const states = new Map<string, HotkeyState>();
let version = 0,
  edits = 0;
const watchers = new Set<() => void>();
function changed(edited = false) {
  version++;
  if (edited) edits++;
  for (const fn of watchers) fn();
}
function subscribe(fn: () => void) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

// Changes a key: a key string, null to disable, undefined for the default.
export function setHotkey(
  slot: string,
  plugin: string,
  action: string,
  key: string | null | undefined,
) {
  const all = readSettings(slot);
  const own = { ...all[plugin] };
  if (key === undefined) delete own[action];
  else own[action] = key;
  all[plugin] = own;
  localStorage.setItem(settingsKey(slot), JSON.stringify(all));
  changed(true);
}

// Resolves once the shell has answered the last change, so the states shown
// belong to the new keys.
export const settled = () =>
  new Promise<void>((done) => {
    const before = edits;
    const finish = () => {
      clearTimeout(timer);
      stop();
      done();
    };
    const timer = setTimeout(finish, 2000);
    const stop = subscribe(() => edits === before && finish());
  });

// The key each declared action uses here, or null when disabled.
export function hotkeysOf(slot: string, p: Installed) {
  const m = p.current.manifest;
  const own = readSettings(slot)[pluginKey(p)] ?? {};
  return hotkeysIn(m).map((h) => {
    const set = own[h.id];
    const key =
      set === null
        ? null
        : typeof set === "string" && parseHotkey(set)
          ? set
          : h.key;
    return { ...h, key, custom: set !== undefined };
  });
}

export const runsInBackground = (p: Installed) =>
  nativeHost &&
  p.current.manifest.view === "web" &&
  p.current.manifest.permissions.every((k) => permit(p, k)) &&
  permit(p, "background");

// Who takes a press: a web plugin's background instance, or the program of
// a native plugin on this device.
const programTakes = (p: Installed) =>
  nativeHost &&
  p.current.manifest.view === "native" &&
  hasProgram(p.current.manifest, target);
const takesHotkeys = (p: Installed) =>
  permit(p, "hotkeys") && (runsInBackground(p) || programTakes(p));

// Hands an action to the plugin's program. A press while the program is not
// running is dropped and the user told, never sent later.
function toProgram(p: Installed, action: string) {
  const m = p.current.manifest;
  invoke("plugin_local", {
    id: m.id,
    method: "POST",
    path: "hotkey",
    kind: "application/json",
    body: JSON.stringify({ action }),
  }).catch((e) =>
    invoke("notify_schedule", {
      item: {
        plugin: pluginKey(p),
        name: m.name,
        id: "hotkey",
        at: null,
        title: t("插件尚未就绪"),
        body: typeof e === "string" ? e.slice(0, 200) : t("请稍后再试"),
      },
    }).catch(() => {}),
  );
}

// One spelling per key, so Mod+Alt+P and Alt+Ctrl+P on Windows collide.
function canonical(key: string, platform: Target["platform"]) {
  const k = parseHotkey(key);
  if (!k) return key;
  const mac = platform === "macos";
  const has = (m: string) => k.modifiers.includes(m as never);
  return [
    (has("Ctrl") || (!mac && has("Mod"))) && "C",
    has("Alt") && "A",
    has("Shift") && "S",
    mac && has("Mod") && "M",
    k.code,
  ]
    .filter(Boolean)
    .join("+");
}

// Registers the hotkeys of the open space while it is open and signed in.
export function useHotkeys(slot: string, store: Store, on: boolean) {
  const settings = useSyncExternalStore(subscribe, () => edits);
  const list: Binding[] = [];
  const local = new Map<string, HotkeyState>();
  const taken = new Set<string>();
  if (on && nativeHost)
    for (const p of store.plugins) {
      if (!takesHotkeys(p)) continue;
      const plugin = pluginKey(p);
      for (const h of hotkeysOf(slot, p)) {
        const id = plugin + " " + h.id;
        if (h.key === null) {
          local.set(id, "off");
          continue;
        }
        const c = canonical(h.key, target.platform);
        if (taken.has(c)) {
          local.set(id, "busy");
          continue;
        }
        taken.add(c);
        list.push({ plugin, action: h.id, key: h.key });
      }
    }
  const wanted = JSON.stringify(list);
  const marks = JSON.stringify([...local]);
  useEffect(() => {
    if (!nativeHost) return;
    let current = true;
    void invoke<Outcome[]>("hotkeys_set", { list: JSON.parse(wanted) })
      .then((out) => {
        if (!current) return;
        states.clear();
        for (const [k, v] of JSON.parse(marks)) states.set(k, v);
        for (const o of out ?? [])
          states.set(o.plugin + " " + o.action, o.state);
        changed();
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [wanted, marks, settings]);
  const programs = on
    ? store.plugins.filter((p) => takesHotkeys(p) && programTakes(p))
    : [];
  useEffect(() => {
    const stops = programs.map((p) =>
      onHotkey(pluginKey(p), (action) => toProgram(p, action)),
    );
    return () => stops.forEach((stop) => stop());
  }, [programs.map((p) => pluginKey(p) + p.current.manifest.version).join()]);
  // Leaving the space releases every key.
  useEffect(
    () => () => {
      if (nativeHost) void invoke("hotkeys_set", { list: [] }).catch(() => {});
    },
    [],
  );
}

export function useHotkeyStates() {
  useSyncExternalStore(subscribe, () => version);
  return (plugin: string, action: string) => states.get(plugin + " " + action);
}

// Presses reported by the shell, for the background instance of the plugin.
const presses = new EventTarget();
let listening = false;
export function onHotkey(plugin: string, fn: (action: string) => void) {
  if (!listening && nativeHost) {
    listening = true;
    void listen<{ plugin: string; action: string }>(
      "plugin-hotkey",
      ({ payload }) =>
        presses.dispatchEvent(new CustomEvent("press", { detail: payload })),
    ).catch(() => (listening = false));
  }
  const handle = (e: Event) => {
    const d = (e as CustomEvent<{ plugin: string; action: string }>).detail;
    if (d?.plugin === plugin && typeof d.action === "string") fn(d.action);
  };
  presses.addEventListener("press", handle);
  return () => presses.removeEventListener("press", handle);
}

// Shows a key the way this platform writes it: ⌃⌥⇧⌘P on macOS, Ctrl+Alt+P
// elsewhere.
export function showHotkey(
  key: string,
  platform: Target["platform"] = target.platform,
) {
  const k = parseHotkey(key);
  if (!k) return key;
  const has = (m: string) => k.modifiers.includes(m as never);
  if (platform === "macos")
    return (
      (has("Ctrl") ? "⌃" : "") +
      (has("Alt") ? "⌥" : "") +
      (has("Shift") ? "⇧" : "") +
      (has("Mod") ? "⌘" : "") +
      k.code
    );
  return [
    (has("Ctrl") || has("Mod")) && "Ctrl",
    has("Alt") && "Alt",
    has("Shift") && "Shift",
    k.code,
  ]
    .filter(Boolean)
    .join("+");
}

// Turns a key press into a key string, or an error to show while recording.
export function recordHotkey(e: KeyboardEvent) {
  const code = /^Key([A-Z])$|^Digit([0-9])$|^(F(?:[1-9]|1[0-2]))$/.exec(e.code);
  if (!code) return undefined;
  const mac = target.platform === "macos";
  const parts = [
    e.ctrlKey && "Ctrl",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    e.metaKey && mac && "Mod",
  ].filter(Boolean) as string[];
  const key = [...parts, code[1] || code[2] || code[3]].join("+");
  return parseHotkey(key)
    ? key
    : Error(mac ? t("须包含 ⌃、⌥ 或 ⌘") : t("须包含 Ctrl 或 Alt"));
}

// What a plugin's page may know: its own actions and the keys they have here.
export const hotkeysShown = (slot: string, p: Installed) =>
  hotkeysOf(slot, p).map((h) => ({
    id: h.id,
    title: h.title,
    key: h.key === null ? null : showHotkey(h.key),
    custom: h.custom && h.key !== null,
    state:
      h.key === null
        ? "off"
        : (states.get(pluginKey(p) + " " + h.id) ?? "unknown"),
  }));

// What the installation prompt lists.
export const hotkeyList = (m: Manifest) =>
  hotkeysIn(m)
    .map((h) => h.title + " " + showHotkey(h.key))
    .join(t("、"));
