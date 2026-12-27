import { t, locale } from "../i18n";
// Allows a headless device that asked to join this account
// (openspec/changes/device-authorization). The device holds the secret that
// fetches its credential; this page only allows or denies the request.
import { useEffect, useState } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { brand } from "../navigation";
import { platformText } from "./devices";

type Request = (
  path: string,
  method?: string,
  body?: string,
) => Promise<Response>;
type Grant = {
  code: string;
  name: string;
  platform: string;
  ip: string;
  created: number;
};
type State = "enter" | "loading" | "ready" | "allowed" | "denied";

const initialCode = () =>
  new URLSearchParams(location.search).get("code")?.trim() ?? "";

export function DeviceAuthorization({
  request,
  close,
  drag,
}: {
  request: Request;
  close: () => void;
  drag?: string;
}) {
  const [code, setCode] = useState(initialCode),
    [input, setInput] = useState(initialCode),
    [grant, setGrant] = useState<Grant>(),
    [state, setState] = useState<State>(code ? "loading" : "enter"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    if (!code) return;
    let current = true;
    setState("loading");
    setError("");
    request("device/lookup", "POST", JSON.stringify({ code }))
      .then((r) => r.json())
      .then((g: Grant) => {
        if (!current) return;
        setGrant(g);
        setState("ready");
      })
      .catch((e) => {
        if (!current) return;
        setError((e as Error).message || t("无法读取授权请求"));
        setState("enter");
      });
    return () => {
      current = false;
    };
  }, [code, attempt]);
  async function decide(allow: boolean) {
    if (!grant) return;
    setBusy(true);
    setError("");
    try {
      await request(
        "device/decide",
        "POST",
        JSON.stringify({ code: grant.code, allow }),
      );
      setState(allow ? "allowed" : "denied");
    } catch (e) {
      setError((e as Error).message || t("操作失败，请重试"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login" data-tauri-drag-region={drag}>
      <article
        className="device-grant"
        data-tauri-drag-region={drag && "false"}
      >
        {brand}
        <h1>{t("授权设备登录")}</h1>
        {state === "enter" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const next = input.trim();
              if (!next) return;
              setCode(next);
              retry((n) => n + 1);
            }}
          >
            <p>{t("输入终端里 anypath-agent login 显示的确认码。")}</p>
            <label>
              <ShieldCheck />
              <input
                aria-label={t("确认码")}
                placeholder="XXXX-XXXX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={input}
                onChange={(e) => setInput(e.target.value)}
              />
            </label>
            <button className="primary" disabled={!input.trim()}>
              {t("查看")}
            </button>
          </form>
        )}
        {state === "loading" && <p>{t("正在读取授权请求…")}</p>}
        {grant && state !== "enter" && state !== "loading" && (
          <>
            <p>{t("一台设备请求以你的账号登录：")}</p>
            <dl>
              <dt>{t("设备名称")}</dt>
              <dd>{grant.name}</dd>
              <dt>{t("平台")}</dt>
              <dd>{platformText[grant.platform] ?? grant.platform}</dd>
              <dt>{t("申请 IP")}</dt>
              <dd>{grant.ip}</dd>
              <dt>{t("申请时间")}</dt>
              <dd>{new Date(grant.created * 1000).toLocaleString(locale)}</dd>
              <dt>{t("确认码")}</dt>
              <dd className="grant-code">{grant.code}</dd>
            </dl>
          </>
        )}
        {state === "ready" && (
          <>
            <p className="grant-warning">
              <TriangleAlert />
              {t(
                "只确认你自己刚在终端里发起的请求。允许后，这台设备可以访问你账号下的设备和服务。",
              )}
            </p>
            <div className="grant-actions">
              <button disabled={busy} onClick={() => void decide(false)}>
                {t("拒绝")}
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => void decide(true)}
              >
                {t("允许")}
              </button>
            </div>
          </>
        )}
        {state === "allowed" && (
          <p role="status">
            {t("已允许。终端会在几秒内完成登录，之后可以关闭此页面。")}
          </p>
        )}
        {state === "denied" && (
          <p role="status">{t("已拒绝。这台设备不会加入你的账号。")}</p>
        )}
        <p role="alert">{error}</p>
        <button className="link" onClick={close}>
          {t("返回 AnyPath")}
        </button>
      </article>
    </div>
  );
}
