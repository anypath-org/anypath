import { lazy, Suspense, Component, type ReactNode } from "react";
import { permit, type Installed } from "./sdk";
import { iconFor, type Store } from "./modules";
import type { Change } from "./market";
const ScriptPanel = lazy(() => import("./script/panel"));
const WebPanel = lazy(() => import("./web/panel"));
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
    return <article>权限已撤销，请在插件中心重新授权。</article>;
  function write(data: string) {
    const limit = m.view === "web" ? 65536 : 16384;
    if (!permit(p, "storage") || data.length > limit) return false;
    return save({
      ...store,
      plugins: store.plugins.map((i) => (i === p ? { ...p, data } : i)),
    });
  }
  // A web view draws its own page; the host title bar already names it.
  if (m.view === "web")
    return (
      <Suspense fallback="正在准备插件…">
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
        <Suspense fallback="正在准备插件…">
          <ScriptPanel plugin={p} manifest={m} write={write} />
        </Suspense>
      )}
    </article>
  );
}

// A plugin rendering failure must leave navigation and recovery controls usable.
export class PluginBoundary extends Component<{
  children: ReactNode;
  manage: () => void;
  recover?: () => boolean;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.recover?.();
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <article>
        <h2>插件暂时无法运行</h2>
        <p>已保留插件配置。可以检查更新，或暂时停用此插件。</p>
        <button onClick={this.props.manage}>打开插件中心</button>
      </article>
    );
  }
}
