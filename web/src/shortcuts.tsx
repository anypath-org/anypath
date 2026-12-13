import type { ShortcutBlock } from "./platform/sdk";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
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
          aria-label={title + "主键"}
          value={main}
          onChange={(e) => change([...parts, e.target.value].join("+"))}
        >
          {keys.map((key) => (
            <option key={key} disabled={title === "原快捷键" && key === "F12"}>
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
      ? "每组组合键至少选择一个修饰键"
      : rule.from === rule.to
        ? "原快捷键和目标快捷键不能相同"
        : "";
  return (
    <Overlay close={close}>
      <div className="chord-editor">
        <h2>{initial ? "编辑映射" : "添加映射"}</h2>
        <Chord
          title="原快捷键"
          value={rule.from}
          change={(from) => set({ ...rule, from })}
        />
        <Chord
          title="目标快捷键"
          value={rule.to}
          change={(to) => set({ ...rule, to })}
        />
        <small>{error || "选择修饰键和主键，确定后在设置页保存。"}</small>
        <div className="chord-buttons">
          <button onClick={close}>取消</button>
          <button
            className="apply"
            disabled={!!error}
            onClick={() => apply(rule)}
          >
            确定
          </button>
        </div>
      </div>
    </Overlay>
  );
}

export function Shortcuts({
  preset,
  name,
}: {
  preset: ShortcutBlock;
  name: string;
}) {
  const [rules, setRules] = useState<Rule[]>();
  const [saved, setSaved] = useState<Rule[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, edit] = useState<number>();
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    invoke<Config>("read_shortcuts")
      .then((config) => {
        setRules(config.rules);
        setSaved(config.rules);
        setMessage(config.error);
      })
      .catch(() => {
        /* Older clients lack the native shortcut service. */
      });
  }, []);
  if (!rules) return null;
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
      setMessage("已保存到本机");
    } catch (e) {
      setMessage(typeof e === "string" ? e : "保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="info shortcuts">
      <header>
        <h2>{name}</h2>
        <button
          disabled={busy || rules.length >= 32}
          onClick={() => edit(rules.length)}
        >
          <Plus />
          添加映射
        </button>
      </header>
      <small>仅在本机运行 AnyPath 时全局生效。松开原快捷键后触发。</small>
      {rules.map((rule, i) => (
        <div className="binding" key={i}>
          <div className="key-pair">
            <kbd>{rule.from}</kbd>
            <ArrowRight />
            <kbd>{rule.to}</kbd>
          </div>
          <div className="key-actions">
            <button
              aria-label="编辑映射"
              title="编辑映射"
              disabled={busy}
              onClick={() => edit(i)}
            >
              <Pencil />
            </button>
            <button
              aria-label="删除映射"
              title="删除映射"
              disabled={busy}
              onClick={() => change(rules.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </button>
            <button
              role="switch"
              aria-label={"启用 " + rule.from + " 到 " + rule.to}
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
            {busy ? "请在 Windows 窗口确认" : message || "更改尚未保存"}
          </small>
          {dirty && (
            <div className="chord-buttons">
              <button disabled={busy} onClick={() => change(saved)}>
                撤销
              </button>
              <button disabled={busy} className="apply" onClick={save}>
                保存映射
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
    </div>
  );
}
