import { lazy, Suspense, Component, type ReactNode, useState } from "react";
import { calculatorBytes, permit, type Installed } from "./sdk";
import { iconFor, type Store } from "./modules";
import type { Change } from "./market";
const ScriptPanel = lazy(() => import("./script/panel"));
function Calculator({ source }: { source: string }) {
  const [a, setA] = useState(2),
    [b, setB] = useState(3);
  const [run] = useState(
    () =>
      new WebAssembly.Instance(new WebAssembly.Module(calculatorBytes(source)!))
        .exports.run as (a: number, b: number) => number,
  );
  return (
    <div className="choices">
      <label>
        <input
          type="number"
          aria-label="参数一"
          value={a}
          onChange={(e) => setA(Number(e.target.value))}
        />
      </label>
      <label>
        <input
          type="number"
          aria-label="参数二"
          value={b}
          onChange={(e) => setB(Number(e.target.value))}
        />
      </label>
      <output>{run(a, b)}</output>
    </div>
  );
}
export function Extension({
  plugin: p,
  store,
  save,
  records,
  tasks,
}: {
  plugin: Installed;
  store: Store;
  save: Change;
  records?: number;
  tasks?: number;
}) {
  const m = p.current.manifest,
    Icon = iconFor(m);
  if (!p.enabled) return null;
  if (!m.permissions.every((k) => permit(p, k)))
    return <article>权限已撤销，请在插件中心重新授权。</article>;
  function write(data: string) {
    if (!permit(p, "storage") || data.length > 16384) return false;
    return save({
      ...store,
      plugins: store.plugins.map((i) => (i === p ? { ...p, data } : i)),
    });
  }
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
      {m.view === "note" && (
        <textarea
          aria-label="笔记内容"
          placeholder="在这里写点什么…"
          maxLength={16384}
          value={p.data}
          onChange={(e) => write(e.target.value)}
        />
      )}
      {m.view === "counter" && (
        <div className="plugin-actions">
          <button onClick={() => write(String(Number(p.data) - 1))}>
            减一
          </button>
          <output>{p.data || 0}</output>
          <button onClick={() => write(String(Number(p.data) + 1))}>
            加一
          </button>
        </div>
      )}
      {m.view === "records" && (
        <b>{records === undefined ? "数据看板已停用" : records + " 条记录"}</b>
      )}
      {m.view === "device" && (
        <b>
          {tasks === undefined
            ? "设备未连接"
            : "设备在线 · " + tasks + " 个任务"}
        </b>
      )}
      {m.view === "calculator" && <Calculator source={m.wasm!} />}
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
