import { t } from "../i18n";
import {
  lazy,
  Suspense,
  Component,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { permit, type Installed, type NativeManifest } from "./sdk";
import { iconFor, type Store } from "./modules";
import type { Change } from "./market";
import { nativeText, runsHere, useNativeStates } from "./native";
const ScriptPanel = lazy(() => import("./script/panel"));
const WebPanel = lazy(() => import("./web/panel"));
// Saves a plugin's private data on this device.
export function storageWriter(p: Installed, store: Store, save: Change) {
  const m = p.current.manifest;
  return (data: string) => {
    const limit = m.view === "web" || m.view === "native" ? 65536 : 16384;
    if (!permit(p, "storage") || data.length > limit) return false;
    return save({
      ...store,
      plugins: store.plugins.map((i) => (i === p ? { ...p, data } : i)),
    });
  };
}
export function Extension({
  plugin: p,
  store,
  save,
}: {
  plugin: Installed;
  store: Store;
  save: Change;
}) {
  const m = p.current.manifest,
    Icon = iconFor(m);
  if (!p.enabled) return null;
  if (!m.permissions.every((k) => permit(p, k)))
    return <article>{t("权限已撤销，请在插件中心重新授权。")}</article>;
  const write = storageWriter(p, store, save);
  // A web view draws its own page; the host title bar already names it.
  // A native plugin's page is its settings view.
  if (m.view === "native")
    return <NativePage plugin={p} manifest={m} write={write} />;
  if (m.view === "web")
    return (
      <Suspense fallback={t("正在准备插件…")}>
        <WebPanel plugin={p} manifest={m} write={write} />
      </Suspense>
    );
  return (
    <article className="extension">
      <h2>
        <Icon />
        {m.name}
      </h2>
      <p>{m.description}</p>
      {m.view === "script" && (
        <Suspense fallback={t("正在准备插件…")}>
          <ScriptPanel plugin={p} manifest={m} write={write} />
        </Suspense>
      )}
    </article>
  );
}

const megabytes = (n: number) => (n / 1048576).toFixed(2) + " MB";

// The page of a native plugin. Its program may still be on the way: the page
// waits for the first start and then stays, also while the program restarts.
function NativePage({
  plugin: p,
  manifest: m,
  write,
}: {
  plugin: Installed;
  manifest: NativeManifest;
  write: (data: string) => boolean;
}) {
  const state = useNativeStates()?.find((s) => s.id === m.id);
  const [open, enter] = useState(!runsHere(m));
  const settled = state?.state === "running" || state?.state === "failed";
  useEffect(() => {
    if (open) return;
    if (settled) return enter(true);
    // A device program that reports nothing does not hold the page back.
    if (state) return;
    const timer = setTimeout(() => enter(true), 1000);
    return () => clearTimeout(timer);
  }, [open, settled, !state]);
  if (!open && !settled) {
    if (!state) return <p>{t("正在准备插件…")}</p>;
    const { received = 0, size, error } = state;
    return (
      <div className="plugin-wait">
        <p role="status">{t("{0}插件程序", nativeText[state.state])}</p>
        {state.state === "downloading" && !!size && (
          <>
            <progress aria-label={t("下载进度")} value={received} max={size} />
            <small>
              {megabytes(received)} / {megabytes(size)}
            </small>
          </>
        )}
        {error && (
          <small role="alert">
            {state.state === "downloading" && t("下载中断，正在重试：")}
            {error}
          </small>
        )}
      </div>
    );
  }
  return (
    <Suspense fallback={t("正在准备插件…")}>
      {state && state.state !== "running" && (
        <p role={state.state === "failed" ? "alert" : "status"}>
          {t(
            "插件程序{0}{1}",
            nativeText[state.state],
            state.error ? t("：{0}", state.error) : "",
          )}
        </p>
      )}
      <WebPanel plugin={p} manifest={m} write={write} />
    </Suspense>
  );
}

// A plugin rendering failure must leave navigation and recovery controls usable.
export class PluginBoundary extends Component<{
  children: ReactNode;
  manage: () => void;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <article>
        <h2>{t("插件暂时无法运行")}</h2>
        <p>{t("已保留插件配置。可以检查更新，或暂时停用此插件。")}</p>
        <button onClick={this.props.manage}>{t("打开插件中心")}</button>
      </article>
    );
  }
}
