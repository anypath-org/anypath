import { original } from "../i18n";
// Synced plugin data (openspec/changes/pomodoro-plugin, docs/decisions/0013):
// one string per account and plugin, kept by the space server. The host
// derives the key, so a plugin reaches only its own document.

export type SyncDoc = {
  value: string;
  revision: number;
  time: number;
  offline?: boolean;
};
export type SyncWrite =
  { ok: true; revision: number; time: number } | ({ ok: false } & SyncDoc);
// How the host reaches the space: status and text of one API request.
export type SyncSpace = {
  slot: string;
  pluginData: boolean;
  send: (
    path: string,
    method: string,
    body: string,
  ) => Promise<{ status: number; text: string }>;
};

export const syncLimit = 65536;
// Publisher digest and plugin ID: plugins of another publisher with the same
// ID get another document.
export const syncKey = (fingerprint: string, id: string) =>
  fingerprint.slice(0, 32) + "." + id;
const cacheKey = (slot: string, key: string) =>
  "plugin-sync:" + slot + ":" + key;
const UNSUPPORTED = original("此空间不支持同步数据");
const OFFLINE = original("无法连接空间，未能同步");

function document(text: string): SyncDoc {
  const d = JSON.parse(text);
  if (
    !d ||
    typeof d.value !== "string" ||
    typeof d.revision !== "number" ||
    typeof d.time !== "number"
  )
    throw Error(original("空间返回的同步数据无效"));
  return { value: d.value, revision: d.revision, time: d.time };
}
function remember(s: SyncSpace, key: string, d: SyncDoc) {
  try {
    localStorage.setItem(
      cacheKey(s.slot, key),
      JSON.stringify({ value: d.value, revision: d.revision, time: d.time }),
    );
  } catch {
    /* A full or private storage only loses the offline copy. */
  }
}
function cached(s: SyncSpace, key: string): SyncDoc | undefined {
  try {
    const d = document(localStorage.getItem(cacheKey(s.slot, key)) || "");
    return { ...d, offline: true };
  } catch {
    return undefined;
  }
}
// Failures of the request itself, as opposed to an answer from the space.
async function reach(s: SyncSpace, key: string, method: string, body = "") {
  if (!s.pluginData) throw Error(UNSUPPORTED);
  try {
    return await s.send("plugin-data/" + key, method, body);
  } catch {
    return undefined;
  }
}
const failure = (r: { status: number; text: string }) =>
  Error(r.text.trim() || original("同步失败（{0}）", r.status));

export async function readSync(s: SyncSpace, key: string): Promise<SyncDoc> {
  const r = await reach(s, key, "GET");
  if (!r) {
    const last = cached(s, key);
    if (last) return last;
    throw Error(OFFLINE);
  }
  if (r.status !== 200) throw failure(r);
  const d = document(r.text);
  remember(s, key, d);
  return d;
}

export async function writeSync(
  s: SyncSpace,
  key: string,
  value: string,
  revision: number,
): Promise<SyncWrite> {
  if (value.length > syncLimit)
    throw Error(original("同步数据超过 65536 个字符的上限"));
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw Error(original("版本号无效"));
  const r = await reach(s, key, "PUT", JSON.stringify({ value, revision }));
  if (!r) throw Error(OFFLINE);
  if (r.status === 409) {
    const d = document(r.text);
    remember(s, key, d);
    return { ok: false, ...d };
  }
  if (r.status !== 200) throw failure(r);
  const d = document(r.text);
  remember(s, key, { value, revision: d.revision, time: d.time });
  announce(key);
  return { ok: true, revision: d.revision, time: d.time };
}

export async function clearSync(s: SyncSpace, key: string) {
  const r = await reach(s, key, "DELETE");
  if (!r) throw Error(OFFLINE);
  if (r.status !== 204) throw failure(r);
  remember(s, key, { value: "", revision: 0, time: Date.now() });
  announce(key);
}

// Change notices: the space announces `plugin-data:<key>` on the event
// channel; a local write announces itself at once. An empty key means every
// document may have changed, as after the channel reconnects.
const changes = new EventTarget();
export function announce(key: string) {
  changes.dispatchEvent(new CustomEvent("change", { detail: key }));
}
export function watchSync(key: string, fn: () => void) {
  const listener = (e: Event) => {
    const changed = (e as CustomEvent<string>).detail;
    if (!changed || changed === key) fn();
  };
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
}

// Drops the offline copies of a space when this device forgets it.
export function forgetSync(slot: string) {
  const prefix = cacheKey(slot, "");
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith(prefix)) localStorage.removeItem(k);
  }
}
