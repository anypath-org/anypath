import type { Catalog } from "./catalog";
import { Overview, Empty } from "../overview";
import { LocalHome } from "./local";
import { Market, type Change } from "./market";
import type { Builtin, Entry, Page, Store } from "./modules";
import type { ReactNode } from "react";

type Context = {
  catalog: Catalog;
  local: boolean;
  incoming: string;
  clear: () => void;
  store: Store;
  pages: Entry[];
  save: Change;
  // Account devices, shown in official account mode.
  devices?: ReactNode;
  go: (p: Page) => void;
};
const views: Record<Exclude<Builtin, "设置">, (props: Context) => ReactNode> = {
  首页: ({ local, go, pages, incoming, clear }) =>
    local ? (
      <LocalHome incoming={incoming} clear={clear} pages={pages} go={go} />
    ) : (
      <Overview go={go} />
    ),
  我的设备: ({ devices }) => devices || <Empty text="模块未启用" />,
  插件中心: ({ store, save, catalog }) => (
    <Market catalog={catalog} store={store} save={save} />
  ),
};
export function Official({ page, ...context }: Context & { page: Page }) {
  if (!Object.hasOwn(views, page)) return <Empty text="模块未启用" />;
  const View = views[page as keyof typeof views];
  return <View {...context} />;
}
