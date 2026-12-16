import type { Installed, Package } from "../sdk";
import type { Store } from "../modules";

// Web view and native packages are too large for localStorage, which holds
// every space's plugin list. The list keeps a digest; the package itself
// lives here.
type Ref = { ref: string };
const isRef = (v: unknown): v is Ref =>
  !!v &&
  typeof v === "object" &&
  typeof (v as Ref).ref === "string" &&
  /^[0-9a-f]{64}$/.test((v as Ref).ref);

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("anypath-packages", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("packages");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("packages", mode);
      const request = work(tx.objectStore("packages"));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function key(source: Package) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(source.payload + "." + source.signature),
  );
  return Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}
export class Unsaved extends Error {}
const refs = new WeakMap<Package, string>();
const large = (view?: string) => view === "web" || view === "native";
const web = (p: Installed) =>
  [p.current, p.previous].filter((v) => large(v?.manifest.view));

// Stores the web packages of a plugin list. Installing waits for this, so a
// list never names a package that was not written.
export async function stash(plugins: Installed[]) {
  for (const p of plugins)
    for (const v of web(p)) {
      if (refs.has(v!.source)) continue;
      const id = await key(v!.source);
      await run("readwrite", (s) => s.put(v!.source, id));
      refs.set(v!.source, id);
    }
}
// The plugin list as written to localStorage.
export function slim(store: Store) {
  const source = (v: Installed["current"]) => {
    const ref = large(v.manifest.view) && refs.get(v.source);
    if (large(v.manifest.view) && !ref) throw new Unsaved();
    return { ...v, source: ref ? { ref } : v.source };
  };
  return {
    ...store,
    plugins: store.plugins.map((p) => ({
      ...p,
      current: source(p.current),
      previous: p.previous && source(p.previous),
    })),
  };
}
// Puts packages back into a parsed plugin list before it is verified. A
// package that is gone stays a reference, fails verification and is
// quarantined like any other damaged entry.
export async function fill(list: unknown) {
  if (!Array.isArray(list)) return;
  for (const p of list)
    for (const slot of ["current", "previous"]) {
      const v = p?.[slot];
      if (!isRef(v?.source)) continue;
      const found = await run<Package | undefined>("readonly", (s) =>
        s.get(v.source.ref),
      ).catch(() => undefined);
      if (found) {
        refs.set(found, v.source.ref);
        v.source = found;
      }
    }
}
// Drops packages no plugin list refers to any more.
export async function sweep() {
  const used = new Set<string>();
  for (const k of Object.keys(localStorage)) {
    if (!/^anypath\.v1\./.test(k)) continue;
    for (const [, ref] of (localStorage.getItem(k) ?? "").matchAll(
      /"ref":"([0-9a-f]{64})"/g,
    ))
      used.add(ref);
  }
  const all = await run("readonly", (s) => s.getAllKeys());
  for (const id of all)
    if (!used.has(String(id))) await run("readwrite", (s) => s.delete(id));
}
