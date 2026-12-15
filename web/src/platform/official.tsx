import type { Catalog } from "./catalog";
import type { Active } from "./transport";
import { cloudService } from "./services";
import type { State, Row } from "../files";
import { Overview, Empty, Connections } from "../overview";
import { Disconnect, AgentPanel, LocalHome } from "./local";
import { Market, type Change } from "./market";
import type { Builtin, Entry, Page, Store, Contributions } from "./modules";
import type { ReactNode } from "react";

type Context = {
  catalog: Catalog;
  active?: Active;
  leave: () => void;
  local: boolean;
  widgets: Contributions;
  incoming: string;
  clear: () => void;
  state?: State;
  rows: Row[];
  store: Store;
  pages: Entry[];
  save: Change;
  // Account devices, shown in official account mode.
  devices?: ReactNode;
  go: (p: Page) => void;
};
const views: Record<Exclude<Builtin, "设置">, (props: Context) => ReactNode> = {
  首页: ({ local, go, pages, state, rows, widgets, incoming, clear }) =>
    local ? (
      <LocalHome incoming={incoming} clear={clear} pages={pages} go={go} />
    ) : (
      <Overview widgets={widgets} state={state} rows={rows} go={go} />
    ),
  我的设备: ({ local, state, store, active, leave, devices }) =>
    local ? (
      <AgentPanel enabled={cloudService(store)} />
    ) : (
      // Account devices include the download device; the single paired
      // device card belongs to self-hosted spaces.
      devices || (
        <>
          <Connections state={state} />
          {active?.pair && <Disconnect active={active} leave={leave} />}
        </>
      )
    ),
  插件中心: ({ local, store, save, catalog }) => (
    <Market catalog={catalog} store={store} save={save} local={local} />
  ),
};
export function Official({ page, ...context }: Context & { page: Page }) {
  if (!Object.hasOwn(views, page)) return <Empty text="模块未启用" />;
  const View = views[page as keyof typeof views];
  return <View {...context} />;
}
