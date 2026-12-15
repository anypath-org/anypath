import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  install,
  verify,
  latest,
  safeUpgrade,
  compare,
  incompatibility,
  type Verified,
  type Package,
} from "./sdk";
import { target } from "./target";
import { restore, type Store } from "./modules";
import basic from "./catalog.json";
import defaults from "./business.json";
const official = "https://plugins.anypath.org/registry-v1.json";
async function checked(packages: Package[]) {
  const results = await Promise.allSettled(packages.map(verify));
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}
const offline = checked([...basic, ...defaults]);
async function registry(url: string) {
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password)
    throw Error("请填写 HTTPS 注册表地址");
  const r = await fetch(target, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok || !r.body) throw Error("无法读取注册表");
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let total = 0,
    raw = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 1024 * 1024) {
      await reader.cancel();
      throw Error("注册表超过 1 MB");
    }
    raw += decoder.decode(value, { stream: true });
  }
  const index = JSON.parse(raw + decoder.decode());
  if (!Array.isArray(index) || index.length > 50)
    throw Error("注册表最多支持 50 个插件");
  const list = await checked(index);
  if (!list.length) throw Error("没有有效的签名包");
  return { list, skipped: index.length - list.length };
}

export function grouped(list: Verified[], store: Store) {
  const groups = new Map<string, Verified[]>();
  for (const item of list) {
    const id = item.manifest.id;
    const old = store.plugins.find((p) => p.current.manifest.id === id);
    if (old && old.current.fingerprint !== item.fingerprint) continue;
    const key = item.fingerprint + ":" + id;
    const versions = groups.get(key) ?? [];
    if (!versions.some((v) => v.manifest.version === item.manifest.version))
      versions.push(item);
    groups.set(key, versions);
  }
  return Array.from(groups.values(), (versions) => {
    versions.sort((a, b) => compare(b.manifest.version, a.manifest.version));
    const item = latest(versions, target)[0] ?? versions[0];
    return { item, versions };
  });
}

function planned(s: Store, list: Verified[], version = target.version) {
  const t = { ...target, version };

  return s.plugins.flatMap((old) => {
    const item = latest(list, t, old)[0];
    if (!item) return [];
    const safe =
      safeUpgrade(old, item) &&
      item.manifest.name === old.current.manifest.name;
    return [{ old, item, safe }];
  });
}
function upgrade(s: Store, plans: ReturnType<typeof planned>) {
  return {
    ...s,
    plugins: s.plugins.map((p) => {
      const plan = plans.find((r) => r.old === p && r.safe);
      return plan ? install(plan.item, p) : p;
    }),
  };
}
const staged = (slot: string) => "plugin-stage:" + slot;
export async function applyStaged(slot: string, s: Store) {
  const raw = localStorage.getItem(staged(slot));
  if (!raw) return s;
  try {
    const { version, items } = JSON.parse(raw);
    if (
      version !== target.version ||
      !Array.isArray(items) ||
      items.length > 60
    )
      return s;
    return upgrade(s, planned(s, await checked(items)));
  } catch {
    return s;
  }
}
export function useCatalog(
  store: Store,
  save: (next: Store) => boolean,
  ready: boolean,
  slot: string,
  // The official account space reads the official market until the user
  // picks another source; "" means they turned online checks off.
  officialByDefault = false,
) {
  const [items, set] = useState<Verified[]>([]);
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  const seq = useRef(0);
  const loaded = useRef<{ source: string; items: Verified[] } | undefined>(
    undefined,
  );
  const pending = useRef<Promise<void> | undefined>(undefined);
  const ref = useRef({ store, save });
  ref.current = { store, save };
  const source = store.registry ?? (officialByDefault ? official : "");
  function refresh(url = source, change = false) {
    pending.current = load(url, change);
    return pending.current;
  }
  async function load(url: string, change: boolean) {
    const run = ++seq.current;
    wait(true);
    const fallback = await offline;
    if (run !== seq.current) return;
    if (!items.length) set(fallback);
    try {
      const { list, skipped } = url
        ? await registry(url)
        : { list: [], skipped: 0 };
      if (run !== seq.current) return;
      const all = [...fallback, ...list];
      const { store: s, save: commit } = ref.current;
      const options = planned(s, all);
      const automatic =
        !change && s.auto
          ? options.filter(
              (r) => r.safe && r.old.pinned !== r.item.manifest.version,
            )
          : [];
      if (change && !commit({ ...s, registry: url })) return;
      if (automatic.length && !commit(upgrade(s, automatic))) return;
      loaded.current = { source: url, items: all };
      set(all);
      report(
        (url ? "检查完成" : "使用内置市场") +
          (skipped ? " · 已跳过 " + skipped + " 个无效包" : "") +
          (automatic.length
            ? " · 自动更新 " + automatic.length + " 个插件"
            : ""),
      );
    } catch (e) {
      if (run === seq.current) {
        if (!items.length && ref.current.store.auto) {
          const s = ref.current.store;
          const safe = planned(s, fallback).filter(
            (r) => r.safe && r.old.pinned !== r.item.manifest.version,
          );
          if (safe.length) ref.current.save(upgrade(s, safe));
        }
        report(
          (e instanceof Error ? e.message : "市场不可用") + "，已保留现有目录",
        );
      }
    } finally {
      if (run === seq.current) wait(false);
    }
  }
  useEffect(() => {
    if (!ready) return;
    if (loaded.current?.source !== source) void refresh();
    const timer = source
      ? window.setInterval(() => void refresh(), 6 * 3600000)
      : undefined;
    return () => {
      ++seq.current;
      clearInterval(timer);
    };
  }, [ready, source]);
  const plans = planned(store, items);
  const safe = plans.filter((r) => r.safe);
  function batch() {
    if (save(upgrade(store, safe))) report("已更新 " + safe.length + " 个插件");
  }
  useLayoutEffect(() => {
    if (!ready) return;
    const host = window as Window & {
      __pluginReview?: (
        version: string,
      ) => Promise<{ lines: string[]; stage: () => void }>;
    };
    host.__pluginReview = async (version) => {
      const lines: string[] = [];
      const jobs = new Map<string, Package[]>();
      // Wait for an in-flight catalog check before deciding which plugins must pause.
      await pending.current;
      const available = loaded.current;
      const local = await offline;
      const keys = Object.keys(localStorage).filter((k) =>
        /^anypath\.v1\.(local$|remote$|space\.)/.test(k),
      );
      for (const key of keys) {
        try {
          const s = await restore(localStorage.getItem(key));
          const list =
            available && (s.registry ?? "") === available.source
              ? available.items
              : local;
          const options = planned(s, list, version);
          const queue: Package[] = [];
          for (const p of s.plugins) {
            const m = p.current.manifest;
            if (
              !p.enabled ||
              (p.blocked &&
                incompatibility(m, { ...target, version }) === p.blocked)
            )
              continue;
            const reason = incompatibility(m, { ...target, version });
            if (!reason) continue;
            // Web packages are too large to stage in localStorage; they
            // upgrade from the market after the client update.
            const plan = options.find(
              (v) => v.old === p && v.safe && v.item.manifest.view !== "web",
            );
            if (plan) queue.push(plan.item.source);
            lines.push(
              m.name +
                (plan
                  ? " · 将同步升级至 " + plan.item.manifest.version
                  : " · 将暂停，" + reason),
            );
          }
          if (s.quarantine.length)
            lines.push("有 " + s.quarantine.length + " 个隔离插件");
          jobs.set(key, queue);
        } catch {
          lines.push("一个空间的插件无法检查");
        }
      }
      return {
        lines,
        stage: () => {
          for (const [key, queue] of jobs) {
            if (queue.length)
              localStorage.setItem(
                staged(key),
                JSON.stringify({ version, items: queue }),
              );
            else localStorage.removeItem(staged(key));
          }
        },
      };
    };
    return () => {
      delete host.__pluginReview;
    };
  }, [items, source, ready, slot]);
  return {
    items,
    refresh,
    source,
    busy,
    message,
    plans,
    safe,
    batch,
    official,
  };
}
export type Catalog = ReturnType<typeof useCatalog>;
