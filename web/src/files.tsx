import type { FileBlock } from "./platform/sdk";
import { File, Search, RefreshCw, ArrowDownToLine } from "lucide-react";
import { useState } from "react";
type Item = { Path: string; Size: number };
export type State = {
  cloud: Record<string, Item>;
  local: Item[];
  tasks: Record<string, Item & { Status: string; Done: number }>;
  warning: string;
  auto: string;
  deviceName?: string;
  cloudEnabled?: boolean;
  folder?: string;
};
export type Row = {
  id: number;
  dataset: string;
  created: string;
  data: Record<string, unknown>;
};
const size = (n: number) =>
  n < 0
    ? "未知大小"
    : n < 1024
      ? n + " B"
      : n < 1048576
        ? (n / 1024).toFixed(1) + " KB"
        : (n / 1048576).toFixed(1) + " MB";
export const url = (p: string, base: string) =>
  base + "?path=" + encodeURIComponent(p);
export function Files({
  fileBase,
  state,
  block,
  preview,
  action,
}: {
  fileBase: string;
  state: State;
  block: FileBlock;
  preview: (p: string) => void;
  action: (path: string) => void;
}) {
  const [query, search] = useState("");
  const local = new Set(state?.local.map((f) => f.Path));
  const files = (
    block.source === "cloud"
      ? Object.values(state?.cloud ?? {})
      : block.source === "local"
        ? (state?.local ?? [])
        : Object.values(state?.tasks ?? {})
  ).filter((f) => f.Path.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      {block.source === "cloud" && (
        <p>
          {state.warning ||
            (state.auto
              ? "每 5 分钟自动下载 /" + state.auto + " 下的新文件"
              : "手动选择文件下载到 Windows")}
        </p>
      )}
      <header>
        <label>
          <Search />
          <input
            placeholder="搜索文件"
            aria-label="搜索文件"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {block.actions.includes("refresh") && (
          <button onClick={() => action("refresh")}>
            <RefreshCw />
            刷新
          </button>
        )}
      </header>
      <article className="file-list">
        {files.map((f) => {
          const target =
            block.source === "cloud" && state.folder
              ? state.folder + "/" + f.Path
              : f.Path;
          const task =
              block.source === "tasks" || block.actions.includes("download")
                ? state.tasks[target]
                : undefined,
            saved = local.has(target),
            busy = task && ["等待中", "下载中"].includes(task.Status);
          const source =
            block.source === "tasks" && state.folder
              ? target.startsWith(state.folder + "/")
                ? target.slice(state.folder.length + 1)
                : ""
              : f.Path;
          return (
            <div className="row" key={f.Path}>
              <File className="file-icon" />
              <div>
                <b>{f.Path}</b>
                <small>
                  {size(f.Size)}{" "}
                  {block.source === "tasks" &&
                    task &&
                    " · " + task.Status + (busy ? " " + size(task.Done) : "")}
                </small>
                {block.source === "tasks" && busy && (
                  <progress max={f.Size || 1} value={task.Done} />
                )}
              </div>
              {saved &&
              (block.actions.includes("preview") ||
                block.actions.includes("save")) ? (
                <div className="actions">
                  {block.actions.includes("preview") &&
                    /\.(mp4|webm|mp3|png|jpe?g|gif|webp)$/i.test(f.Path) && (
                      <button
                        disabled={!fileBase}
                        onClick={() => preview(target)}
                      >
                        预览
                      </button>
                    )}
                  {block.actions.includes("save") && (
                    <a
                      aria-label="保存到此设备"
                      download
                      href={
                        fileBase ? url(target, fileBase) + "&save=1" : undefined
                      }
                    >
                      <ArrowDownToLine />
                    </a>
                  )}
                </div>
              ) : (
                !saved &&
                state.cloudEnabled !== false &&
                (block.source !== "tasks" ||
                  Object.hasOwn(state.cloud, source)) &&
                block.actions.includes("download") && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      action("download?path=" + encodeURIComponent(source))
                    }
                  >
                    {busy
                      ? task.Status
                      : task?.Status === "失败"
                        ? "重试"
                        : "下载到电脑"}
                  </button>
                )
              )}
            </div>
          );
        })}
        {!files.length && <p>{query ? "没有匹配结果" : block.empty}</p>}
      </article>
    </>
  );
}
