import { t } from "../i18n";
// The hotkeys section of a plugin's details (plugin-hotkeys): the current
// key of each action, recording a new one, the default and disabling.
import { useEffect, useState } from "react";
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
}: {
  plugin: Installed;
  slot: string;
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
  return (
    <section>
      <h3>{t("快捷键")}</h3>
      {!nativeHost ? (
        <p>{t("快捷键只在电脑上生效。")}</p>
      ) : unsupported ? (
        <p>{t("当前桌面环境不支持全局快捷键，插件的其他功能不受影响。")}</p>
      ) : null}
      {list.map((h) => {
        const state = stateOf(key, h.id);
        const text =
          h.key === null
            ? t("{0} · 已停用", h.title)
            : recording === h.id
              ? t("{0} · 请按下新按键，Esc 取消", h.title)
              : [h.title, showHotkey(h.key), state && notes[state]]
                  .filter(Boolean)
                  .join(" · ");
        return (
          <div className="plugin-fact hotkey" key={h.id}>
            <span>{text}</span>
            {nativeHost && !unsupported && (
              <span className="hotkey-actions">
                {h.key !== null && (
                  <button
                    aria-label={t("修改按键 · {0}", h.title)}
                    onClick={() => {
                      setProblem("");
                      record(h.id);
                    }}
                  >
                    {t("修改")}
                  </button>
                )}
                {h.custom && h.key !== null && (
                  <button
                    aria-label={t("恢复默认 · {0}", h.title)}
                    onClick={() => setHotkey(slot, key, h.id, undefined)}
                  >
                    {t("恢复默认")}
                  </button>
                )}
                <button
                  aria-label={
                    h.key === null
                      ? t("启用 · {0}", h.title)
                      : t("停用 · {0}", h.title)
                  }
                  onClick={() =>
                    setHotkey(
                      slot,
                      key,
                      h.id,
                      h.key === null ? undefined : null,
                    )
                  }
                >
                  {h.key === null ? t("启用") : t("停用")}
                </button>
              </span>
            )}
          </div>
        );
      })}
      {problem && <small role="alert">{problem}</small>}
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
  const { name } = plugin.current.manifest;
  return (
    <Overlay
      close={close}
      label={t("{0}的快捷键", name)}
      className="hotkey-editor"
    >
      <h2>{name}</h2>
      <PluginHotkeys plugin={plugin} slot={slot} start={start} />
      <footer>
        <button className="primary" onClick={close}>
          {t("完成")}
        </button>
      </footer>
    </Overlay>
  );
}
