import { language, t } from "../../i18n";
import {
  createElement,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  nativePermissions,
  permit,
  type ScriptManifest,
  type Installed,
} from "../sdk";
import type { Input } from "./worker";
import type { Part } from "./view";
import { CapabilityPrompt, type Request } from "./prompt";
import ScriptWorker from "./worker?worker&inline";

type Output = {
  notice?: string;
  parts?: Part[];
  data?: string;
  request?: Request;
  failed?: boolean;
};
type Props = {
  plugin: Installed;
  manifest: ScriptManifest;
  write: (data: string) => boolean;
};

export default function ScriptPanel(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const send = useRef<(message: Input) => void>(() => {});
  const [parts, draw] = useState<Part[]>();
  const [request, ask] = useState<Request>();
  const [error, report] = useState("");
  const [failed, fail] = useState(false);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const { manifest, plugin } = latest.current;
    const worker = new ScriptWorker();
    let timer = 0,
      open = true,
      waiting = false,
      userAction = false;
    function stop() {
      open = false;
      clearTimeout(timer);
      worker.terminate();
    }
    function abort() {
      if (open) {
        stop();
        fail(true);
      }
    }
    worker.onerror = abort;
    worker.onmessageerror = abort;
    worker.onmessage = ({ data: out }: MessageEvent<Output>) => {
      if (!open || !waiting) return;
      clearTimeout(timer);
      waiting = false;
      if (out.failed) return abort();
      const { plugin: p, write } = latest.current;
      if (
        out.request &&
        (!userAction ||
          !Object.hasOwn(nativePermissions, out.request.op) ||
          !permit(p, out.request.op))
      )
        return report(t("未授权的插件操作"));
      if (out.data !== undefined) {
        if (!permit(p, "storage")) return report(t("未授权的插件操作"));
        if (!write(out.data)) return report(t("未能保存插件数据"));
      }
      if (out.parts) draw(out.parts);
      if (out.notice) report(out.notice);
      if (out.request) ask(out.request);
    };
    send.current = (message) => {
      if (!open || waiting) return;
      waiting = true;
      userAction = message.type === "action";
      report("");
      timer = window.setTimeout(abort, message.type === "init" ? 8000 : 1800);
      worker.postMessage(message);
    };
    send.current({
      type: "init",
      language,
      manifest,
      data: permit(plugin, "storage") ? plugin.data : "",
    });
    return stop;
  }, []);
  if (failed) throw Error(t("插件执行失败或超时"));
  function action(action: string) {
    if (request || !root.current) return;
    const fields: Record<string, string> = Object.create(null);
    let size = 0;
    for (const el of root.current.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement
    >("[data-field]")) {
      size += el.value.length;
      if (size > 24576) return report(t("输入内容过长"));
      fields[el.dataset.field!] = el.value;
    }
    send.current({ type: "action", action, fields });
  }
  function render(node: Part, key: number): ReactNode {
    if (typeof node === "string") return node;
    const { style, tag, children, name, placeholder } = node;
    if (tag === "br") return <br key={key} />;
    if (tag === "input" || tag === "textarea") {
      const value =
        node.value ?? children.filter((x) => typeof x === "string").join("");
      return createElement(tag, {
        key: key + ":" + name + ":" + value,
        style,
        "aria-label": placeholder || name,
        "data-field": name,
        autoComplete: "off",
        maxLength: 16384,
        placeholder,
        defaultValue: value,
      });
    }
    if (tag === "button")
      return (
        <button
          key={key}
          style={style}
          type="button"
          onClick={(e) => {
            if (e.isTrusted && node.action) action(node.action);
          }}
        >
          {children.map(render)}
        </button>
      );
    return createElement(tag, { style, key }, children.map(render));
  }
  return (
    <>
      <div className="script-view" ref={root}>
        {parts ? parts.map(render) : t("正在启动插件…")}
      </div>
      {error && <p role="alert">{error}</p>}
      {request && (
        <CapabilityPrompt
          name={props.manifest.name}
          request={request}
          reply={(value) => {
            ask(undefined);
            send.current({ type: "result", value });
          }}
        />
      )}
    </>
  );
}
