import { t } from "../i18n";
// The hotkeys section of a plugin's details (plugin-hotkeys): the current
// key of each action, recording a new one, the default and disabling.
import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Overlay } from "../navigation";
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

export function PluginHotkeys({
  plugin,
  slot,
  start,
  heading = true,
}: {
  plugin: Installed;
  slot: string;
  heading?: boolean;
  // Records a key for this action right away.
  start?: string;
}) {
  const stateOf = useHotkeyStates();
  const [recording, record] = useState(start);
  const [problem, setProblem] = useState("");
  const key = pluginKey(plugin);
  // Takes the next key press for the action being recorded; Escape stops.
  useEffect(() => {
    if (!recording) return;
    const press = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        record(undefined);
        setProblem("");
        return;
      }
      const got = recordHotkey(e);
      if (got === undefined) return;
      if (got instanceof Error) return setProblem(got.message);
      setHotkey(slot, key, recording, got);
      record(undefined);
      setProblem("");
    };
    addEventListener("keydown", press, true);
    return () => removeEventListener("keydown", press, true);
  }, [recording, slot, key]);
  const list = hotkeysOf(slot, plugin);
  if (!list.length) return null;
  const unsupported = list.some((h) => stateOf(key, h.id) === "unsupported");
  const editable = nativeHost && !unsupported;
  return (
    <section>
      {heading && <h3>{t("快捷键")}</h3>}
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
                    record(undefined);
                    setProblem("");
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

// The same settings, opened from the plugin's own page.
export function HotkeyEditor({
  plugin,
  slot,
  start,
  close,
}: {
  plugin: Installed;
  slot: string;
  start?: string;
  close: () => void;
}) {
  const title = t("{0}的快捷键", plugin.current.manifest.name);
  return (
    <Overlay close={close} label={title} className="hotkey-editor">
      <h2>{title}</h2>
      <PluginHotkeys
        plugin={plugin}
        slot={slot}
        start={start}
        heading={false}
      />
    </Overlay>
  );
}
