// Background instances of web plugins (openspec/changes/pomodoro-plugin,
// plugin-background): a hidden frame per plugin with the `background`
// permission, mounted with the space rather than the page, so it keeps
// running while another page is shown or the window sits in the tray.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { nativeHost } from "../native";
import { permit, type Installed } from "../sdk";
import type { Store } from "../modules";
import type { Change } from "../market";
import { storageWriter } from "../runtime";
import { pluginKey, runsInBackground } from "../hotkeys";
import { reportBackground } from "../background";

const WebPanel = lazy(() => import("./panel"));
const retryAfter = 60_000;

export function Backgrounds({
  store,
  save,
  on,
}: {
  store: Store;
  save: Change;
  on: boolean;
}) {
  const running = on ? store.plugins.filter(runsInBackground) : [];
  // Plugins that may have booked notifications here; the rest have theirs
  // cancelled, as do all of them when the space closes.
  const notifying = on
    ? store.plugins
        .filter((p) => nativeHost && permit(p, "notifications"))
        .map(pluginKey)
    : [];
  const booked = useRef(new Set<string>());
  const list = notifying.join(" ");
  useEffect(() => {
    const now = new Set(list ? list.split(" ") : []);
    for (const k of booked.current)
      if (!now.has(k))
        void invoke("notify_clear", { plugin: k }).catch(() => {});
    booked.current = now;
  }, [list]);
  useEffect(
    () => () => {
      for (const k of booked.current)
        void invoke("notify_clear", { plugin: k }).catch(() => {});
    },
    [],
  );
  if (!running.length) return null;
  return (
    <div className="backgrounds" aria-hidden="true">
      {running.map((p) => (
        <Instance
          key={pluginKey(p) + ":" + p.current.manifest.version}
          plugin={p}
          store={store}
          save={save}
        />
      ))}
    </div>
  );
}

// One plugin's instance: stopped on failure, tried again once a minute later.
function Instance({
  plugin,
  store,
  save,
}: {
  plugin: Installed;
  store: Store;
  save: Change;
}) {
  const key = pluginKey(plugin);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed || attempt > 0) return;
    const timer = setTimeout(() => {
      setFailed(false);
      setAttempt(1);
    }, retryAfter);
    return () => clearTimeout(timer);
  }, [failed, attempt]);
  useEffect(() => () => reportBackground(key, undefined), [key]);
  if (failed) return null;
  return (
    <Suspense fallback={null}>
      <WebPanel
        key={attempt}
        plugin={plugin}
        manifest={plugin.current.manifest as never}
        write={storageWriter(plugin, store, save)}
        background
        failed={(error) => {
          reportBackground(key, error);
          setFailed(true);
        }}
      />
    </Suspense>
  );
}
