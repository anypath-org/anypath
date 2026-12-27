import { t } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { brand } from "../navigation";
import { ProxyEntry } from "../updates";
import type { SpaceInfo } from "./workspaces";
import { Expand, Row } from "../settings-rows";

// Account pages of every space (docs/decisions/0008-official-accounts.md,
// 0012-space-boundary.md). Entries follow what the space declares.
export type Send = (
  path: string,
  method: string,
  body: string,
) => Promise<{ status: number; text: string }>;
type Mode = "login" | "register" | "reset";
const titles: Record<Mode, string> = {
  login: t("登录"),
  register: t("注册账号"),
  reset: t("重置密码"),
};

function Countdown({
  email,
  purpose,
  send,
  fail,
}: {
  email: string;
  purpose: string;
  send: Send;
  fail: (m: string) => void;
}) {
  const [left, tick] = useState(0),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => tick(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <button
      type="button"
      className="account-code"
      disabled={busy || left > 0}
      onClick={async () => {
        fail("");
        if (purpose !== "delete" && !email.includes("@"))
          return fail(t("请先填写邮箱"));
        wait(true);
        try {
          const r = await send(
            "account/code",
            "POST",
            JSON.stringify({ email, purpose }),
          );
          if (r.status === 204) tick(60);
          else fail(r.text || t("验证码发送失败"));
        } catch (e) {
          fail(String((e as Error).message || e));
        } finally {
          wait(false);
        }
      }}
    >
      {left > 0 ? t("{0} 秒后重发", left) : t("获取验证码")}
    </button>
  );
}

export function AccountForm({
  space,
  send,
  done,
  other,
  drag,
}: {
  space: SpaceInfo & { name: string };
  send: Send;
  done: (email: string) => void;
  other?: () => void;
  drag?: string;
}) {
  const agreement = space.terms || space.privacy;
  const [mode, switchTo] = useState<Mode>("login"),
    [email, setEmail] = useState(""),
    [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [busy, wait] = useState(false);
  function go(m: Mode) {
    switchTo(m);
    fail("");
    tell("");
  }
  async function submit(form: HTMLFormElement) {
    const data = Object.fromEntries(new FormData(form)) as Record<
      string,
      string
    >;
    const body = { ...data, email, agree: data.agree === "on" };
    const path =
      mode === "login"
        ? "login"
        : mode === "register"
          ? "account/register"
          : "account/reset";
    wait(true);
    fail("");
    try {
      const r = await send(path, "POST", JSON.stringify(body));
      if (r.status >= 300) return fail(r.text || t("操作失败，请重试"));
      if (mode === "reset") {
        go("login");
        tell(t("密码已重置，请用新密码登录"));
        return;
      }
      done(email.trim().toLowerCase());
    } catch (e) {
      fail(String((e as Error).message || e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="login" data-tauri-drag-region={drag}>
      <form
        className="account"
        data-tauri-drag-region={drag && "false"}
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        {brand}
        <h1>{titles[mode]}</h1>
        <small className="login-origin">{space.name}</small>
        <label>
          <Mail />
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder={t("邮箱")}
            aria-label={t("邮箱")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {mode !== "login" && (
          <label>
            <ShieldCheck />
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              placeholder={t("6 位验证码")}
              aria-label={t("验证码")}
            />
            <Countdown email={email} purpose={mode} send={send} fail={fail} />
          </label>
        )}
        <label>
          <KeyRound />
          <input
            key={mode}
            name="password"
            type="password"
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
            minLength={mode === "login" ? undefined : 8}
            maxLength={128}
            required
            placeholder={
              mode === "reset" ? t("新密码（至少 8 位）") : t("密码")
            }
            aria-label={t("密码")}
          />
        </label>
        {mode === "register" && agreement && (
          <label className="agree">
            <input name="agree" type="checkbox" required />
            <span>
              {t("我已阅读并同意")}
              {space.terms && (
                <a href={space.terms} target="_blank" rel="noreferrer">
                  {t("用户协议")}
                </a>
              )}
              {space.terms && space.privacy && t("和")}
              {space.privacy && (
                <a href={space.privacy} target="_blank" rel="noreferrer">
                  {t("隐私政策")}
                </a>
              )}
            </span>
          </label>
        )}
        <button className="primary" disabled={busy}>
          {mode === "login"
            ? t("登录")
            : mode === "register"
              ? t("注册")
              : t("重置密码")}
          <ArrowRight />
        </button>
        <div className="account-links">
          {mode === "login" ? (
            <>
              {space.register && (
                <button type="button" onClick={() => go("register")}>
                  {t("注册账号")}
                </button>
              )}
              {space.reset && (
                <button type="button" onClick={() => go("reset")}>
                  {t("忘记密码")}
                </button>
              )}
            </>
          ) : (
            <button type="button" onClick={() => go("login")}>
              {t("返回登录")}
            </button>
          )}
        </div>
        {other && (
          <button type="button" className="account-other" onClick={other}>
            {t("切换空间")}
          </button>
        )}
        <ProxyEntry />
        <div role="status">{notice}</div>
        <div role="alert">{error}</div>
      </form>
    </div>
  );
}

type Request = (
  path: string,
  method?: string,
  body?: string,
) => Promise<Response>;

// Runs an account request, reporting its failure.
function useTask() {
  const [message, say] = useState(""),
    [failed, fail] = useState(false);
  async function run(task: () => Promise<string | void>) {
    say("");
    try {
      const done = await task();
      fail(false);
      if (done) say(done);
    } catch (e) {
      fail(true);
      say((e as Error).message || t("操作失败，请重试"));
    }
  }
  const note = message ? (
    <small className="set-note" role={failed ? "alert" : "status"}>
      {message}
    </small>
  ) : null;
  // Reports a failure from outside a task, such as sending a code.
  const report = (m: string) => {
    fail(true);
    say(m);
  };
  return { run, report, note };
}

// The signed-in account and its space; `children` are the space actions.
export function AccountSummary({
  request,
  space,
  origin,
  children,
}: {
  request: Request;
  space: string;
  origin: string;
  children?: ReactNode;
}) {
  const [email, load] = useState<string>(),
    [failed, fail] = useState(false);
  useEffect(() => {
    request("account")
      .then((r) => r.json())
      .then((info: { email: string }) => load(info.email))
      .catch(() => fail(true));
  }, []);
  return (
    <div className="set-row account-summary">
      <span className="account-avatar" aria-hidden="true">
        {(email || space).slice(0, 1).toUpperCase()}
      </span>
      <div className="set-text">
        <b>{email || (failed ? t("无法读取账号信息") : t("读取中"))}</b>
        <small>
          {space} · {origin.replace(/^https?:\/\//, "")}
        </small>
      </div>
      <div className="set-actions">{children}</div>
    </div>
  );
}

export function PasswordChange({
  request,
  changed,
}: {
  request: Request;
  // Changing the password removes every device, this client included.
  changed?: () => void;
}) {
  const { run, note } = useTask();
  return (
    <Expand title={t("修改密码")} hint={t("修改后其他设备需要重新登录")}>
      <form
        className="account-inline"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = Object.fromEntries(new FormData(form));
          void run(async () => {
            await request("account/password", "POST", JSON.stringify(data));
            form.reset();
            changed?.();
            return t("密码已修改，其他设备需要重新登录");
          });
        }}
      >
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          placeholder={t("当前密码")}
          aria-label={t("当前密码")}
        />
        <input
          name="new"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          placeholder={t("新密码（至少 8 位）")}
          aria-label={t("新密码")}
        />
        <button>{t("确认修改")}</button>
      </form>
      {note}
    </Expand>
  );
}

export function DeleteAccount({
  request,
  send,
  mail,
  deleted,
}: {
  request: Request;
  send: Send;
  // Deleting the account needs an e-mailed code.
  mail: boolean;
  deleted: () => void;
}) {
  const { run, report, note } = useTask();
  if (!mail)
    return (
      <Row
        title={t("注销账号")}
        hint={t("此空间未配置发信，请联系空间管理员注销账号。")}
        className="danger"
      />
    );
  return (
    <Expand
      title={t("注销账号")}
      hint={t("注销后账号和已登记的设备将被删除，无法恢复。")}
      danger
    >
      <form
        className="account-inline"
        onSubmit={(e) => {
          e.preventDefault();
          const code = new FormData(e.currentTarget).get("code");
          void run(async () => {
            await request("account/delete", "POST", JSON.stringify({ code }));
            deleted();
          });
        }}
      >
        <input
          name="code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          required
          placeholder={t("邮件中的 6 位验证码")}
          aria-label={t("注销验证码")}
        />
        <Countdown email="" purpose="delete" send={send} fail={report} />
        <button className="destroy">{t("确认注销")}</button>
      </form>
      {note}
    </Expand>
  );
}
