import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { brand } from "../navigation";

// Official account pages. See docs/decisions/0008-official-accounts.md.
export const terms = "https://anypath.org/terms";
export const privacy = "https://anypath.org/privacy";
export type Send = (
  path: string,
  method: string,
  body: string,
) => Promise<{ status: number; text: string }>;
type Mode = "login" | "register" | "reset";
const titles: Record<Mode, string> = {
  login: "登录 AnyPath",
  register: "注册 AnyPath 账号",
  reset: "重置密码",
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
          return fail("请先填写邮箱");
        wait(true);
        try {
          const r = await send(
            "account/code",
            "POST",
            JSON.stringify({ email, purpose }),
          );
          if (r.status === 204) tick(60);
          else fail(r.text || "验证码发送失败");
        } catch (e) {
          fail(String((e as Error).message || e));
        } finally {
          wait(false);
        }
      }}
    >
      {left > 0 ? `${left} 秒后重发` : "获取验证码"}
    </button>
  );
}

export function AccountForm({
  send,
  done,
  other,
  drag,
}: {
  send: Send;
  done: (email: string) => void;
  other?: () => void;
  drag?: string;
}) {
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
      if (r.status >= 300) return fail(r.text || "操作失败，请重试");
      if (mode === "reset") {
        go("login");
        tell("密码已重置，请用新密码登录");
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
        <label>
          <Mail />
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="邮箱"
            aria-label="邮箱"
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
              placeholder="6 位验证码"
              aria-label="验证码"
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
            placeholder={mode === "reset" ? "新密码（至少 8 位）" : "密码"}
            aria-label="密码"
          />
        </label>
        {mode === "register" && (
          <label className="agree">
            <input name="agree" type="checkbox" required />
            <span>
              我已阅读并同意
              <a href={terms} target="_blank" rel="noreferrer">
                用户协议
              </a>
              和
              <a href={privacy} target="_blank" rel="noreferrer">
                隐私政策
              </a>
            </span>
          </label>
        )}
        <button className="primary" disabled={busy}>
          {mode === "login"
            ? "登录"
            : mode === "register"
              ? "注册"
              : "重置密码"}
          <ArrowRight />
        </button>
        <div className="account-links">
          {mode === "login" ? (
            <>
              <button type="button" onClick={() => go("register")}>
                注册账号
              </button>
              <button type="button" onClick={() => go("reset")}>
                忘记密码
              </button>
            </>
          ) : (
            <button type="button" onClick={() => go("login")}>
              返回登录
            </button>
          )}
        </div>
        {other && (
          <button type="button" className="account-other" onClick={other}>
            使用自建服务器
          </button>
        )}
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="info account-section">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function AccountSettings({
  request,
  send,
  deleted,
  passwordChanged,
}: {
  request: Request;
  send: Send;
  deleted: () => void;
  // Changing the password removes every device, this client included.
  passwordChanged?: () => void;
}) {
  const [info, load] = useState<{ email: string; writeKey: boolean }>(),
    [key, show] = useState(""),
    [message, say] = useState(""),
    [confirming, confirm] = useState(false);
  useEffect(() => {
    request("account")
      .then((r) => r.json())
      .then(load)
      .catch(() => say("无法读取账号信息"));
  }, []);
  async function run(task: () => Promise<void>) {
    say("");
    try {
      await task();
    } catch (e) {
      say((e as Error).message || "操作失败，请重试");
    }
  }
  return (
    <>
      <h2>账号</h2>
      <p>{info ? info.email : "读取中"}</p>
      <Section title="AI 写入密钥">
        <p>授权 AI 向本空间写入看板记录。完整密钥只显示一次。</p>
        {key && (
          <code className="account-key" aria-label="写入密钥">
            {key}
          </code>
        )}
        <button
          onClick={() =>
            run(async () => {
              const r = await request("account/write-key", "POST");
              show(((await r.json()) as { key: string }).key);
              load(info && { ...info, writeKey: true });
            })
          }
        >
          {info?.writeKey ? "重新生成写入密钥" : "生成写入密钥"}
        </button>
      </Section>
      <Section title="修改密码">
        <form
          className="account-inline"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = Object.fromEntries(new FormData(form));
            void run(async () => {
              await request("account/password", "POST", JSON.stringify(data));
              form.reset();
              passwordChanged?.();
              say("密码已修改，其他设备需要重新登录");
            });
          }}
        >
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            placeholder="当前密码"
            aria-label="当前密码"
          />
          <input
            name="new"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            placeholder="新密码（至少 8 位）"
            aria-label="新密码"
          />
          <button>修改密码</button>
        </form>
      </Section>
      <Section title="注销账号">
        <p>注销后账号、看板记录和写入密钥将被删除，无法恢复。</p>
        {confirming ? (
          <form
            className="account-inline"
            onSubmit={(e) => {
              e.preventDefault();
              const code = new FormData(e.currentTarget).get("code");
              void run(async () => {
                await request(
                  "account/delete",
                  "POST",
                  JSON.stringify({ code }),
                );
                deleted();
              });
            }}
          >
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
              placeholder="邮件中的 6 位验证码"
              aria-label="注销验证码"
            />
            <Countdown email="" purpose="delete" send={send} fail={say} />
            <button className="logout">确认注销</button>
          </form>
        ) : (
          <button className="logout" onClick={() => confirm(true)}>
            注销账号
          </button>
        )}
      </Section>
      <div role="alert">{message}</div>
    </>
  );
}
