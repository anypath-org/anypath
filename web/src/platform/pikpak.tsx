import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Cloud, Monitor, FolderDown } from "lucide-react";
import { Files, type State } from "../files";
import { type FileBlock } from "./sdk";
import { savedServer } from "./local";
import {
  accountDevice,
  defaults,
  readSettings,
  saveSettings,
  type Settings,
} from "./services";
import type { NodeReport } from "./devices";
import { windows, type Active } from "./transport";
import { normalize } from "./workspaces";

function CloudSettings({
  active,
  state,
  account,
  node,
}: {
  active?: Active;
  state?: State;
  account?: boolean;
  node?: NodeReport;
}) {
  // This client's account device offers downloads from its own rclone.
  const own = accountDevice(active) && !!node?.status;
  const [server, host] = useState(() => active?.origin || savedServer());
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [message, show] = useState("");
  function load(value: string) {
    try {
      return readSettings(value);
    } catch {
      return defaults;
    }
  }
  const [draft, edit] = useState<Settings>(() => load(server));
  const touched = useRef(false);
  useEffect(() => {
    if (!windows || active) return;
    let live = true;
    invoke<string | null>("device_running")
      .then((origin) => {
        if (live && origin && !touched.current) {
          host(origin);
          edit(load(origin));
        }
      })
      .catch(() => fail("无法读取设备状态，请核对服务地址"));
    return () => {
      live = false;
    };
  }, []);
  function change(p: Partial<Settings>) {
    touched.current = true;
    edit({ ...draft, ...p });
    fail("");
    show("");
  }
  async function save() {
    wait(true);
    show("");
    fail("");
    try {
      const origin = normalize(server);
      const applied = await saveSettings(origin, draft, active);
      host(origin);
      show(
        own
          ? "已保存，这台电脑可作为下载设备"
          : applied
            ? "已保存，网盘服务正在刷新"
            : "已保存，下次启动此空间的设备时生效",
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      wait(false);
    }
  }
  if (!own && (account || !windows || (active && !active.pair)))
    return (
      <article className="device-card">
        <h2>
          <Monitor />
          下载设备
        </h2>
        <p>
          {state?.deviceName ||
            (state ? "已连接当前空间的设备" : "尚未连接设备")}
        </p>
        {state && (
          <>
            <div className="info">
              自动下载　{state.auto ? "/" + state.auto : "未开启"}
            </div>
            <div className="info">保存位置　{state.folder || "默认目录"}</div>
            <p>{state.warning}</p>
          </>
        )}
        <small>
          {account
            ? accountDevice(active)
              ? "本机设备尚未加入账号，请在「我的设备」中检查。"
              : "在电脑客户端的这个页面保存 rclone 远端名称，该电脑即成为下载设备；服务器请运行 anypath-agent download enable。"
            : "请在运行下载设备的 Windows 客户端上配置。独立 Agent 由设备管理员配置。"}
        </small>
      </article>
    );
  return (
    <article className="device-card">
      <h2>
        <Cloud />
        网盘账号
      </h2>
      <p>
        使用这台电脑上已配置的 rclone 远端。只填写名称，例如
        pikpak，无需输入网盘密码。
      </p>
      {own && node?.cloudProblem && (
        <p className="device-warning">{node.cloudProblem}</p>
      )}
      <fieldset disabled={busy}>
        <div className="device-fields">
          <label>
            服务地址
            <input
              disabled={!!active}
              value={server}
              placeholder="https://…"
              onChange={(e) => {
                touched.current = true;
                const value = e.target.value;
                host(value);
                edit(load(value));
                show("");
                fail("");
              }}
            />
          </label>
          <label>
            rclone 远端名称
            <input
              value={draft.account}
              autoComplete="off"
              onChange={(e) => change({ account: e.target.value })}
            />
          </label>
        </div>
        <div className="info">
          <h2>
            <FolderDown />
            下载到本机
          </h2>
          <p>
            {own
              ? "配置保存在这台电脑上。文件保存在本机的应用数据目录，同账号的设备可以查看和取回。"
              : "配置按服务地址保存在这台电脑上。文件保存在该空间的 downloads 目录内，空间管理员可访问。"}
          </p>
          <label className="check-line">
            自动下载
            <input
              type="checkbox"
              checked={draft.automatic}
              onChange={(e) => change({ automatic: e.target.checked })}
            />
          </label>
          <div className="device-fields">
            <label>
              保存子目录
              <input
                value={draft.folder}
                placeholder="留空使用默认目录"
                onChange={(e) => change({ folder: e.target.value })}
              />
            </label>
            {draft.automatic && (
              <label>
                自动下载目录
                <input
                  placeholder="网盘相对目录，例如 视频/收藏"
                  value={draft.auto}
                  onChange={(e) => change({ auto: e.target.value })}
                />
              </label>
            )}
          </div>
          {draft.automatic && (
            <small>
              设备启动或应用更改后立即扫描该目录及子目录，此后每 5
              分钟检查一次。
            </small>
          )}
        </div>
        <div className="device-actions">
          <button className="primary" onClick={save}>
            保存设置
          </button>
          {error ? (
            <small role="alert">{error}</small>
          ) : (
            <small role="status">{message}</small>
          )}
        </div>
      </fieldset>
    </article>
  );
}

type Props = Omit<Parameters<typeof Files>[0], "state" | "block"> & {
  state?: State;
  active?: Active;
  local: boolean;
  cloud: FileBlock;
  tasks?: FileBlock;
  connect: () => void;
  account?: boolean;
  node?: NodeReport;
};
export function PikPak({
  active,
  local,
  state,
  cloud,
  tasks,
  connect,
  account,
  node,
  ...files
}: Props) {
  const [tab, select] = useState(local ? "设置" : "网盘文件");
  const tabs = ["网盘文件", ...(tasks ? ["下载任务"] : []), "设置"];
  const selected = tabs.includes(tab) ? tab : "网盘文件";
  const block = selected === "下载任务" ? tasks : cloud;
  return (
    <>
      <div className="cloud-tabs" role="tablist" aria-label="PikPak">
        {tabs.map((name, i) => (
          <button
            key={name}
            role="tab"
            aria-selected={selected === name}
            tabIndex={selected === name ? 0 : -1}
            onClick={() => select(name)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              const n =
                (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                tabs.length;
              select(tabs[n]);
              (
                e.currentTarget.parentElement?.children[n] as HTMLElement
              )?.focus();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {selected === "设置" ? (
        <CloudSettings
          active={active}
          state={state}
          account={account}
          node={node}
        />
      ) : local || !state ? (
        <article className="device-card">
          <h2>
            <Monitor />
            {local ? "连接工作空间" : account ? "下载设备未连接" : "设备未连接"}
          </h2>
          <p>
            {local
              ? "连接后查看网盘文件和任务。在设置中可提前配置本机下载规则。"
              : account
                ? "网盘文件由账号里的一台下载设备读取和下载。在装有 rclone 的电脑上启用本插件并在「设置」中保存，或在服务器运行 anypath-agent download enable。"
                : "请先在「我的设备」中检查连接。"}
          </p>
          <button className="primary" onClick={connect}>
            {local ? "连接空间" : "我的设备"}
          </button>
        </article>
      ) : selected === "网盘文件" && state.cloudEnabled === false ? (
        <article>
          设备上的网盘服务已停用，请在该设备的插件中心启用 PikPak。
        </article>
      ) : (
        block && <Files key={selected} {...files} state={state} block={block} />
      )}
    </>
  );
}
