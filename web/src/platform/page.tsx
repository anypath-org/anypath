import { Files, type State, type Row } from "../files";
import { Records, Empty } from "../overview";
import { Shortcuts } from "../shortcuts";
import { authorized, type Store } from "./modules";
import { shortcutID, type Manifest } from "./sdk";

// Never pass callbacks or session objects to a package. These components consume
// verified descriptors and dispatch a fixed set of user-initiated host actions.
export function PluginPage({
  manifest,
  state,
  rows,
  connection,
  fileBase,
  action,
  preview,
}: {
  manifest: Extract<Manifest, { view: "page" }>;
  state?: State;
  rows: Row[];
  connection: string;
  fileBase: string;
  action: (path: string) => void;
  preview: (path: string) => void;
}) {
  return (
    <>
      {manifest.blocks.map((block, i) => {
        switch (block.type) {
          case "text":
            return (
              <article key={i}>
                <h2>{block.title}</h2>
                <p>{block.body}</p>
              </article>
            );
          case "records":
            return (
              <div key={i}>
                <p>AI 导入 · 最近 {block.limit} 条记录</p>
                {rows.length ? (
                  <Records rows={rows.slice(0, block.limit)} />
                ) : (
                  <Empty text={block.empty} />
                )}
              </div>
            );
          case "files":
            return state ? (
              <Files
                key={i}
                fileBase={fileBase}
                block={block}
                state={state}
                preview={preview}
                action={action}
              />
            ) : (
              <article key={i}>
                {connection === "连接中"
                  ? "正在读取设备状态…"
                  : "下载设备未连接，请在本地空间的「我的设备」中启动 Agent。"}
              </article>
            );
        }
      })}
    </>
  );
}
export function PluginSettings({ store }: { store: Store }) {
  const p = store.plugins.find((p) => p.current.manifest.id === shortcutID);
  if (!p || !authorized(p)) return null;
  const m = p.current.manifest;
  const block = m.view === "page" && m.blocks[0];
  return block && block.type === "shortcuts" ? (
    <Shortcuts preset={block} name={m.name} />
  ) : null;
}
