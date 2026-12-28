import { original } from "../i18n";
import { invoke } from "@tauri-apps/api/core";
import { bundled } from "./transport";
import type { ServiceHost } from "./services";
import { readSync, writeSync, type SyncSpace } from "./sync";

// Secrets of plugins (openspec/changes/sync-key, docs/decisions/0014). The
// native shell keeps the keys; a plugin only has its texts encrypted and
// opened. Errors stay as written: plugins may receive them.

export const vaultScope = (slot: string, account: string) =>
  slot + "\n" + account;
export function vaultOf(h?: ServiceHost) {
  if (!bundled) throw Error(original("只能在 AnyPath 客户端中使用"));
  if (!h?.vault) throw Error(original("无法确认当前账号，请联网后重新打开"));
  return h.vault;
}
const failed = (e: unknown): never => {
  throw e instanceof Error
    ? e
    : Error(typeof e === "string" ? e : original("操作失败"));
};
const call = <T>(command: string, args: Record<string, unknown>) =>
  invoke<T>("vault_" + command, args).catch(failed) as Promise<T>;

export const loadSecret = async (scope: string, plugin: string) =>
  (await call<string | null>("get", { scope, plugin })) ?? "";
export const saveSecret = (scope: string, plugin: string, text: string) =>
  call<null>("set", { scope, plugin, text });
export const hasSecret = (scope: string, plugin: string) =>
  call<boolean>("has", { scope, plugin });
export const sealText = (scope: string, plugin: string, text: string) =>
  call<string>("seal", { scope, plugin, text });
export const openText = (scope: string, plugin: string, sealed: string) =>
  call<{ text: string; current: boolean } | null>("open", {
    scope,
    plugin,
    sealed,
  });
// What one plugin keeps, or all of the account with its sync key.
export const forgetSecrets = (scope: string, plugin?: string) =>
  call<null>("forget", { scope, plugin: plugin ?? null });
export const syncKeyText = (scope: string) =>
  call<string | null>("sync_key", { scope });
export const saveBackup = (
  plugin: string,
  text: string,
  password: string,
  name: string,
) => call<string | null>("backup", { plugin, text, password, name });
export const openBackup = (plugin: string, file: string, password: string) =>
  call<string>("restore", { plugin, file, password });

// The account's mark is a synced document no publisher can own. It tells
// other devices that there is a sync key and whether a typed one is right.
const markKey = "0".repeat(32) + ".sync-key";
const mark = "#sync-key";
export type KeyState =
  | { step: "ready"; revision: number }
  // The account has none yet: `key` is new and not in use.
  | { step: "new"; key: string; mark: string; revision: number }
  // Another device has it.
  | { step: "enter"; mark: string; revision: number };
export async function newKey(revision: number): Promise<KeyState> {
  const fresh = await call<{ key: string; mark: string }>("fresh_key", {});
  return { step: "new", ...fresh, revision };
}
async function read(space: SyncSpace) {
  const d = await readSync(space, markKey);
  if (d.offline) throw Error(original("无法连接空间，请稍后再试"));
  return d;
}
export async function keyState(
  space: SyncSpace,
  scope: string,
): Promise<KeyState> {
  const d = await read(space);
  if (d.value)
    return (await call<boolean>("follows", { scope, mark: d.value }))
      ? { step: "ready", revision: d.revision }
      : { step: "enter", mark: d.value, revision: d.revision };
  if (!(await syncKeyText(scope))) return newKey(d.revision);
  // The space lost the mark; this device still has the key.
  const r = await writeSync(
    space,
    markKey,
    await sealText(scope, mark, mark),
    d.revision,
  );
  return r.ok
    ? { step: "ready", revision: r.revision }
    : keyState(space, scope);
}
// Puts a new key in use. Returns where things stand: another device may have
// been first.
export async function adoptKey(
  space: SyncSpace,
  scope: string,
  s: Extract<KeyState, { step: "new" }>,
): Promise<KeyState> {
  // The mark goes first, so that no device seals with a key the others were
  // never told about. A repeated attempt finds its own mark.
  if ((await read(space)).value !== s.mark) {
    const r = await writeSync(space, markKey, s.mark, s.revision);
    if (!r.ok) return keyState(space, scope);
  }
  await call("use_key", { scope, key: s.key });
  return { step: "ready", revision: s.revision + 1 };
}
export async function enterKey(scope: string, key: string, mark: string) {
  if (!(await call<boolean>("key_matches", { key, mark })))
    throw Error(original("这不是此账号的同步密钥"));
  await call("use_key", { scope, key });
}
