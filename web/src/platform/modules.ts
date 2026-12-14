import { target } from "./target";
import {
  CodeXml,
  House,
  Cloud,
  FolderOpen,
  ArrowDownToLine,
  ChartNoAxesCombined,
  Monitor,
  RefreshCw,
  Settings,
  Blocks,
  NotebookPen,
  Hash,
  Calculator,
  Activity,
  Database,
  Keyboard,
  BookOpen,
} from "lucide-react";
import {
  verify,
  compare,
  incompatibility,
  install,
  permit,
  shortcutID,
  type Installed,
  type Manifest,
  type Block,
  businessPublisher,
} from "./sdk";
import defaults from "./business.json";
export const modules = {
  首页: House,
  我的设备: Monitor,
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
  note: NotebookPen,
  counter: Hash,
  calculator: Calculator,
  device: Activity,
  records: Database,
  cloud: Cloud,
  folder: FolderOpen,
  tasks: ArrowDownToLine,
  chart: ChartNoAxesCombined,
  sync: RefreshCw,
  keys: Keyboard,
  book: BookOpen,
};
export const iconFor = (m: Manifest) =>
  icons[m.view === "page" ? m.icon : m.view];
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
export function remote(m: Manifest) {
  return m.view === "page"
    ? m.blocks.some((b) => b.type === "files" || b.type === "records")
    : ["device", "records"].includes(m.view);
}
export function usable(
  m: Manifest,
  local: boolean,
  windows: boolean,
  desktop: boolean,
) {
  return m.id === shortcutID
    ? windows
    : !local || !remote(m) || (desktop && m.view === "page");
}
export function entries(
  s: Store,
  local: boolean,
  desktop: boolean,
  windows: boolean,
): Entry[] {
  const core = builtin.map((id) => ({ id, name: id, icon: modules[id] }));
  const list: Entry[] = core.filter((p) => p.id !== "设置");
  for (const p of s.plugins) {
    const m = p.current.manifest;
    if (p.blocked || !p.enabled || !usable(m, local, windows, desktop))
      continue;
    list.push({
      id: `plugin:${m.id}`,
      name: m.name,
      icon: iconFor(m),
      plugin: p,
    });
  }
  return [...list, { id: "设置", name: "设置", icon: modules.设置 }];
}
// Only authorized pages contribute home widgets, data subscriptions and action targets.
export function contributions(pages: Entry[]) {
  return pages.flatMap(({ id, plugin, icon, name }) => {
    const m = plugin?.current.manifest;
    if (!plugin || !authorized(plugin) || m?.view !== "page") return [];
    return m.blocks.flatMap((block: Block, i) =>
      block.type === "files" || block.type === "records"
        ? [{ block, page: id, Icon: icon, name, key: id + "-" + i }]
        : [],
    );
  });
}
export type Contributions = ReturnType<typeof contributions>;
export async function restore(raw: string | null) {
  // A space without settings starts empty. The bundled packages are only
  // installed when migrating the pre-1.0.2 module switches.
  const s = raw === null ? { schema: 2, plugins: [] } : JSON.parse(raw);
  const legacy = s?.schema === undefined && Array.isArray(s?.off);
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
        grants: current.manifest.permissions.filter(
          (k) => Array.isArray(p.grants) && p.grants.includes(k),
        ),
      });
    } catch {
      quarantine.push(p);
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
