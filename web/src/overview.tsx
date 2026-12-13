import type { Contributions } from "./platform/modules";
import {
  ArrowUpRight,
  ArrowRight,
  Monitor,
  Database,
  Inbox,
  File,
} from "lucide-react";
import type { State, Row } from "./files";
import type { Page } from "./navigation";

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Inbox />
      {text}
    </div>
  );
}
export function Records({ rows }: { rows: Row[] }) {
  return (
    <div className="grid">
      {rows.map((r) => (
        <article key={r.id}>
          <header>
            <b>
              <Database />
              {r.dataset}
            </b>
            <small>{new Date(r.created).toLocaleString()}</small>
          </header>
          {Object.entries(r.data).map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <div>{typeof v === "object" ? JSON.stringify(v) : String(v)}</div>
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
export function Overview({
  state,
  rows,
  go,
  widgets,
}: {
  state?: State;
  rows: Row[];
  go: (p: Page) => void;
  widgets: Contributions;
}) {
  const tasks = Object.values(state?.tasks ?? {}),
    running = tasks.filter((t) => ["下载中", "等待中"].includes(t.Status));
  const metrics = widgets.filter((w) => w.block.metric);
  const summaries = widgets.filter((w) => w.block.recent);
  const cloud = widgets.find(
    (w) => w.block.type === "files" && w.block.source === "cloud",
  );
  return (
    <>
      {metrics.length > 0 && (
        <div className="metrics">
          {metrics.map(({ key, block, Icon, page }) => {
            const value =
              block.type === "records"
                ? Math.min(rows.length, block.limit)
                : !state
                  ? null
                  : block.source === "cloud"
                    ? Object.keys(state.cloud).length
                    : block.source === "local"
                      ? state.local.length
                      : running.length;
            return (
              <button key={key} onClick={() => go(page)}>
                <small>
                  <Icon />
                  {block.metric}
                </small>
                <b>{value ?? "—"}</b>
                <ArrowUpRight />
              </button>
            );
          })}
        </div>
      )}
      {!metrics.length && !summaries.length && (
        <article>
          <h2>自定义空间</h2>
          <p>在插件中心选择要使用的功能。</p>
          <button className="primary" onClick={() => go("插件中心")}>
            管理插件
            <ArrowRight />
          </button>
        </article>
      )}
      <div className="summary">
        {summaries.map(({ block, page, key, name }) => {
          if (block.type === "records")
            return (
              <article key={key}>
                <header>
                  <h2>最新导入</h2>
                  <button onClick={() => go(page)}>
                    看板 <ArrowRight />
                  </button>
                </header>
                {rows.length ? (
                  rows
                    .slice(0, Math.min(block.limit, block.recent!))
                    .map((r) => (
                      <button
                        className="line"
                        key={r.id}
                        onClick={() => go(page)}
                      >
                        <Database />
                        <span>{r.dataset}</span>
                        <small>
                          {new Date(r.created).toLocaleDateString("zh-CN", {
                            month: "short",
                            day: "numeric",
                          })}
                        </small>
                      </button>
                    ))
                ) : (
                  <Empty text="暂无导入记录" />
                )}
              </article>
            );
          const openCloud = !tasks.length && cloud;
          return (
            <article key={key}>
              <header>
                <h2>{name}</h2>
                <button
                  onClick={() =>
                    go(!state ? "我的设备" : openCloud ? openCloud.page : page)
                  }
                >
                  {!state
                    ? "检查连接"
                    : openCloud
                      ? "打开 " + openCloud.name
                      : "查看全部"}{" "}
                  <ArrowRight />
                </button>
              </header>
              {!state ? (
                <Empty text="设备未连接" />
              ) : !tasks.length ? (
                <Empty text={block.empty} />
              ) : (
                [...running, ...tasks.filter((t) => !running.includes(t))]
                  .slice(0, block.recent)
                  .map((t) => (
                    <button
                      key={t.Path}
                      className="line"
                      onClick={() => go(page)}
                    >
                      <File />
                      <span>{t.Path}</span>
                      <small className="task-state" data-status={t.Status}>
                        {t.Status}
                      </small>
                    </button>
                  ))
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
export function Connections({ state }: { state?: State }) {
  return (
    <article>
      <h2>
        <Monitor />
        Windows 下载设备
      </h2>
      <p>
        {state
          ? "已连接到设备代理"
          : "无法连接。请检查 Windows 后台代理、服务地址与设备密钥。"}
      </p>
      {state && (
        <>
          <div className="info">
            自动下载目录　{state.auto ? "/" + state.auto : "未启用"}
          </div>
          <div className="info">
            PikPak　{state.warning || "已读取文件列表"}
          </div>
          <small>设备每 5 分钟扫描一次网盘。</small>
        </>
      )}
    </article>
  );
}
