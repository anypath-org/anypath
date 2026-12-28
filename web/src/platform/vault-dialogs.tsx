import { said, t } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { invoke } from "./invoke";
import { Overlay } from "../navigation";
import {
  adoptKey,
  enterKey,
  keyState,
  newKey,
  openBackup,
  saveBackup,
  syncKeyText,
  type KeyState,
} from "./vault";
import type { SyncSpace } from "./sync";

const reason = (e: unknown) =>
  e instanceof Error ? said(e.message) : t("操作失败");

// The account's sync key: made, typed in or shown. Opened by a plugin that
// wants to sync, or from the settings.
export function SyncKeyDialog({
  space,
  scope,
  plugin,
  start,
  close,
}: {
  space: SyncSpace;
  scope: string;
  // Name of the plugin that asked; it goes on once the key is there.
  plugin?: string;
  start: KeyState;
  close: (ready: boolean) => void;
}) {
  const [state, go] = useState<KeyState>(start),
    [replacing, replace] = useState(false),
    [shown, show] = useState(""),
    [typed, type] = useState(""),
    [note, tell] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const ready = useRef(start.step === "ready");
  async function run(f: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail("");
    tell("");
    try {
      await f();
    } catch (e) {
      fail(reason(e));
    } finally {
      wait(false);
    }
  }
  const settle = (next: KeyState) => {
    replace(false);
    if (next.step === "ready") {
      ready.current = true;
      if (plugin) return close(true);
    }
    go(next);
  };
  useEffect(() => {
    if (state.step === "ready" && !plugin)
      void run(async () => show((await syncKeyText(scope)) ?? ""));
  }, [state]);
  const key = state.step === "new" ? state.key : shown;
  const enter = () =>
    void run(async () => {
      if (state.step !== "enter") return;
      await enterKey(scope, typed, state.mark);
      settle({ step: "ready", revision: state.revision });
    });
  const copy = () =>
    void run(async () => {
      await invoke("plugin:clipboard-manager|write_text", { text: key });
      tell(t("已复制"));
    });
  return (
    <Overlay
      close={() => close(ready.current)}
      label={t("同步密钥")}
      className="secret-dialog"
    >
      <h2>{t("同步密钥")}</h2>
      {replacing ? (
        <>
          <p>
            {state.step === "enter"
              ? t(
                  "只有所有设备上都找不到原来的密钥时才需要重新设置。空间服务器上已加密的数据将打不开，只能用各设备本机的内容重新上传；其他设备要输入新密钥。",
                )
              : t(
                  "密钥可能被别人看到时再更换。其他设备要输入新密钥才能继续同步；各插件下次在这台设备上打开时，会用新密钥重新加密它的数据。",
                )}
          </p>
          <footer>
            <button disabled={busy} onClick={() => replace(false)}>
              {t("返回")}
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => settle(await newKey(state.revision)))
              }
            >
              {t("生成新密钥")}
            </button>
          </footer>
        </>
      ) : state.step === "enter" ? (
        <>
          <p>
            {plugin &&
              t("「{0}」用它在本机加密后再同步，服务器只有密文。", plugin)}
            {t(
              "这个账号已有同步密钥。在已设置的设备上打开「设置 → 同步密钥」查看，输入一次后所有插件都能用。",
            )}
          </p>
          <input
            aria-label={t("输入同步密钥")}
            className="secret-key"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={typed}
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) enter();
            }}
          />
          {error && <p role="alert">{error}</p>}
          <footer>
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                fail("");
                replace(true);
              }}
            >
              {t("密钥丢了")}
            </button>
            <button
              className="primary"
              disabled={busy || !typed.trim()}
              onClick={enter}
            >
              {t("确认")}
            </button>
          </footer>
        </>
      ) : (
        <>
          <p>
            {state.step === "new"
              ? t(
                  "请现在抄下来或存到安全的地方。每台新设备输入一次，之后这个账号的所有插件都能加密同步。",
                )
              : t("在其他设备登录同一账号后输入一次，所有插件共用。")}
          </p>
          <div className="secret-key">{key || "…"}</div>
          <p>
            {t(
              "AnyPath 不会上传它，也无法帮你找回。拿到它并能登录你账号的人，可以读到这些加密的数据。",
            )}
          </p>
          {error && <p role="alert">{error}</p>}
          <footer>
            {state.step === "ready" && (
              <button
                className="link"
                disabled={busy}
                onClick={() => replace(true)}
              >
                {t("更换密钥")}
              </button>
            )}
            <button disabled={busy || !key} onClick={copy}>
              {note ? <Check /> : <Copy />}
              {note || t("复制")}
            </button>
            {state.step === "new" ? (
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const next = await adoptKey(space, scope, state);
                    settle(next);
                    if (next.step === "enter")
                      fail(t("另一台设备刚刚设置了同步密钥，请输入它"));
                  })
                }
              >
                {t("我记好了，启用")}
              </button>
            ) : (
              <button className="primary" onClick={() => close(true)}>
                {t("完成")}
              </button>
            )}
          </footer>
        </>
      )}
      {replacing && error && <p role="alert">{error}</p>}
    </Overlay>
  );
}

// The settings row: finds out where the key stands before it opens.
export function SyncKeyRow({
  space,
  scope,
}: {
  space: SyncSpace;
  scope: string;
}) {
  const [state, open] = useState<KeyState>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <div className="set-row">
      <div className="set-text">
        <b>{t("同步密钥")}</b>
        <small role={error ? "alert" : undefined}>
          {error || t("加密插件的同步数据，每台设备输入一次")}
        </small>
      </div>
      <button
        disabled={busy}
        onClick={async () => {
          wait(true);
          fail("");
          try {
            open(await keyState(space, scope));
          } catch (e) {
            fail(reason(e));
          }
          wait(false);
        }}
      >
        {t("查看或设置")}
      </button>
      {state && (
        <SyncKeyDialog
          space={space}
          scope={scope}
          start={state}
          close={() => open(undefined)}
        />
      )}
    </div>
  );
}

// Encrypted backups. The password stays here; the plugin gets the text only.
export function BackupDialog({
  name,
  plugin,
  text,
  close,
}: {
  name: string;
  plugin: string;
  // What to save; without it a backup is opened.
  text?: string;
  close: (result: string | null) => void;
}) {
  const saving = text !== undefined;
  const [file, choose] = useState<File>(),
    [password, set] = useState(""),
    [again, repeat] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const title = saving ? t("导出加密备份") : t("从备份恢复");
  async function go() {
    if (busy) return;
    fail("");
    if (saving && password.length < 8) return fail(t("密码至少 8 个字符"));
    if (saving && password !== again) return fail(t("两次输入的密码不一致"));
    if (!saving && !file) return fail(t("请选择备份文件"));
    wait(true);
    try {
      if (saving) {
        const d = new Date();
        const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
          .map((n) => String(n).padStart(2, "0"))
          .join("-");
        const saved = await saveBackup(
          plugin,
          text,
          password,
          `${name}-${day}.anypath-backup`,
        );
        // Cancelled in the system's dialog: stay here.
        if (saved !== null) return close(saved);
      } else {
        if (file!.size > 2 * 1024 * 1024) throw Error("备份文件过大");
        return close(await openBackup(plugin, await file!.text(), password));
      }
    } catch (e) {
      fail(reason(e));
    }
    wait(false);
  }
  const enter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) void go();
  };
  return (
    <Overlay
      close={() => {
        if (!busy) close(null);
      }}
      label={title}
      className="secret-dialog"
    >
      <h2>
        {title} · {name}
      </h2>
      <p>
        {saving
          ? t("文件用下面的密码加密，与同步密钥无关。忘了密码就打不开。")
          : t("选择从 AnyPath 导出的加密备份，并输入导出时设的密码。")}
      </p>
      {!saving && (
        <label className="import-package">
          {file?.name ?? t("选择备份文件")}
          <input
            type="file"
            aria-label={t("选择备份文件")}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              fail("");
            }}
          />
        </label>
      )}
      <input
        type="password"
        aria-label={t("备份密码")}
        placeholder={saving ? t("备份密码，至少 8 个字符") : t("备份密码")}
        autoComplete="off"
        value={password}
        onChange={(e) => set(e.target.value)}
        onKeyDown={enter}
      />
      {saving && (
        <input
          type="password"
          aria-label={t("再输入一次")}
          placeholder={t("再输入一次")}
          autoComplete="off"
          value={again}
          onChange={(e) => repeat(e.target.value)}
          onKeyDown={enter}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} onClick={() => close(null)}>
          {t("取消")}
        </button>
        <button className="primary" disabled={busy} onClick={() => void go()}>
          {busy ? t("处理中…") : saving ? t("导出") : t("恢复")}
        </button>
      </footer>
    </Overlay>
  );
}
