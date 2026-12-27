import { t } from "./i18n";
import type { ShortcutBlock } from "./platform/sdk";
import { useEffect, useState } from "react";
import { invoke } from "./platform/invoke";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Overlay } from "./navigation";

type Rule = { from: string; to: string; enabled: boolean };
type Config = { rules: Rule[]; error: string };
const modifiers = ["Ctrl", "Alt", "Win", "Shift"];
const keys = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ...Array.from({ length: 12 }, (_, i) => "F" + (i + 1)),
];

function Chord({
  title,
  value,
  change,
}: {
  title: string;
  value: string;
  change: (v: string) => void;
}) {
  const parts = value.split("+");
  const main = parts.pop()!;
  return (
    <fieldset>
      <legend>{title}</legend>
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
          {keys.map((key) => (
            <option
              key={key}
              disabled={title === t("原快捷键") && key === "F12"}
            >
              {key}
            </option>
          ))}
        </select>
      </div>
    </fieldset>
  );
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
  const error =
    !rule.from.includes("+") || !rule.to.includes("+")
      ? t("每组组合键至少选择一个修饰键")
      : rule.from === rule.to
        ? t("原快捷键和目标快捷键不能相同")
        : "";
  return (
    <Overlay close={close}>
      <div className="chord-editor">
        <h2>{initial ? t("编辑映射") : t("添加映射")}</h2>
        <Chord
          title={t("原快捷键")}
          value={rule.from}
          change={(from) => set({ ...rule, from })}
        />
        <Chord
          title={t("目标快捷键")}
          value={rule.to}
          change={(to) => set({ ...rule, to })}
        />
        <small>
          {error || t("选择修饰键和主键，确定后点击「保存映射」。")}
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
