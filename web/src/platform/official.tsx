// Only compiled, reviewed modules receive service callbacks. Market packages
// render through runtime.tsx with scalar summaries instead.
import { Files, type State, type Row } from "../files";
import { Overview, Records, Empty, Connections } from "../overview";
import { AgentPanel, LocalHome } from "./local";
import { Market, type Change } from "./market";
import type { Builtin, Entry, Page, Store } from "./modules";
import type { ReactNode } from "react";

type Context = {
  local: boolean;
  fileBase: string;
  incoming: string;
  clear: () => void;
  state?: State;
  rows: Row[];
  store: Store;
  pages: Entry[];
  save: Change;
  visible: (p: Page) => boolean;
  go: (p: Page) => void;
  preview: (value: string) => void;
  action: (path: string) => void;
  connection: string;
};
function files(tab: "PikPak" | "本地文件" | "下载任务") {
  return ({ state, connection, preview, action, fileBase }: Context) =>
    state ? (
      <Files
        key={tab}
        fileBase={fileBase}
        tab={tab}
        state={state}
        preview={preview}
        action={action}
      />
    ) : (
      <article>
        {connection === "连接中"
          ? "正在读取设备状态…"
          : "下载设备未连接，请在本地空间的「我的设备」中启动 Agent。"}
      </article>
    );
}
const views: Record<Exclude<Builtin, "设置">, (props: Context) => ReactNode> = {
  首页: ({ local, go, pages, state, rows, visible, incoming, clear }) =>
    local ? (
      <LocalHome incoming={incoming} clear={clear} pages={pages} go={go} />
    ) : (
      <Overview visible={visible} state={state} rows={rows} go={go} />
    ),
  数据看板: ({ rows }) => (
    <>
      <p>AI 导入 · 最近 100 条记录</p>
      {rows.length ? <Records rows={rows} /> : <Empty text="还没有导入数据" />}
    </>
  ),
  PikPak: files("PikPak"),
  本地文件: files("本地文件"),
  下载任务: files("下载任务"),
  文件同步: () => <Connections sync />,
  我的设备: ({ local, state }) =>
    local ? <AgentPanel /> : <Connections sync={false} state={state} />,
  插件中心: ({ local, store, save }) => (
    <Market store={store} save={save} local={local} />
  ),
};
export function Official({ page, ...context }: Context & { page: Page }) {
  if (!context.visible(page) || !Object.hasOwn(views, page))
    return <Empty text="模块未启用" />;
  const View = views[page as keyof typeof views];
  return <View {...context} />;
}
