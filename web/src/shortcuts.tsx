import { t } from "./i18n";
import type { ShortcutBlock } from "./platform/sdk";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "./platform/invoke";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Overlay } from "./navigation";

type Rule = { from: string; to: string; enabled: boolean };
type Config = { rules: Rule[]; error: string };
const modifiers = ["Ctrl", "Alt", "Win", "Shift"];
// Main keys and their Windows key codes, the same as in shortcut_rules.rs.
const keys: Record<string, number> = Object.fromEntries([
  ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].map((k) => [
    k,
    k.charCodeAt(0),
  ]),
  ...Array.from({ length: 12 }, (_, i) => ["F" + (i + 1), 112 + i]),
  ...Object.entries({
    Space: 32,
    Tab: 9,
    Enter: 13,
    Esc: 27,
    Backspace: 8,
    Delete: 46,
    Insert: 45,
    Home: 36,
    End: 35,
    PageUp: 33,
    PageDown: 34,
    Up: 38,
    Down: 40,
    Left: 37,
    Right: 39,
    PrintScreen: 44,
    "`": 192,
    "-": 189,
    "=": 187,
    "[": 219,
    "]": 221,
    "\\": 220,
    ";": 186,
    "'": 222,
    ",": 188,
    ".": 190,
    "/": 191,
  }),
]);
const names = Object.keys(keys);

// The keys the page sees. PrintScreen only shows up when released. Undefined
// while only modifiers are down, empty for a key that cannot be used.
function pressed(e: KeyboardEvent) {
  const code = e.keyCode;
  if (e.type === "keyup" && code !== 44) return;
  if ([16, 17, 18, 91, 92].includes(code)) return;
  const main = names.find((k) => keys[k] === code);
  const held = [e.ctrlKey, e.altKey, e.metaKey, e.shiftKey];
  return main ? [...modifiers.filter((_, i) => held[i]), main].join("+") : "";
}

// Takes the next key press until it gets one, Escape or the loss of focus.
// Keys of a mapping that is on never reach the page; the shell reports them.
function useRecording(
  on: boolean,
  done: (keys?: string) => void,
  problem: (text: string) => void,
) {
  const latest = useRef({ done, problem });
  useLayoutEffect(() => {
    latest.current = { done, problem };
  });
  useEffect(() => {
    if (!on) return;
    let win = false;
    const press = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      win = e.metaKey;
      const got = pressed(e);
      if (got === "Esc") latest.current.done();
      else if (got) latest.current.done(got);
      else if (got === "")
        latest.current.problem(t("不支持这个键，请换一个。"));
    };
    const leave = () => {
      if (win)
        latest.current.problem(t("系统占用了这组按键，请点「手动选择」设置。"));
      latest.current.done();
    };
    addEventListener("keydown", press, true);
    addEventListener("keyup", press, true);
    addEventListener("blur", leave);
    void invoke("record_shortcuts", { on: true }).catch(() => {});
    const heard = listen<string>("shortcut-recorded", (e) =>
      latest.current.done(e.payload),
    ).catch(() => undefined);
    return () => {
      removeEventListener("keydown", press, true);
      removeEventListener("keyup", press, true);
      removeEventListener("blur", leave);
      void invoke("record_shortcuts", { on: false }).catch(() => {});
      void heard.then((stop) => stop?.());
    };
  }, [on]);
}

function Chord({
  title,
  source,
  value,
  change,
}: {
  title: string;
  source?: boolean;
  value: string;
  change: (v: string) => void;
}) {
  const [recording, record] = useState(false);
  const [manual, choose] = useState(false);
  const [problem, setProblem] = useState("");
  useRecording(
    recording,
    (got) => {
      record(false);
      if (!got) return;
      setProblem("");
      change(got);
    },
    setProblem,
  );
  const parts = value.split("+");
  const main = parts.pop()!;
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="chord-input">
        <button
          className={recording ? "chord-key recording" : "chord-key"}
          aria-label={
            recording ? undefined : t("录入{0}，当前 {1}", title, value)
          }
          onClick={() => {
            setProblem("");
            record(!recording);
          }}
          onBlur={() => record(false)}
        >
          {recording ? t("请按下按键，Esc 取消") : value}
        </button>
        <button
          aria-label={t("手动选择{0}", title)}
          aria-expanded={manual}
          onClick={() => choose(!manual)}
        >
          {t("手动选择")}
        </button>
      </div>
      {manual && (
        <div className="chord-input">
          {modifiers.map((key) => (
            <button
              key={key}
              aria-pressed={parts.includes(key)}
              onClick={() => {
                const next = modifiers.filter((k) =>
                  k === key ? !parts.includes(k) : parts.includes(k),
                );
                change([...next, main].join("+"));
              }}
            >
              {key}
            </button>
          ))}
          <select
            aria-label={t("{0}主键", title)}
            value={main}
            onChange={(e) => change([...parts, e.target.value].join("+"))}
          >
            {names.map((key) => (
              <option key={key} disabled={source && key === "F12"}>
                {key}
              </option>
            ))}
          </select>
        </div>
      )}
      {problem && <small role="alert">{problem}</small>}
    </fieldset>
  );
}

// The same rules as in shortcut_rules.rs, told before saving.
function fault({ from, to }: Rule) {
  const reserved = (keys: string) => /^Ctrl\+Alt\+.*Delete$/.test(keys);
  if (/(^|\+)F12$/.test(from)) return t("F12 不能用作原快捷键");
  if (!from.includes("+") && !/^(F\d+|PrintScreen)$/.test(from))
    return t("原快捷键须包含修饰键，或使用 F1–F11、PrintScreen");
  if (reserved(from) || reserved(to)) return t("Ctrl+Alt+Delete 由系统保留");
  return from === to ? t("原快捷键和目标快捷键不能相同") : "";
}

function Editor({
  preset,
  initial,
  close,
  apply,
}: {
  preset: ShortcutBlock;
  initial?: Rule;
  close: () => void;
  apply: (r: Rule) => void;
}) {
  const [rule, set] = useState<Rule>(
    initial ?? { from: preset.from, to: preset.to, enabled: true },
  );
  const error = fault(rule);
  return (
    <Overlay close={close}>
      <div className="chord-editor">
        <h2>{initial ? t("编辑映射") : t("添加映射")}</h2>
        <Chord
          title={t("原快捷键")}
          source
          value={rule.from}
          change={(from) => set({ ...rule, from })}
        />
        <Chord
          title={t("目标快捷键")}
          value={rule.to}
          change={(to) => set({ ...rule, to })}
        />
        <small role={error ? "alert" : undefined}>
          {error || t("点按键后直接在键盘上按下，确定后点击「保存映射」。")}
        </small>
        <div className="chord-buttons">
          <button onClick={close}>{t("取消")}</button>
          <button
            className="apply"
            disabled={!!error}
            onClick={() => apply(rule)}
          >
            {t("确定")}
          </button>
        </div>
      </div>
    </Overlay>
  );
}

export function Shortcuts({ preset }: { preset: ShortcutBlock }) {
  const [rules, setRules] = useState<Rule[]>();
  const [saved, setSaved] = useState<Rule[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState<number>();
  useEffect(() => {
    invoke<Config>("read_shortcuts")
      .then((config) => {
        setRules(config.rules);
        setSaved(config.rules);
        setMessage(config.error);
      })
      .catch(() => {
        setMessage(t("无法读取本机快捷键，请重新打开面板或更新客户端。"));
      });
  }, []);
  if (!rules)
    return (
      <article role="status">{message || t("正在读取本机快捷键…")}</article>
    );
  const dirty = JSON.stringify(saved) !== JSON.stringify(rules);
  function change(next: Rule[]) {
    setRules(next);
    setMessage("");
  }
  async function save() {
    setBusy(true);
    setMessage("");
    try {
      await invoke("save_shortcuts", { rules });
      setSaved(rules!);
      setMessage(t("已保存到本机"));
    } catch (e) {
      setMessage(typeof e === "string" ? e : t("保存失败，请重试"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="shortcuts">
      <header>
        <h2>{t("全局快捷键")}</h2>
        <button
          disabled={busy || rules.length >= 32}
          onClick={() => edit(rules.length)}
        >
          <Plus />
          {t("添加映射")}
        </button>
      </header>
      <small>
        {t("仅在本机运行 AnyPath 时全局生效。松开原快捷键后触发。")}
      </small>
      {!rules.length && (
        <p>{t("暂无映射，点击「添加映射」创建第一组快捷键。")}</p>
      )}
      {rules.map((rule, i) => (
        <div className="binding" key={i}>
          <div className="key-pair">
            <kbd>{rule.from}</kbd>
            <ArrowRight />
            <kbd>{rule.to}</kbd>
          </div>
          <div className="key-actions">
            <button
              aria-label={t("编辑映射")}
              title={t("编辑映射")}
              disabled={busy}
              onClick={() => edit(i)}
            >
              <Pencil />
            </button>
            <button
              aria-label={t("删除映射")}
              title={t("删除映射")}
              disabled={busy}
              onClick={() => change(rules.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </button>
            <button
              role="switch"
              aria-label={t("启用 {0} 到 {1}", rule.from, rule.to)}
              aria-checked={rule.enabled}
              disabled={busy}
              onClick={() =>
                change(
                  rules.map((r, j) =>
                    i === j ? { ...r, enabled: !r.enabled } : r,
                  ),
                )
              }
            >
              <span />
            </button>
          </div>
        </div>
      ))}
      {(dirty || message) && (
        <div className="chord-footer">
          <small role="status">
            {busy ? t("请在 Windows 窗口确认") : message || t("更改尚未保存")}
          </small>
          {dirty && (
            <div className="chord-buttons">
              <button disabled={busy} onClick={() => change(saved)}>
                {t("撤销")}
              </button>
              <button disabled={busy} className="apply" onClick={save}>
                {t("保存映射")}
              </button>
            </div>
          )}
        </div>
      )}
      {editing !== undefined && (
        <Editor
          preset={preset}
          initial={rules[editing]}
          close={() => edit(undefined)}
          apply={(rule) => {
            const next = [...rules];
            next[editing] = rule;
            change(next);
            edit(undefined);
          }}
        />
      )}
    </article>
  );
}
