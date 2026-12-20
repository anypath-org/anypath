import { useEffect, useState } from "react";
import {
  SourceSettings,
  sourceName,
  type UpdateProfile,
} from "./update-source";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { createPortal } from "react-dom";
import { Overlay } from "./navigation";
import { Expand, Group, Row } from "./settings-rows";

export type Network = { enabled: boolean; address: string; recovery?: boolean };
type Status = {
  stage:
    | "disabled"
    | "unconfigured"
    | "checking"
    | "download"
    | "verifying"
    | "current"
    | "ready"
    | "failed"
    | "deferred"
    | "manual";
  version: string;
  received: number;
  total: number | null;
  message: string;
  detail?: string;
};
// Platforms without a fixed installer link (and DEB installs) download from the website.
const website = "https://anypath.org/#downloads";

// Only WebView2 pages use the client proxy; pages of the macOS and Linux
// clients follow the system proxy (openspec/changes/mac-proxy, plugin-proxy).
const system =
  (window as Window & { __ANYPATH_OS__?: string }).__ANYPATH_OS__ !== "windows";

// The proxy settings before sign-in, for clients that only reach their
// space through a proxy. Hosts without a client proxy show nothing.
export function ProxyEntry() {
  const [proxy, setProxy] = useState<Network>();
  const [open, show] = useState(false);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    invoke<Network>("read_proxy")
      .then((p) => p && setProxy(p))
      .catch(() => {});
  }, []);
  if (!proxy) return null;
  return (
    <>
      <button
        type="button"
        className="account-other"
        onClick={() => show(true)}
      >
        网络代理
      </button>
      {open &&
        // Outside the login form, whose submission its fields must not trigger.
        createPortal(
          <Overlay close={() => show(false)}>
            <ProxySettings initial={proxy} title="HTTP 代理" />
          </Overlay>,
          document.body,
        )}
    </>
  );
}

// The proxy row of the settings page. Hosts without a client proxy show nothing.
export function ProxyRow() {
  const [proxy, setProxy] = useState<Network>();
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    invoke<Network>("read_proxy")
      .then((p) => p && setProxy(p))
      .catch(() => {});
  }, []);
  if (!proxy) return null;
  return (
    <Expand
      title="网络代理"
      hint="用于连接空间、更新和下载插件程序"
      value={proxy.enabled && proxy.address ? proxy.address : "未启用"}
      // A proxy bypassed at this start needs confirming.
      open={proxy.recovery}
    >
      <ProxySettings initial={proxy} />
    </Expand>
  );
}

function ProxySettings({
  initial,
  title,
}: {
  initial: Network;
  title?: string;
}) {
  const [enabled, toggle] = useState(initial.enabled);
  const [address, change] = useState(initial.address);
  const [saving, setSaving] = useState(false);
  const [error, report] = useState("");
  const dirty =
    initial.recovery ||
    enabled !== initial.enabled ||
    address !== initial.address;
  // Switching off a proxy that stopped working needs no connection.
  const check = enabled || (!!address.trim() && address !== initial.address);
  async function save() {
    setSaving(true);
    report("");
    try {
      await invoke("save_proxy", {
        settings: { enabled, address: address.trim() },
      });
    } catch (e) {
      report(typeof e === "string" ? e : "代理设置保存失败，请重试");
      setSaving(false);
    }
  }
  return (
    <div className={title ? "info proxy-settings" : "proxy-settings"}>
      {title && <h2>{title}</h2>}
      {initial.recovery && (
        <small role="alert">本次启动已临时绕过代理，请确认设置。</small>
      )}
      <label>
        <input
          aria-label="代理地址"
          autoComplete="off"
          spellCheck={false}
          placeholder="http://127.0.0.1:7890"
          value={address}
          disabled={saving}
          onChange={(e) => {
            change(e.target.value);
            report("");
          }}
        />
      </label>
      <div className="proxy-use">
        <div>
          <b>AnyPath 使用此代理</b>
          <small>
            {/* The settings row already says what the proxy is for. */}
            {title && "用于连接空间、更新和下载插件程序。"}
            {system && "插件市场和网页插件跟随系统代理。"}
            关闭后，仍可在插件详情里让单个插件走代理。
          </small>
        </div>
        <div className="key-actions">
          <button
            role="switch"
            aria-label="AnyPath 使用此代理"
            aria-checked={enabled}
            disabled={saving}
            onClick={() => {
              toggle(!enabled);
              report("");
            }}
          >
            <span />
          </button>
        </div>
      </div>
      {dirty && (
        <div className="proxy-save">
          <small role="status">
            {error ||
              (check ? "将先验证连接，失败时保留原设置。" : "重启后生效。")}
          </small>
          <button
            disabled={saving || (enabled && !address.trim())}
            onClick={save}
          >
            {saving ? (check ? "验证连接中…" : "重启中…") : "保存并重启"}
          </button>
        </div>
      )}
    </div>
  );
}

type Desktop = { autostart: boolean; tray: boolean };
const mac =
  (window as Window & { __ANYPATH_OS__?: string }).__ANYPATH_OS__ === "macos";
const place = mac ? "菜单栏" : "托盘";

// Launch at login and tray residency of the desktop clients
// (openspec/changes/tray-autostart). Other hosts lack the command and show nothing.
export function DesktopRows() {
  const [desktop, setDesktop] = useState<Desktop>();
  const [saving, setSaving] = useState(false);
  const [error, report] = useState("");
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    invoke<Desktop>("read_desktop")
      .then((d) => d && setDesktop(d))
      .catch(() => {});
  }, []);
  if (!desktop) return null;
  async function change(next: Desktop) {
    const previous = desktop;
    setDesktop(next);
    setSaving(true);
    report("");
    try {
      setDesktop(await invoke<Desktop>("save_desktop", { settings: next }));
    } catch (e) {
      setDesktop(previous);
      report(typeof e === "string" ? e : "设置保存失败，请重试");
    } finally {
      setSaving(false);
    }
  }
  const rows: [keyof Desktop, string, string][] = [
    ["autostart", "开机启动", `登录系统后自动启动，只显示${place}图标。`],
    [
      "tray",
      `关闭窗口时保留在${place}`,
      `设备共享和按键映射继续运行，从${place}图标打开窗口或退出。`,
    ],
  ];
  return (
    <>
      {rows.map(([key, title, hint]) => (
        <Row title={title} hint={hint} key={key}>
          <div className="key-actions">
            <button
              role="switch"
              aria-label={title}
              aria-checked={desktop[key]}
              disabled={saving}
              onClick={() => change({ ...desktop, [key]: !desktop[key] })}
            >
              <span />
            </button>
          </div>
        </Row>
      ))}
      {error && (
        <small className="set-note" role="alert">
          {error}
        </small>
      )}
    </>
  );
}

function readable(n: number) {
  return n < 1048576
    ? Math.round(n / 1024) + " KB"
    : (n / 1048576).toFixed(2) + " MB";
}
function description(p: Status) {
  if (p.stage === "checking") return "正在查询最新版本…";
  if (p.stage === "download") {
    const size = p.total
      ? readable(p.received) +
        " / " +
        readable(p.total) +
        " · " +
        Math.floor((p.received / p.total) * 100) +
        "%"
      : readable(p.received);
    return "正在下载 " + p.version + " · " + size;
  }
  return p.stage === "failed" && p.detail
    ? p.message + "（" + p.detail + "）"
    : p.message;
}

export function AppUpdates() {
  const [version, setVersion] = useState("");
  const [profile, loadSource] = useState<UpdateProfile>();
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [slow, setSlow] = useState(false);
  const [refresh, bump] = useState(0);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    getVersion()
      .then(setVersion)
      .catch(() => {});
    invoke<UpdateProfile>("read_update_source")
      .then((p) => {
        if (p?.settings) loadSource(p);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!version) return;
    let stop = false,
      timer = 0;
    async function poll() {
      try {
        const p = await invoke<Status>("update_progress");
        if (stop) return;
        setStatus(p);
        timer = window.setTimeout(
          poll,
          p.stage === "download" || p.stage === "checking" ? 350 : 1500,
        );
      } catch {
        if (!stop) {
          setStatus(undefined);
          setMessage("暂时无法读取更新进度，请重试");
        }
      }
    }
    poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [version, refresh]);
  if (!version) return null;
  async function check() {
    setBusy(true);
    setMessage("");
    setSlow(false);
    const waiting = window.setTimeout(() => setSlow(true), 8000);
    try {
      const result = await invoke<string>("check_updates");
      if (status) bump((i) => i + 1);
      else setMessage(result);
    } catch (e) {
      setMessage(typeof e === "string" ? e : "检查或下载失败，请重试");
    } finally {
      clearTimeout(waiting);
      setBusy(false);
      setSlow(false);
    }
  }
  const phase = status?.stage;
  const disabled =
    phase === "disabled" || profile?.settings.mode === "disabled";
  const channel =
    !profile ||
    profile.settings.mode === "official" ||
    profile.settings.mode === "beta";
  const manual = channel ? profile?.installer || website : null;
  const label =
    phase === "download"
      ? "下载中…"
      : phase === "verifying"
        ? "验签中…"
        : phase === "checking" || busy
          ? "检查中…"
          : phase === "failed"
            ? "重试"
            : "检查更新";
  const pending =
    busy ||
    phase === "download" ||
    phase === "verifying" ||
    phase === "checking";
  const mode = profile?.settings.mode;
  return (
    <Group title="软件更新">
      <div className="set-row app-updates">
        <div className="set-text update-state">
          <b>
            AnyPath {version}
            {mode === "beta" && <span className="set-badge">测试版</span>}
          </b>
          <small role="status">
            {slow
              ? "仍在等待客户端，可能正在下载安装包或等待确认。"
              : message || (status ? description(status) : "")}
          </small>
          {status?.stage === "download" && (
            <progress
              aria-label="下载进度"
              max={status.total || 1}
              value={status.total ? status.received : undefined}
            />
          )}
          {phase === "manual" ? (
            <a href={website} target="_blank" rel="noreferrer">
              前往官网下载
            </a>
          ) : (
            manual &&
            !disabled &&
            (slow || phase === "failed") && (
              <a href={manual} download={manual !== website || undefined}>
                手动下载安装包
              </a>
            )
          )}
        </div>
        {!disabled && phase !== "unconfigured" && (
          <button disabled={pending} onClick={check}>
            {label}
          </button>
        )}
      </div>
      {profile && (
        <Expand title="更新渠道" value={sourceName(profile.settings.mode)}>
          <SourceSettings profile={profile} />
        </Expand>
      )}
    </Group>
  );
}
