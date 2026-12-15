import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { authorized, type Store } from "./modules";
import { businessPublisher, permit } from "./sdk";
import { normalize } from "./workspaces";
import { accountsServer, desktop, windows, type Active } from "./transport";

export const cloudID = "org.anypath.business.cloud";
export function cloudService(store: Store) {
  return store.plugins.some(
    (p) =>
      p.current.manifest.id === cloudID &&
      p.current.fingerprint === businessPublisher &&
      authorized(p) &&
      permit(p, "cloud.read") &&
      permit(p, "cloud.refresh") &&
      permit(p, "download.start"),
  );
}
export const deviceLabel = () =>
  localStorage.getItem("anypath.device.label") || "Windows 设备";
export const defaults = {
  account: "pikpak",
  folder: "",
  auto: "",
  automatic: false,
};
export type Settings = typeof defaults;
function validate(p: Settings) {
  if (
    typeof p.account !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/.test(p.account)
  )
    throw Error("请填写 2 至 64 位 rclone 远端名称，不含冒号");
  if (typeof p.automatic !== "boolean" || (p.automatic && !p.auto))
    throw Error("请指定自动下载目录");
  for (const dir of [p.auto, p.folder]) {
    if (
      typeof dir !== "string" ||
      new TextEncoder().encode(dir).length > 512 ||
      (dir &&
        (/[\\:*?"<>|\x00-\x1f\x7f]/.test(dir) ||
          dir
            .split("/")
            .some(
              (s) =>
                !s ||
                /[. ]$/.test(s) ||
                /\.anypath-part|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(
                  s,
                ),
            )))
    )
      throw Error("目录请使用相对路径，例如 视频/收藏");
  }
  return {
    account: p.account,
    auto: p.automatic ? p.auto : "",
    folder: p.folder,
  };
}
const slot = (origin: string) => "anypath.cloud.v1." + normalize(origin);
export function readSettings(origin: string): Settings {
  const text = localStorage.getItem(slot(origin));
  const p: Settings = text ? JSON.parse(text) : defaults;
  validate(p);
  return p;
}
export function serviceProfile(enabled: boolean, origin: string) {
  return enabled ? validate(readSettings(origin)) : null;
}
// In the official account space the download service belongs to this
// client's account device; elsewhere to a paired or manual agent.
export const accountDevice = (active?: Active) =>
  desktop && !!active && !!accountsServer && active.origin === accountsServer;
export async function saveSettings(
  origin: string,
  p: Settings,
  active?: Active,
) {
  const profile = validate(p),
    server = normalize(origin);
  const key = slot(server);
  const before = localStorage.getItem(key);
  localStorage.setItem(key, JSON.stringify(p));
  try {
    if (accountDevice(active)) {
      await invoke("node_cloud", { cloud: profile });
      return true;
    }
    return await invoke<boolean>("configure_device", {
      owner: active?.id ?? "",
      server,
      profile,
    });
  } catch (e) {
    if (before === null) localStorage.removeItem(key);
    else localStorage.setItem(key, before);
    throw e;
  }
}
// Manual agents belong to local mode. Paired agents belong to a single session.
// A browser or an unpaired space must never control another client's service.
async function syncService(enabled: boolean, active?: Active) {
  if (active && !active.pair) return;
  const server =
    active?.origin || (await invoke<string | null>("device_running"));
  if (!server) return;
  await invoke("configure_device", {
    owner: active?.id ?? "",
    server,
    profile: serviceProfile(enabled, server),
  });
}

export function useDeviceServices(
  store: Store,
  active: Active | undefined,
  ready: boolean,
  setError: (message: string) => void,
  // ID of this client's running account device, if any.
  device?: string,
) {
  const enabled = cloudService(store);
  const account = accountDevice(active);
  // The account device downloads while the PikPak plugin is enabled here.
  useEffect(() => {
    if (!account || !ready || !device) return;
    Promise.resolve()
      .then(() =>
        invoke("node_cloud", {
          cloud: serviceProfile(enabled, active!.origin),
        }),
      )
      .catch((e) => setError("下载服务更新失败。" + String(e)));
  }, [account, enabled, ready, device]);
  useEffect(() => {
    if (!active || !ready) return;
    let current = true;
    if (active.pair)
      Promise.resolve()
        .then(() =>
          invoke("pair_workspace", {
            id: active.id,
            label: deviceLabel(),
            profile: serviceProfile(enabled, active.origin),
          }),
        )
        .catch((e) => {
          if (current) setError(String(e));
        });
    return () => {
      current = false;
    };
  }, [active, ready]);
  useEffect(() => {
    if (!windows || !ready) return;
    syncService(enabled, active).catch((e) =>
      setError("网盘服务更新失败，请检查本机设备。" + String(e)),
    );
  }, [active, enabled, ready]);
}
