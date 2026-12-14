import { useEffect, useState } from "react";
import { SourceSettings, type UpdateProfile } from "./update-source";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";

type Network = { enabled: boolean; address: string; recovery?: boolean };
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
    | "deferred";
  version: string;
  received: number;
  total: number | null;
  message: string;
};
const installer =
  "https://releases.anypath.org/updates/windows/AnyPath-setup.exe";

function ProxySettings({ initial }: { initial: Network }) {
  const [enabled, toggle] = useState(initial.enabled);
  const [address, change] = useState(initial.address);
  const [saving, setSaving] = useState(false);
  const [error, report] = useState("");
  const dirty =
    initial.recovery ||
    enabled !== initial.enabled ||
    address !== initial.address;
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
    <div className="info proxy-settings">
      <header>
        <h2>HTTP 代理</h2>
        <div className="key-actions">
          <button
            role="switch"
            aria-label="启用 HTTP 代理"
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
      </header>
      <small>
        {initial.recovery
          ? "本次启动已临时绕过代理，请确认设置。"
          : "仅用于本客户端的网络请求，包括连接空间和下载更新。"}
      </small>
      {enabled && (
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
      )}
      {dirty && (
        <div className="proxy-save">
          <small role="status">
            {error ||
              (enabled
                ? "将先验证连接，失败时保留原设置。"
                : "重启后恢复默认网络设置。")}
          </small>
          <button
            disabled={saving || (enabled && !address.trim())}
            onClick={save}
          >
            {saving ? (enabled ? "验证连接中…" : "重启中…") : "保存并重启"}
          </button>
        </div>
      )}
    </div>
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
  return p.message;
}

// Only Windows x64 has an in-app update channel; other native targets upgrade by hand.
const native = window as Window & {
  __ANYPATH_OS__?: string;
  __ANYPATH_ARCH__?: string;
};
const handOnly =
  !!native.__ANYPATH_OS__ &&
  !(
    native.__ANYPATH_OS__ === "windows" && native.__ANYPATH_ARCH__ === "x86_64"
  );

export function AppUpdates() {
  const [version, setVersion] = useState("");
  const [profile, loadSource] = useState<UpdateProfile>();
  const [proxy, setProxy] = useState<Network>();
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
    invoke<Network>("read_proxy")
      .then(setProxy)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!proxy) return;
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
  }, [proxy, refresh]);
  if (!version) return null;
  if (handOnly)
    return (
      <div className="info app-updates">
        <div className="update-state">
          <b>AnyPath {version}</b>
          <small>
            此平台不支持应用内更新，请从官网 anypath.org 下载新版手动安装。
          </small>
        </div>
      </div>
    );
  async function check() {
    setBusy(true);
    setMessage("");
    setSlow(false);
    const waiting = window.setTimeout(() => setSlow(true), 8000);
    try {
      const result = await invoke<string>("check_updates");
      if (proxy) bump((i) => i + 1);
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
  const manual = profile
    ? profile.settings.mode === "official"
      ? profile.installer
      : null
    : installer;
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
  return (
    <>
      {proxy && <ProxySettings initial={proxy} />}
      {profile && <SourceSettings profile={profile} />}
      <div className="info app-updates">
        <div className="update-state">
          <b>AnyPath {version}</b>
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
          {manual && !disabled && (slow || phase === "failed") && (
            <a href={manual} download>
              手动下载安装包
            </a>
          )}
        </div>
        {!disabled && phase !== "unconfigured" && (
          <button disabled={pending} onClick={check}>
            {label}
          </button>
        )}
      </div>
    </>
  );
}
