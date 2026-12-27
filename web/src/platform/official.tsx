import { t } from "../i18n";
import type { Catalog } from "./catalog";
import { Home, Empty } from "../overview";
import { Market, type Change } from "./market";
import type { Builtin, Entry, Page, Store } from "./modules";
import type { ReactNode } from "react";

type Context = {
  catalog: Catalog;
  store: Store;
  pages: Entry[];
  save: Change;
  // Account devices, shown on the home page.
  devices?: ReactNode;
  go: (p: Page) => void;
};
const views: Record<Exclude<Builtin, "设置">, (props: Context) => ReactNode> = {
  首页: ({ go, pages, devices }) => (
    <Home go={go} pages={pages} devices={devices} />
  ),
  插件中心: ({ store, save, catalog }) => (
    <Market catalog={catalog} store={store} save={save} />
  ),
};
export function Official({ page, ...context }: Context & { page: Page }) {
  if (!Object.hasOwn(views, page)) return <Empty text={t("模块未启用")} />;
  const View = views[page as keyof typeof views];
  return <View {...context} />;
}
