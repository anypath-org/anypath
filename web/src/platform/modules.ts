import {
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
} from "lucide-react";
import { verify, type Installed, type Manifest } from "./sdk";
export const modules = {
  首页: { icon: House, core: true },
  PikPak: {
    icon: Cloud,
    remote: true,
    device: true,
    about: "浏览网盘，手动发起下载",
  },
  本地文件: {
    icon: FolderOpen,
    remote: true,
    device: true,
    about: "浏览下载设备上的文件",
  },
  下载任务: {
    icon: ArrowDownToLine,
    remote: true,
    device: true,
    about: "查看下载进度和历史",
  },
  数据看板: {
    icon: ChartNoAxesCombined,
    remote: true,
    about: "浏览 AI 导入的最近记录",
  },
  文件同步: { icon: RefreshCw, about: "查看 Syncthing 同步配置指南" },
  我的设备: { icon: Monitor, core: true, device: true },
  插件中心: { icon: Blocks, core: true },
  设置: { icon: Settings, core: true },
} as const;
export type Builtin = keyof typeof modules;
export type Page = Builtin | `plugin:${string}`;
export type Entry = { id: Page; name: string; icon: typeof House };
export const icons = {
  note: NotebookPen,
  counter: Hash,
  calculator: Calculator,
  device: Activity,
  records: Database,
};
export const builtin = Object.keys(modules) as Builtin[];
export type Store = { off: string[]; plugins: Installed[] };
export const empty = (): Store => ({ off: [], plugins: [] });
export function available(p: Builtin, local: boolean) {
  return !local || !("remote" in modules[p]);
}
export function entries(s: Store, local: boolean, showRemote = false): Entry[] {
  const list: Entry[] = builtin
    .filter(
      (id) =>
        (showRemote || available(id, local)) &&
        ("core" in modules[id] || !s.off.includes(id)),
    )
    .map((id) => ({ id, name: id, icon: modules[id].icon }));
  for (const p of s.plugins) {
    const m = p.current.manifest;
    if (p.enabled && usable(m, local))
      list.push({ id: `plugin:${m.id}`, name: m.name, icon: icons[m.view] });
  }
  return list;
}
export function usable(m: Manifest, local: boolean) {
  return !local || !["device", "records"].includes(m.view);
}
export async function restore(raw: string | null) {
  if (!raw) return empty();
  const s = JSON.parse(raw) as Store;
  if (
    !Array.isArray(s.off) ||
    !Array.isArray(s.plugins) ||
    s.plugins.length > 50
  )
    throw Error("插件配置损坏");
  const plugins = await Promise.all(
    s.plugins.map(async (p) => {
      const current = await verify(p.current.source),
        previous = p.previous ? await verify(p.previous.source) : undefined;
      if (
        previous &&
        (previous.fingerprint !== current.fingerprint ||
          previous.manifest.id !== current.manifest.id)
      )
        throw Error("回滚包无效");
      return {
        current,
        previous,
        data: typeof p.data === "string" ? p.data : "",
        enabled: p.enabled === true,
        grants: current.manifest.permissions.filter((k) =>
          p.grants.includes(k),
        ),
      };
    }),
  );
  return { off: s.off, plugins };
}
