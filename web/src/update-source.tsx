import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { readList, slot } from "./platform/workspaces";

type Selection =
  | { mode: "official" | "beta" | "disabled" }
  | { mode: "custom"; server: string; pubkey: string };
export type UpdateProfile = {
  settings: Selection;
  official: string | null;
  officialKey: string | null;
  installer: string | null;
};
const options = [
  ["official", "官方更新"],
  ["beta", "测试版"],
  ["custom", "自托管"],
  ["disabled", "禁用更新"],
] as const;
export const sourceName = (mode: Selection["mode"]) =>
  options.find(([value]) => value === mode)![1];
// Android cannot relaunch itself; the new source applies when the app reopens.
const reopen =
  (window as Window & { __ANYPATH_OS__?: string }).__ANYPATH_OS__ === "android";
function lastServer() {
  try {
    return readList(localStorage.getItem(slot), null).last;
  } catch {
    return "";
  }
}
export function SourceSettings({ profile }: { profile: UpdateProfile }) {
  const current = profile.settings;
  const [mode, choose] = useState(current.mode);
  const [server, setServer] = useState(
    current.mode === "custom" ? current.server : "",
  );
  const [key, setKey] = useState(
    current.mode === "custom" ? current.pubkey : "",
  );
  const [trusted, trust] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [saved, markSaved] = useState(false);
  const last = lastServer();
  const custom = mode === "custom";
  const dirty =
    !saved &&
    (mode !== current.mode ||
      (custom &&
        current.mode === "custom" &&
        (server.trim() !== current.server || key.trim() !== current.pubkey)));
  const valid = custom
    ? Boolean(server.trim() && key.trim() && trusted)
    : mode === "disabled" || !!profile.official;
  function changed() {
    trust(false);
    fail("");
    markSaved(false);
  }
  async function save() {
    if (!dirty || busy || !valid) return;
    wait(true);
    fail("");
    const settings: Selection =
      mode === "custom"
        ? { mode, server: server.trim(), pubkey: key.trim() }
        : { mode };
    try {
      await invoke("save_update_source", { settings });
      if (reopen) {
        markSaved(true);
        wait(false);
      }
    } catch (e) {
      fail(typeof e === "string" ? e : "未能保存更新来源，请重试");
      wait(false);
    }
  }
  return (
    <div className="update-source">
      <div role="radiogroup" aria-label="更新来源" className="source-modes">
        {options.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="update-source"
              checked={mode === value}
              disabled={busy}
              onChange={() => {
                choose(value);
                changed();
              }}
            />
            {label}
          </label>
        ))}
      </div>
      {mode === "official" && (
        <small>
          {profile.official
            ? "从 " + profile.official + " 获取更新，使用客户端内置公钥。"
            : "此构建没有配置官方更新源。"}
        </small>
      )}
      {mode === "beta" && (
        <small>
          {profile.official
            ? "从 " +
              profile.official +
              " 的测试渠道获取预览版本，可能不够稳定，正式版发布后会继续升级。切回官方更新不会降级，需等正式版超过当前版本。"
            : "此构建没有配置官方更新源。"}
        </small>
      )}
      {mode === "disabled" && (
        <small>关闭版本推送、检查和自动下载。以后可重新开启或手动安装。</small>
      )}
      {custom && (
        <>
          <div className="source-caption">
            <span>更新服务器</span>
            {last && (
              <button
                disabled={busy}
                title={last}
                onClick={() => {
                  changed();
                  setServer(last);
                }}
              >
                填入上次空间地址
              </button>
            )}
          </div>
          <label>
            <input
              aria-label="更新服务器地址"
              value={server}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              onChange={(e) => {
                changed();
                setServer(e.target.value);
              }}
              placeholder="https://updates.example.org"
            />
          </label>
          <small>
            仅填写 HTTPS 根地址。清单路径为 /updates/windows/latest.json
          </small>
          <div className="source-caption">
            <span>签名公钥</span>
            {profile.officialKey && (
              <button
                disabled={busy}
                onClick={() => {
                  changed();
                  setKey(profile.officialKey!);
                }}
              >
                填入官方公钥
              </button>
            )}
          </div>
          <textarea
            aria-label="签名公钥"
            spellCheck={false}
            autoComplete="off"
            placeholder="粘贴发行者提供的 .pub 文件内容"
            disabled={busy}
            value={key}
            onChange={(e) => {
              changed();
              setKey(e.target.value);
            }}
          />
          <small>
            仅镜像官方安装包时使用官方公钥。自行签发的安装包需使用对应公钥，请通过可信渠道核对。
          </small>
          {dirty && (
            <label className="source-trust">
              <input
                type="checkbox"
                checked={trusted}
                disabled={busy}
                onChange={(e) => trust(e.target.checked)}
              />
              我已核对地址和公钥，信任此发行者提供的软件
            </label>
          )}
        </>
      )}
      {error && <small role="alert">{error}</small>}
      {saved && <small role="status">已保存，重新打开 AnyPath 后生效</small>}
      {dirty && (
        <div className="source-confirm">
          <small>
            {reopen
              ? "保存后清除待安装的更新，重新打开 AnyPath 后生效。"
              : "重启会关闭空间窗口并清除待安装的更新。"}
          </small>
          <button disabled={busy || !valid} onClick={save}>
            {busy
              ? custom
                ? "正在验证…"
                : reopen
                  ? "保存中…"
                  : "重启中…"
              : reopen
                ? "保存来源"
                : "保存来源并重启"}
          </button>
        </div>
      )}
    </div>
  );
}
