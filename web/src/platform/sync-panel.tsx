import { useEffect, useState, useRef } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FolderSync,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
} from "lucide-react";
import { startSync, sync, useBoot, type Status, type Folder } from "./sync";

const directions: Record<string, string> = {
  sendreceive: "双向同步",
  sendonly: "仅发送",
  receiveonly: "仅接收",
};
const states: Record<string, string> = {
  idle: "空闲",
  scanning: "扫描中",
  syncing: "同步中",
  error: "同步异常",
  "scan-waiting": "等待扫描",
  "sync-waiting": "等待同步",
  cleaning: "整理中",
  preparing: "准备中",
};
function speed(n: number) {
  return n < 1024
    ? Math.round(n) + " B/s"
    : n < 1048576
      ? (n / 1024).toFixed(1) + " KB/s"
      : (n / 1048576).toFixed(1) + " MB/s";
}
function Directory({
  item,
  peer,
  act,
  busy,
}: {
  item: Folder;
  peer?: string;
  act: (op: string, args: Record<string, unknown>) => Promise<boolean>;
  busy: boolean;
}) {
  const [found, show] = useState<{ files: string[]; partial: boolean }>(),
    [error, fail] = useState(""),
    [loading, load] = useState(false);
  const percent = item.total
    ? Math.floor((100 * Math.max(0, item.total - item.remaining)) / item.total)
    : item.state === "idle" && !item.pending
      ? 100
      : 0;
  async function check() {
    load(true);
    fail("");
    try {
      show(
        await sync<{ files: string[]; partial: boolean }>("conflicts", {
          folder: item.id,
        }),
      );
    } catch (e) {
      fail(String(e));
    } finally {
      load(false);
    }
  }
  return (
    <div className="sync-line">
      <div className="sync-row">
        <h2>
          <FolderSync />
          {item.id}
        </h2>
        <span>
          {item.paused
            ? "已暂停"
            : item.errors
              ? "同步异常"
              : states[item.state || ""] || "读取中"}
        </span>
      </div>
      <p>{item.path}</p>
      <small>
        {directions[item.mode]} · {peer || "等待配对"}
      </small>
      {!item.paused && item.state && (
        <div className="sync-meter" title="本机已同步的文件字节占比">
          <progress value={percent} max={100} />
          <span>{percent}%</span>
        </div>
      )}
      <div className="plugin-actions">
        <button
          disabled={busy}
          onClick={() =>
            act("pause", { folder: item.id, paused: !item.paused })
          }
        >
          {item.paused ? <Play /> : <Pause />}
          {item.paused ? "恢复" : "暂停"}
        </button>
        <button disabled={loading || busy} onClick={check}>
          {loading ? "正在检查…" : "检查冲突"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {found && (
        <div className="sync-note">
          <p>
            {found.files.length
              ? "对比原件后，给要保留的冲突副本改名。"
              : "未发现冲突副本。"}
            {found.partial && "仅显示部分扫描结果。"}
          </p>
          {found.files.map((f) => (
            <p key={f}>{f}</p>
          ))}
          {found.files.length > 0 && (
            <button onClick={() => act("reveal", { folder: item.id })}>
              打开同步目录
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function SyncPanel({
  enabled,
  enable,
}: {
  enabled: boolean;
  enable: () => void;
}) {
  const boot = useBoot(),
    [status, set] = useState<Status>(),
    [error, fail] = useState(""),
    [problem, warn] = useState(""),
    [busy, lock] = useState(false);
  const [edit, form] = useState<"pair" | "add">(),
    [copied, copy] = useState(false);
  const [rate, update] = useState([0, 0]);
  const last = useRef<
    { sent: number; received: number; time: number } | undefined
  >(undefined);
  useEffect(() => {
    if (!enabled || boot.pending || boot.error || busy) return;
    let closed = false,
      timer: number;
    async function poll() {
      try {
        const next = await sync("status");
        if (closed) return;
        const time = performance.now(),
          prev = last.current;
        if (next.running && prev && time > prev.time)
          update(
            [next.received - prev.received, next.sent - prev.sent].map((n) =>
              Math.max(0, (n * 1000) / (time - prev.time)),
            ),
          );
        last.current = next.running ? { ...next, time } : undefined;
        set(next);
        warn("");
      } catch (e) {
        if (!closed) warn(String(e));
      }
      if (!closed) timer = window.setTimeout(poll, 2500);
    }
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [enabled, boot, busy]);
  async function act(op: string, args: Record<string, unknown>) {
    lock(true);
    fail("");
    try {
      const next = await sync(op, args);
      set(next);
      return true;
    } catch (e) {
      fail(String(e));
      return false;
    } finally {
      lock(false);
    }
  }
  if (!enabled)
    return (
      <div className="sync-panel">
        <article>
          <h2>
            <FolderSync />
            让文件夹在设备间同步
          </h2>
          <p>
            从 GitHub 自动下载并校验独立的
            Syncthing，允许发现其他设备。只同步你指定的文件夹，不接管已安装的服务。
          </p>
          <p>随 AnyPath 启动和停止。卸载插件时清理程序和缓存，保留同步文件。</p>
          <button className="primary" onClick={enable}>
            启用本机同步
          </button>
        </article>
      </div>
    );
  if (boot.pending || boot.error || !status?.running)
    return (
      <div className="sync-panel">
        <article>
          <h2>
            <RefreshCw />
            本机同步
          </h2>
          <p>
            {boot.pending
              ? "正在下载、校验并启动同步组件…"
              : boot.error ||
                problem ||
                (status ? "服务已停止" : "正在读取状态…")}
          </p>
          {!boot.pending && (boot.error || problem || status) && (
            <button className="primary" onClick={startSync}>
              重试
            </button>
          )}
        </article>
      </div>
    );
  function toggle(mode: "pair" | "add") {
    form(edit === mode ? undefined : mode);
    fail("");
  }
  return (
    <div className="sync-panel">
      <article>
        <div className="sync-row">
          <h2>
            <RefreshCw />
            同步服务运行中
          </h2>
          <small>Syncthing {status.version}</small>
        </div>
        <div className="sync-flow">
          <span>
            <ArrowDown />
            {speed(rate[0])}
          </span>
          <span>
            <ArrowUp />
            {speed(rate[1])}
          </span>
          <small>
            {status.peers.filter((p) => p.online).length} /{" "}
            {status.peers.length} 台设备在线
          </small>
        </div>
        <div className="sync-note">
          <div className="sync-row">
            <small>本机设备 ID</small>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(status.id);
                  copy(true);
                  setTimeout(() => copy(false), 1800);
                } catch {
                  fail("请手动复制下方设备 ID");
                }
              }}
            >
              <Copy />
              {copied ? "已复制" : "复制"}
            </button>
          </div>
          <code>{status.id}</code>
        </div>
      </article>
      <article>
        <div className="sync-row">
          <h2>
            <Monitor />
            配对设备
          </h2>
          <button disabled={busy} onClick={() => toggle("pair")}>
            <Plus />
            {edit === "pair" ? "取消" : "添加设备"}
          </button>
        </div>
        {!status.peers.length && (
          <p>交换设备 ID，在两端分别添加对方。仅添加你信任的设备。</p>
        )}
        {status.peers.map((p) => (
          <div className="sync-line" key={p.id}>
            <div className="sync-row">
              <b>{p.name}</b>
              <small>{p.online ? "在线" : "离线 · 请确认双方已互加"}</small>
            </div>
            <small>{p.id}</small>
          </div>
        ))}
        {edit === "pair" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await act(
                  "pair",
                  Object.fromEntries(new FormData(e.currentTarget)),
                )
              )
                form(undefined);
            }}
          >
            <input
              name="name"
              aria-label="设备名称"
              placeholder="设备名称，如 我的 Mac"
              required
            />
            <input
              name="peer"
              aria-label="对方设备 ID"
              placeholder="对方的 Syncthing 设备 ID"
              required
            />
            <button className="primary" disabled={busy}>
              确认添加
            </button>
          </form>
        )}
        {edit === "pair" && error && <p role="alert">{error}</p>}
      </article>
      <article>
        <div className="sync-row">
          <h2>
            <FolderSync />
            同步文件夹
          </h2>
          <button
            disabled={!status.peers.length || busy}
            onClick={() => toggle("add")}
          >
            <Plus />
            {edit === "add" ? "取消" : "添加目录"}
          </button>
        </div>
        {edit === "add" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await act(
                  "add",
                  Object.fromEntries(new FormData(e.currentTarget)),
                )
              )
                form(undefined);
            }}
          >
            <input
              name="path"
              aria-label="本地目录"
              placeholder="已有文件夹的完整路径"
              required
            />
            <input
              name="folder"
              aria-label="文件夹 ID"
              placeholder="两端一致的文件夹 ID，如 docs"
              required
            />
            <select aria-label="共享设备" name="peer">
              {status.peers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select aria-label="同步方向" name="mode">
              {Object.entries(directions).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <small>
              请在对端添加相同 ID
              的文件夹。双向同步会传播修改和删除，首次使用请先备份。
            </small>
            <button disabled={busy} className="primary">
              确认共享
            </button>
          </form>
        )}
        {!edit && !status.folders.length && (
          <p>配对后可添加本机目录，选择双向同步、仅发送或仅接收。</p>
        )}
        {edit !== "pair" && error && <p role="alert">{error}</p>}
        {status.folders.map((f) => (
          <Directory
            key={f.id}
            item={f}
            busy={busy}
            act={act}
            peer={status.peers.find((p) => p.id === f.peer)?.name}
          />
        ))}
      </article>
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
