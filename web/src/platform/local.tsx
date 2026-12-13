import { useEffect, useState } from "react";
import { Manager } from "./manager";
import { readList, slot } from "./workspaces";
import { HardDrive } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import type { Entry, Page } from "./modules";
export const bundled =
  ["tauri:", "https:", "http:"].includes(location.protocol) &&
  ["localhost", "tauri.localhost"].includes(location.hostname) &&
  "__TAURI_INTERNALS__" in window;
export const local =
  bundled || new URLSearchParams(location.search).get("local") === "1";
const preset = import.meta.env.VITE_SERVER_URL || "https://anypath.invalid";
export const defaultServer = preset.endsWith(".invalid") ? "" : preset;
function savedServer() {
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
export function AgentPanel() {
  const [state, show] = useState("");
  const [running, set] = useState(false);
  const [server, host] = useState(savedServer);
  const [key, secret] = useState("");
  const [auto, folder] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!bundled || !navigator.userAgent.includes("Windows")) return;
    const poll = () =>
      invoke<boolean>("device_running")
        .then(set)
        .catch(() => show("无法读取设备状态"));
    poll();
    const id = window.setInterval(poll, 3000);
    return () => clearInterval(id);
  }, []);
  async function manage(start: boolean) {
    wait(true);
    try {
      const result = await invoke<string>("manage_device", {
        server,
        key,
        auto,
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
  if (!bundled || !navigator.userAgent.includes("Windows"))
    return (
      <article>
        <h2>
          <HardDrive />
          下载设备
        </h2>
        <p>
          Windows 客户端可在本地空间启动内置下载设备。其他系统可运行独立 Agent。
        </p>
      </article>
    );
  return (
    <article className="market">
      <h2>
        <HardDrive />
        本机下载设备
      </h2>
      <p>
        可在首页编辑空间，开启登录后自动配对。也可以在这里手动启动。使用本机
        rclone 的 pikpak: 远端。仅向指定服务器共享应用数据目录下的 downloads
        文件夹。关闭应用后设备停止。
      </p>
      <label>
        服务地址
        <input
          disabled={running}
          value={server}
          onChange={(e) => host(e.target.value)}
        />
      </label>
      {!running && (
        <>
          <label>
            设备密钥
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => secret(e.target.value)}
            />
          </label>
          <label>
            自动下载目录
            <input
              placeholder="留空仅手动下载"
              value={auto}
              onChange={(e) => folder(e.target.value)}
            />
          </label>
        </>
      )}
      <button
        className="primary"
        disabled={busy || (!running && key.length < 32)}
        onClick={() => manage(!running)}
      >
        {running ? "停止设备" : "启动设备"}
      </button>
      <small role="status">{state}</small>
    </article>
  );
}
