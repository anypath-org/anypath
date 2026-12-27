import { t, said } from "../i18n";
import { useEffect, useState } from "react";
import { invoke } from "./invoke";
import { listen } from "@tauri-apps/api/event";
import { bundled } from "./transport";
import { target } from "./target";
import type { Store } from "./modules";
import { hasProgram, permit, type Manifest } from "./sdk";

// Native plugins run in the device program on desktops (docs/decisions/0011).
// The page hands it the packages installed in the open space; the device
// program verifies them again, downloads and runs their programs.
export const nativeHost =
  bundled && ["windows", "macos", "linux"].includes(target.platform);

// Whether a plugin's program runs here and uses the internet.
export const choosesProxy = (m: Manifest) =>
  m.view === "native" && !!m.network && runsHere(m);

export type NativeState = {
  id: string;
  version?: string;
  state: "downloading" | "starting" | "running" | "failed" | "stopped";
  error?: string;
  services?: string[];
  // Bytes of the program, while downloading.
  received?: number;
  size?: number;
};

// Runs the native plugins of a space while it is open and signed in;
// otherwise none run.
export function useNativePlugins(
  origin: string | undefined,
  store: Store,
  on: boolean,
) {
  const natives = store.plugins
    .filter((p) => hasProgram(p.current.manifest, target))
    .map((p) => ({
      package: p.current.source,
      enabled: p.enabled && !p.blocked,
      // The host replaces "proxy" with the address saved in settings.
      network: choosesProxy(p.current.manifest) ? p.network : undefined,
      notify: permit(p, "notifications") || undefined,
    }));
  const key = JSON.stringify(
    natives.map((n) => [n.package.signature, n.enabled, n.network, n.notify]),
  );
  useEffect(() => {
    if (!nativeHost) return;
    void invoke("plugins_space", {
      server: on ? origin : null,
      plugins: on ? natives : [],
    }).catch(() => {});
  }, [origin, on, key]);
}

const readable = (list: NativeState[] | null) =>
  (list || []).map((s) => (s.error ? { ...s, error: said(s.error) } : s));
// Undefined until the device program has answered.
export function useNativeStates() {
  const [states, set] = useState<NativeState[]>();
  useEffect(() => {
    if (!nativeHost) return;
    let current = true;
    void invoke<NativeState[]>("plugins_state")
      .then((s) => current && set((now) => now ?? readable(s)))
      .catch(() => {});
    const unlisten = listen<NativeState[]>("plugins", ({ payload }) => {
      if (current) set(readable(payload));
    }).catch(() => () => {});
    return () => {
      current = false;
      void unlisten.then((f) => f());
    };
  }, []);
  return states;
}

export const nativeText: Record<NativeState["state"], string> = {
  downloading: t("正在下载"),
  starting: t("正在启动"),
  running: t("运行中"),
  failed: t("已停止"),
  stopped: t("未运行"),
};

export const stateText = (s: NativeState) =>
  s.state === "downloading" && s.size
    ? t("正在下载 {0}%", Math.floor((100 * (s.received ?? 0)) / s.size))
    : nativeText[s.state];

// Whether this device runs a program for the plugin.
export const runsHere = (m: Manifest) =>
  nativeHost && m.view === "native" && hasProgram(m, target);
