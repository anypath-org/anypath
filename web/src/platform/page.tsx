import { SyncPanel } from "./sync-panel";
import { consent, managed } from "./sync";
import type { Change } from "./market";
import { PikPak } from "./pikpak";
import { cloudID, cloudService } from "./services";
import { remote, type Contributions, type Store } from "./modules";
import type { Active } from "./transport";
import type { NodeReport } from "./devices";
import { Files, type State, type Row } from "../files";
import { Records, Empty } from "../overview";
import { Shortcuts } from "../shortcuts";
import type { Manifest } from "./sdk";

// Never pass callbacks or session objects to a package. These components consume
// verified descriptors and dispatch a fixed set of user-initiated host actions.
export function PluginPage({
  manifest,
  save,
  active,
  local,
  widgets,
  store,
  connect,
  state,
  rows,
  connection,
  fileBase,
  action,
  preview,
  account,
  node,
}: {
  save: Change;
  active?: Active;
  local: boolean;
  widgets: Contributions;
  store: Store;
  connect: () => void;
  manifest: Extract<Manifest, { view: "page" }>;
  state?: State;
  rows: Row[];
  connection: string;
  fileBase: string;
  action: (path: string) => void;
  preview: (path: string) => void;
  // Official account space: this client's account device, when it runs.
  account?: boolean;
  node?: NodeReport;
}) {
  const selected = store.plugins.find((p) => p.current.manifest === manifest);
  if (selected && managed(local, selected.current))
    return (
      <SyncPanel
        enabled={selected.data === consent}
        enable={() =>
          save({
            ...store,
            plugins: store.plugins.map((p) =>
              p === selected ? { ...p, data: consent } : p,
            ),
          })
        }
      />
    );
  if (manifest.id === cloudID) {
    const cloud = manifest.blocks.find(
      (b) => b.type === "files" && b.source === "cloud",
    );
    const tasks = widgets.find(
      (w) =>
        w.page === "plugin:org.anypath.business.tasks" &&
        w.block.type === "files" &&
        w.block.source === "tasks",
    )?.block;
    if (!cloudService(store) || cloud?.type !== "files")
      return <article>请在插件中心重新授权。</article>;
    return (
      <PikPak
        active={active}
        local={local}
        state={state}
        cloud={cloud}
        tasks={tasks?.type === "files" ? tasks : undefined}
        fileBase={fileBase}
        action={action}
        preview={preview}
        connect={connect}
        account={account}
        node={node}
      />
    );
  }
  if (local && remote(manifest))
    return (
      <article>
        <h2>{manifest.name}</h2>
        <p>连接工作空间后即可查看此页面。</p>
        <button className="primary" onClick={connect}>
          连接空间
        </button>
      </article>
    );
  return (
    <>
      {manifest.blocks.map((block, i) => {
        switch (block.type) {
          case "shortcuts":
            return <Shortcuts key={i} preset={block} />;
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
                  : account
                    ? "下载设备未连接。在装有 rclone 的电脑上启用 PikPak 插件，或在服务器开启下载服务。"
                    : "下载设备未连接，请在本地空间的「我的设备」中启动 Agent。"}
              </article>
            );
        }
      })}
    </>
  );
}
