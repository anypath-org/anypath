import { t } from "../i18n";
// The hotkeys section of a plugin's details (plugin-hotkeys): the current
// key of each action, recording a new one, the default and disabling.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { nativeHost } from "./native";
import type { Installed } from "./sdk";
import {
  hotkeysOf,
  pluginKey,
  recordHotkey,
  setHotkey,
  showHotkey,
  useHotkeyStates,
  type HotkeyState,
} from "./hotkeys";

const notes: Partial<Record<HotkeyState, string>> = {
  busy: t("已被占用"),
  invalid: t("按键无效"),
};

// Takes key presses while on: a usable key, why one is not, or Escape.
type Recorder = {
  key: (key: string) => void;
  problem: (text: string) => void;
  stop: () => void;
};
function useRecorder(on: boolean, to: Recorder) {
  const latest = useRef(to);
  useLayoutEffect(() => {
    latest.current = to;
  });
  useEffect(() => {
    if (!on) return;
    const press = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return latest.current.stop();
      const got = recordHotkey(e);
      if (got instanceof Error) latest.current.problem(got.message);
      else if (got !== undefined) latest.current.key(got);
    };
    addEventListener("keydown", press, true);
    return () => removeEventListener("keydown", press, true);
  }, [on]);
}

export function PluginHotkeys({
  plugin,
  slot,
}: {
  plugin: Installed;
  slot: string;
}) {
  const stateOf = useHotkeyStates();
  const [recording, record] = useState<string>();
  const [problem, setProblem] = useState("");
  const key = pluginKey(plugin);
  const end = () => {
    record(undefined);
    setProblem("");
  };
  useRecorder(!!recording, {
    key: (got) => {
      setHotkey(slot, key, recording!, got);
      end();
    },
    problem: setProblem,
    stop: end,
  });
  const list = hotkeysOf(slot, plugin);
  if (!list.length) return null;
  const unsupported = list.some((h) => stateOf(key, h.id) === "unsupported");
  const editable = nativeHost && !unsupported;
  return (
    <section>
      <h3>{t("快捷键")}</h3>
      {!nativeHost ? (
        <p>{t("快捷键只在电脑上生效。")}</p>
      ) : unsupported ? (
        <p>{t("当前桌面环境不支持全局快捷键，插件的其他功能不受影响。")}</p>
      ) : null}
      <ul className="hotkeys">
        {list.map((h) => {
          const state = stateOf(key, h.id);
          const on = h.key !== null;
          const active = on && recording === h.id;
          const wrong = active ? problem : on && state && notes[state];
          const note =
            wrong || (active ? t("按 Esc 取消") : on ? "" : t("已停用"));
          return (
            <li key={h.id}>
              <div>
                <span>{h.title}</span>
                {note && (
                  <small role={wrong ? "alert" : undefined}>{note}</small>
                )}
              </div>
              {on && !editable && <kbd>{showHotkey(h.key!)}</kbd>}
              {on && editable && h.custom && !active && (
                <button
                  className="reset"
                  aria-label={t("恢复默认 · {0}", h.title)}
                  title={t("恢复默认")}
                  onClick={() => setHotkey(slot, key, h.id, undefined)}
                >
                  <RotateCcw />
                </button>
              )}
              {on && editable && (
                <button
                  className={active ? "key recording" : "key"}
                  aria-label={active ? undefined : t("修改按键 · {0}", h.title)}
                  title={active ? undefined : t("点击修改")}
                  onClick={() => {
                    setProblem("");
                    record(h.id);
                  }}
                >
                  {active ? t("请按下新按键") : showHotkey(h.key!)}
                </button>
              )}
              {editable && (
                <button
                  className="switch"
                  aria-pressed={on}
                  aria-label={
                    on ? t("停用 · {0}", h.title) : t("启用 · {0}", h.title)
                  }
                  onClick={() => {
                    end();
                    setHotkey(slot, key, h.id, on ? null : undefined);
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Records a key for an action shown in the plugin's own page. The page cannot
// see the presses: this element holds the keyboard meanwhile. Losing it, by a
// click elsewhere or another window, ends the recording.
export function HotkeyRecorder({
  problem,
  done,
}: {
  problem: (text: string) => void;
  // The new key if any, and whether the keyboard is still here.
  done: (key: string | undefined, held: boolean) => void;
}) {
  const field = useRef<HTMLSpanElement>(null);
  useEffect(() => field.current?.focus(), []);
  useRecorder(true, {
    key: (key) => done(key, true),
    problem,
    stop: () => done(undefined, true),
  });
  return (
    <span
      ref={field}
      className="hotkey-recorder"
      tabIndex={-1}
      onBlur={() => done(undefined, false)}
    >
      {t("请按下新按键")}
    </span>
  );
}
