import { target } from "./target";
import {
  CodeXml,
  House,
  Cloud,
  FolderOpen,
  ArrowDownToLine,
  ChartNoAxesCombined,
  RefreshCw,
  Settings,
  Blocks,
  Keyboard,
  BookOpen,
  AppWindow,
  HardDrive,
} from "lucide-react";
import {
  verify,
  Retired,
  compare,
  incompatibility,
  install,
  permit,
  shortcutID,
  type Installed,
  type Manifest,
  businessPublisher,
} from "./sdk";
import defaults from "./business.json";
import { fill } from "./web/packages";
export const modules = {
  首页: House,
  插件中心: Blocks,
  设置: Settings,
} as const;
export type Builtin = keyof typeof modules;
export type Page = Builtin | `plugin:${string}`;
export type Entry = {
  id: Page;
  name: string;
  icon: typeof House;
  plugin?: Installed;
};
const icons = {
  script: CodeXml,
  cloud: Cloud,
  folder: FolderOpen,
  tasks: ArrowDownToLine,
  chart: ChartNoAxesCombined,
  sync: RefreshCw,
  keys: Keyboard,
  book: BookOpen,
};
export const iconFor = (m: Manifest) =>
  m.view === "web" || m.view === "native"
    ? m.icon
      ? icons[m.icon]
      : m.view === "web"
        ? AppWindow
        : HardDrive
    : icons[m.view === "page" ? m.icon : m.view];
export const builtin = Object.keys(modules) as Builtin[];
export type Store = {
  schema: 2;
  quarantine?: unknown[];
  registry?: string;
  auto?: boolean;
  sidebarOrder: string[];
  plugins: Installed[];
};
export const empty = (): Store => ({
  schema: 2,
  sidebarOrder: [],
  plugins: [],
});
export const maxPlugins = 50 + defaults.length;
export function authorized(p: Installed) {
  return (
    !p.blocked &&
    p.enabled &&
    p.current.manifest.permissions.every((k) => permit(p, k))
  );
}
// Key remapping only exists on Windows; everything else runs anywhere.
export function usable(m: Manifest, windows: boolean) {
  return m.id !== shortcutID || windows;
}
// The device page lists the devices of an account; other spaces have none.
export function entries(s: Store, windows: boolean): Entry[] {
  const core = builtin.map((id) => ({ id, name: id, icon: modules[id] }));
  const list: Entry[] = core.filter((p) => p.id !== "设置");
  for (const p of s.plugins) {
    const m = p.current.manifest;
    if (p.blocked || !p.enabled || !usable(m, windows)) continue;
    list.push({
      id: `plugin:${m.id}`,
      name: m.name,
      icon: iconFor(m),
      plugin: p,
    });
  }
  return [...list, { id: "设置", name: "设置", icon: modules.设置 }];
}
export async function restore(raw: string | null) {
  // A space without settings starts empty. The bundled packages are only
  // installed when migrating the pre-1.0.2 module switches.
  const s = raw === null ? { schema: 2, plugins: [] } : JSON.parse(raw);
  const legacy = s?.schema === undefined && Array.isArray(s?.off);
  await fill(s?.plugins);
  await fill(s?.quarantine);
  if (
    (!legacy && s?.schema !== 2) ||
    !Array.isArray(s.plugins) ||
    s.plugins.length > (legacy ? 50 : maxPlugins)
  )
    throw Error("插件配置损坏");

  const plugins: Installed[] = [];
  const quarantine: unknown[] = [];
  const candidates: Installed[] = [
    ...s.plugins,
    ...(Array.isArray(s.quarantine) ? s.quarantine : []),
  ];
  if (legacy) {
    for (const source of defaults) {
      try {
        const item = await verify(source);
        if (
          item.fingerprint !== businessPublisher ||
          !item.manifest.id.startsWith("org.anypath.business.")
        )
          throw Error("默认包来源无效");
        plugins.push({
          ...install(item),
          enabled: !s.off.includes(item.manifest.name),
          blocked: incompatibility(item.manifest, target),
        });
      } catch {
        quarantine.push({ current: { source }, enabled: false, grants: [] });
      }
    }
  }
  for (const p of candidates) {
    try {
      const current = await verify(p.current.source);
      if (
        plugins.length >= maxPlugins ||
        plugins.some((i) => i.current.manifest.id === current.manifest.id)
      )
        throw Error("重复插件");
      let previous;
      if (p.previous) {
        const v = await verify(p.previous.source).catch(() => undefined);
        if (
          v &&
          v.fingerprint === current.fingerprint &&
          v.manifest.id === current.manifest.id &&
          compare(v.manifest.version, current.manifest.version) < 0
        )
          previous = v;
      }
      plugins.push({
        current,
        previous,
        blocked: incompatibility(current.manifest, target),
        previousData:
          previous && typeof p.previousData === "string"
            ? p.previousData
            : undefined,
        pinned: typeof p.pinned === "string" ? p.pinned : undefined,
        data: typeof p.data === "string" ? p.data : "",
        enabled: p.enabled === true,
        network:
          p.network === "proxy" || p.network === "direct"
            ? p.network
            : undefined,
        grants: current.manifest.permissions.filter(
          (k) => Array.isArray(p.grants) && p.grants.includes(k),
        ),
        services:
          current.manifest.view === "web" || current.manifest.view === "native"
            ? (current.manifest.services ?? []).filter(
                (n) => Array.isArray(p.services) && p.services.includes(n),
              )
            : undefined,
      });
    } catch (e) {
      if (!(e instanceof Retired)) quarantine.push(p);
    }
  }
  const known = new Set(plugins.map((p) => "plugin:" + p.current.manifest.id));
  const sidebarOrder = Array.isArray(s.sidebarOrder)
    ? Array.from(
        new Set<string>(
          s.sidebarOrder.filter(
            (id: unknown) => typeof id === "string" && known.has(id),
          ),
        ),
      )
    : [];
  return {
    schema: 2 as const,
    plugins,
    sidebarOrder,
    quarantine,
    auto: s.auto === true,
    registry: typeof s.registry === "string" ? s.registry : undefined,
  };
}
