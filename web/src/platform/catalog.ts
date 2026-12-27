import { t, said } from "../i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  install,
  verify,
  listed,
  latest,
  safeUpgrade,
  compare,
  incompatibility,
  type Verified,
  type Offer,
  type Package,
} from "./sdk";
import { download, downloadPackage } from "./registry";
import { target } from "./target";
import { restore, type Store } from "./modules";
import basic from "./catalog.json";
import defaults from "./business.json";
const official = "https://plugins.anypath.org/registry-v1.json";
const kept = <T>(results: PromiseSettledResult<T>[]) =>
  results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
const checked = async (packages: Package[]) =>
  kept(await Promise.allSettled(packages.map(verify)));
const offline = checked([...basic, ...defaults]);
async function registry(url: string) {
  const index = (await download(url)) as object[];
  const list = kept(
    await Promise.allSettled(
      index.map(async (entry): Promise<Offer> =>
        entry && "manifest" in entry
          ? listed(entry, url)
          : verify(entry as Package),
      ),
    ),
  );
  if (!list.length) throw Error(t("没有有效的插件"));
  return { list, skipped: index.length - list.length };
}

// Packages fetched since the start, so that none is downloaded twice.
const fetched = new Map<string, Promise<Verified>>();
// The verified package of a market entry. The market is not signed, so the
// package has to be the plugin, version and publisher that it listed.
export function obtain(offer: Offer): Promise<Verified> {
  const { manifest: m, fingerprint, source, remote } = offer;
  if (source) return Promise.resolve({ manifest: m, fingerprint, source });
  if (!remote) return Promise.reject(Error(t("无效插件包")));
  const old = fetched.get(remote.sha256);
  const got =
    old ?? downloadPackage(remote).then((raw) => verify(raw as Package));
  if (!old) {
    fetched.set(remote.sha256, got);
    got.catch(() => fetched.delete(remote.sha256));
  }
  return got.then((item) => {
    if (
      item.fingerprint !== fingerprint ||
      item.manifest.id !== m.id ||
      item.manifest.version !== m.version
    )
      throw Error(t("插件包与市场目录不符，已拒绝安装"));
    return item;
  });
}

export function grouped(list: Offer[], store: Store) {
  const groups = new Map<string, Offer[]>();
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

function planned<T extends Offer>(
  s: Store,
  list: T[],
  version = target.version,
) {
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
function upgrade(s: Store, plans: ReturnType<typeof planned<Verified>>) {
  return {
    ...s,
    plugins: s.plugins.map((p) => {
      const plan = plans.find((r) => r.old === p && r.safe);
      return plan ? install(plan.item, p) : p;
    }),
  };
}
// Downloads what `plans` install; the packages themselves decide again which
// of them ask for nothing new.
async function gather(plans: { item: Offer }[]) {
  const results = await Promise.allSettled(plans.map((p) => obtain(p.item)));
  const items = kept(results);
  return { items, missed: results.length - items.length };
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
) {
  const [items, set] = useState<Offer[]>([]);
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  const seq = useRef(0);
  const loaded = useRef<{ source: string; items: Offer[] } | undefined>(
    undefined,
  );
  const pending = useRef<Promise<void> | undefined>(undefined);
  // When the market was last asked, so opening the plugin center again
  // right away does not ask twice.
  const asked = useRef(0);
  const ref = useRef({ store, save });
  ref.current = { store, save };
  // Every space reads the official market until the user picks another
  // source; "" means they turned online checks off (docs/decisions/0012).
  const source = store.registry ?? official;
  function refresh(url = source, change = false) {
    if (url) asked.current = Date.now();
    pending.current = load(url, change);
    return pending.current;
  }
  // The plugin center was opened: check, unless that was just done or
  // online checks are off.
  function visit() {
    if (ready && source && !busy && Date.now() - asked.current >= 60_000)
      void refresh();
  }
  async function load(url: string, change: boolean) {
    const run = ++seq.current;
    wait(true);
    if (url) report(t("正在读取插件目录…"));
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
      const automatic = !change && s.auto ? options.filter((r) => r.safe) : [];
      if (change && !commit({ ...s, registry: url })) return report("");
      loaded.current = { source: url, items: all };
      set(all);
      let updated = 0,
        missed = 0;
      if (automatic.length) {
        report(t("正在下载 {0} 个插件更新…", automatic.length));
        const got = await gather(automatic);
        if (run !== seq.current) return;
        const now = ref.current;
        const plans = planned(now.store, got.items).filter((r) => r.safe);
        if (plans.length && !now.save(upgrade(now.store, plans)))
          return report("");
        updated = plans.length;
        missed = got.missed;
      }
      const left = options.length - updated;
      report(
        (url
          ? t("检查完成 · {0}", left ? t("{0} 个可更新", left) : t("已是最新"))
          : t("使用内置市场")) +
          (skipped ? t(" · 已跳过 {0} 个无效包", skipped) : "") +
          (updated ? t(" · 自动更新 {0} 个插件", updated) : "") +
          (missed ? t(" · {0} 个没有下载成功", missed) : ""),
      );
    } catch (e) {
      if (run === seq.current) {
        if (!items.length && ref.current.store.auto) {
          const s = ref.current.store;
          const safe = planned(s, fallback).filter((r) => r.safe);
          if (safe.length) ref.current.save(upgrade(s, safe));
        }
        report(
          t(
            "{0}，已保留现有目录",
            e instanceof Error ? said(e.message) : t("市场不可用"),
          ),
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
  const [updating, setUpdating] = useState(false);
  async function batch() {
    if (updating) return;
    setUpdating(true);
    report(t("正在下载 {0} 个插件更新…", safe.length));
    try {
      const { items: got, missed } = await gather(safe);
      const now = ref.current;
      const ready = planned(now.store, got).filter((r) => r.safe);
      if (ready.length && !now.save(upgrade(now.store, ready)))
        return report("");
      report(
        t(
          "已更新 {0} 个插件{1}",
          ready.length,
          missed ? t("，{0} 个没有下载成功，请再试", missed) : "",
        ),
      );
    } finally {
      setUpdating(false);
    }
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
            available && (s.registry ?? official) === available.source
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
            const reason = said(incompatibility(m, { ...target, version }));
            if (!reason) continue;
            // Web packages are too large to stage in localStorage; they
            // upgrade from the market after the client update.
            const plan = options.find(
              (v) => v.old === p && v.safe && v.item.manifest.view !== "web",
            );
            const next =
              plan && (await obtain(plan.item).catch(() => undefined));
            if (next) queue.push(next.source);
            lines.push(
              m.name +
                (next
                  ? t(" · 将同步升级至 {0}", next.manifest.version)
                  : t(" · 将暂停，{0}", reason)),
            );
          }
          if (s.quarantine.length)
            lines.push(t("有 {0} 个隔离插件", s.quarantine.length));
          jobs.set(key, queue);
        } catch {
          lines.push(t("一个空间的插件无法检查"));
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
    visit,
    source,
    busy,
    message,
    plans,
    safe,
    batch,
    updating,
    official,
  };
}
export type Catalog = ReturnType<typeof useCatalog>;
