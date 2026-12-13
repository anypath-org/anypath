import {
  ArrowUpRight,
  ArrowRight,
  Monitor,
  Cloud,
  Database,
  FolderOpen,
  ArrowDownToLine,
  Inbox,
  File,
  RefreshCw,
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
  visible,
}: {
  state?: State;
  rows: Row[];
  go: (p: Page) => void;
  visible: (p: Page) => boolean;
}) {
  const tasks = Object.values(state?.tasks ?? {}),
    running = tasks.filter((t) => ["下载中", "等待中"].includes(t.Status));
  const metrics = [
    {
      page: "PikPak",
      title: "网盘文件",
      value: state ? Object.keys(state.cloud).length : null,
      Icon: Cloud,
    },
    {
      page: "本地文件",
      title: "本地文件",
      value: state?.local.length,
      Icon: FolderOpen,
    },
    {
      page: "下载任务",
      title: "进行中",
      value: state ? running.length : null,
      Icon: ArrowDownToLine,
    },
    { page: "数据看板", title: "近期记录", value: rows.length, Icon: Database },
  ] as const;
  return (
    <>
      {metrics.some((m) => visible(m.page)) && (
        <div className="metrics">
          {metrics
            .filter((m) => visible(m.page))
            .map(({ title, value, page, Icon }) => (
              <button key={page} onClick={() => go(page)}>
                <small>
                  <Icon />
                  {title}
                </small>
                <b>{value ?? "—"}</b>
                <ArrowUpRight />
              </button>
            ))}
        </div>
      )}
      <div className="summary">
        {visible("下载任务") && (
          <article>
            <header>
              <h2>下载任务</h2>
              <button
                onClick={() =>
                  go(
                    !state
                      ? "我的设备"
                      : tasks.length || !visible("PikPak")
                        ? "下载任务"
                        : "PikPak",
                  )
                }
              >
                {!state
                  ? "检查连接"
                  : tasks.length || !visible("PikPak")
                    ? "查看全部"
                    : "打开 PikPak"}{" "}
                <ArrowRight />
              </button>
            </header>
            {!state ? (
              <Empty text="设备未连接" />
            ) : !tasks.length ? (
              <Empty text="暂无下载任务" />
            ) : (
              [...running, ...tasks.filter((t) => !running.includes(t))]
                .slice(0, 4)
                .map((t) => (
                  <button
                    className="line"
                    key={t.Path}
                    onClick={() => go("下载任务")}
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
        )}
        {visible("数据看板") && (
          <article>
            <header>
              <h2>最新导入</h2>
              <button onClick={() => go("数据看板")}>
                看板 <ArrowRight />
              </button>
            </header>
            {rows.length ? (
              rows.slice(0, 4).map((r) => (
                <button
                  className="line"
                  key={r.id}
                  onClick={() => go("数据看板")}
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
        )}
      </div>
    </>
  );
}
export function Connections({ sync, state }: { sync: boolean; state?: State }) {
  return sync ? (
    <article>
      <h2>
        <RefreshCw />
        Syncthing
      </h2>
      <p>
        目录同步由各端独立运行的 Syncthing
        管理。请在对应设备打开本机管理页查看实时进度与冲突。
      </p>
      <div className="info">
        <b>单向下发</b>
        <p>VPS 设为「仅发送」，Mac 或 Windows 设为「仅接收」。</p>
      </div>
      <div className="info">
        <b>双向同步</b>
        <p>
          两端设为「发送与接收」，使用相同的文件夹
          ID。首次同步前请备份重要文件。
        </p>
      </div>
      <small>默认本机管理地址　127.0.0.1:8384</small>
    </article>
  ) : (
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
          <small>设备每 5 分钟扫描一次网盘，也可在 PikPak 页面手动刷新。</small>
        </>
      )}
    </article>
  );
}
