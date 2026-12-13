import { useEffect, useState } from "react";
import { Manager } from "./manager";
import { readList, slot } from "./workspaces";
import { Monitor } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { Entry, Page } from "./modules";
import { bundled, windows, type Active } from "./transport";
import { deviceLabel, serviceProfile } from "./services";
import { normalize } from "./workspaces";
const preset = import.meta.env.VITE_SERVER_URL || "";
export const defaultServer = preset.endsWith(".invalid") ? "" : preset;
export function savedServer() {
  try {
    const saved = readList(
      localStorage.getItem(slot),
      localStorage.getItem("workspace.url"),
    );
    return saved.last || saved.spaces[0]?.origin || defaultServer;
  } catch {
    return defaultServer;
  }
}
export function LocalHome({
  pages,
  go,
  incoming,
  clear,
}: {
  pages: Entry[];
  incoming: string;
  clear: () => void;
  go: (p: Page) => void;
}) {
  return (
    <div className="market">
      <Manager
        bundled={bundled}
        preset={defaultServer}
        incoming={incoming}
        clear={clear}
      />
      <h2>本地工具</h2>
      <div className="catalog">
        {pages
          .filter((p) => p.id !== "首页")
          .map(({ id, name, icon: Icon }) => (
            <button key={id} onClick={() => go(id)}>
              <Icon />
              {name}
            </button>
          ))}
      </div>
    </div>
  );
}
export function AgentPanel({ enabled }: { enabled: boolean }) {
  const [state, show] = useState("");
  const [running, set] = useState(false);
  const [server, host] = useState(savedServer);
  const [key, secret] = useState("");
  const [label, rename] = useState(deviceLabel);
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!windows) return;
    const poll = () =>
      invoke<string | null>("device_running")
        .then((origin) => {
          set(!!origin);
          if (origin) host(origin);
        })
        .catch(() => show("无法读取设备状态"));
    poll();
    const id = window.setInterval(poll, 3000);
    return () => clearInterval(id);
  }, []);
  async function manage(start: boolean) {
    wait(true);
    try {
      if (start && label.trim())
        localStorage.setItem("anypath.device.label", label.trim());
      const result = await invoke<string>("manage_device", {
        server: start ? normalize(server) : "",
        key: start ? key : "",
        label: deviceLabel(),
        profile: start ? serviceProfile(enabled, server) : null,
        start,
      });
      show(result);
      set(start);
      secret("");
    } catch (e) {
      show(String(e));
    } finally {
      wait(false);
    }
  }
  if (!windows)
    return (
      <article className="device-card">
        <h2>
          <Monitor />
          设备连接
        </h2>
        <p>
          连接工作空间后可查看在线设备。在 Windows
          客户端上可以将本机配对到空间。
        </p>
      </article>
    );
  return (
    <article className="device-card">
      <header>
        <h2>
          <Monitor />
          本机设备
        </h2>
        <span className="device-badge">{running ? "运行中" : "未启动"}</span>
      </header>
      <p>
        在首页编辑空间，开启「登录后自动配对此电脑」即可连接本机。退出应用后连接会断开。
      </p>
      <div className="device-name">
        <label>
          设备名称
          <input
            disabled={running || busy}
            maxLength={48}
            value={label}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {!running && (
          <button
            disabled={busy || !label.trim()}
            onClick={() => {
              try {
                localStorage.setItem("anypath.device.label", label.trim());
                rename(label.trim());
                show("设备名称已保存");
              } catch {
                show("名称保存失败");
              }
            }}
          >
            保存名称
          </button>
        )}
      </div>
      <div className="info">
        <h2>{running ? "当前连接" : "手动连接"}</h2>
        <p>
          只连接信任的服务。对方管理员可访问本机为该空间共享的文件。设备密钥仅用于本次启动。
        </p>
        <div className="device-fields">
          <label>
            服务地址
            <input
              disabled={running || busy}
              value={server}
              placeholder="https://…"
              onChange={(e) => {
                host(e.target.value);
                secret("");
              }}
            />
          </label>
          {!running && (
            <label>
              设备密钥
              <input
                type="password"
                disabled={busy}
                value={key}
                autoComplete="off"
                placeholder="输入设备密钥"
                onChange={(e) => secret(e.target.value)}
              />
            </label>
          )}
        </div>
      </div>
      <div className="device-actions">
        <button
          className="primary"
          disabled={busy || (!running && (!server || key.length < 32))}
          onClick={() => manage(!running)}
        >
          {running ? "停止设备" : "启动设备"}
        </button>
        <small role="status">{state}</small>
      </div>
    </article>
  );
}

export function Disconnect({
  active,
  leave,
}: {
  active: Active;
  leave: () => void;
}) {
  const [confirm, ask] = useState(false),
    [error, fail] = useState("");
  function disconnect() {
    try {
      const list = readList(localStorage.getItem(slot), null);
      list.spaces = list.spaces.map((s) =>
        s.origin === active.origin ? { ...s, pair: false } : s,
      );
      localStorage.setItem(slot, JSON.stringify(list));
      leave();
    } catch {
      fail("未能保存配对设置，请返回本地后编辑空间");
    }
  }
  return (
    <div className="info">
      <p>此电脑已允许登录后自动配对到 {active.name}。</p>
      {confirm ? (
        <>
          <p>断开此电脑将中止本机进行中的下载，并关闭下次登录时的自动配对。</p>
          <div className="device-actions">
            <button className="primary" onClick={disconnect}>
              确认断开并返回本地
            </button>
            <button onClick={() => ask(false)}>取消</button>
          </div>
        </>
      ) : (
        <button onClick={() => ask(true)}>关闭自动配对</button>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
