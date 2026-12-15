import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  nativePermissions,
  permit,
  type Installed,
  type NativeOperation,
  type WebManifest,
} from "../sdk";
import { CapabilityPrompt, type Request } from "../script/prompt";
import { bridge } from "./bridge";
import { prepare } from "./document";
import { isolated } from "./probe";

type Props = {
  plugin: Installed;
  manifest: WebManifest;
  write: (data: string) => boolean;
};
type Call = { id: number; op: string; value: string };
const dark = matchMedia("(prefers-color-scheme: dark)");
// Plugins get the theme in effect, never "system".
// Host colours as resolved values, so a plugin can match the page around it.
const tokens = {
  bg: "--bg",
  paper: "--paper",
  soft: "--soft",
  text: "--text",
  muted: "--muted",
  line: "--line",
  accent: "--accent",
  "on-accent": "--on-accent",
  wash: "--wash",
} as const;
function palette() {
  const probe = document.createElement("i");
  probe.hidden = true;
  document.body.append(probe);
  const colors: Record<string, string> = {};
  for (const [name, variable] of Object.entries(tokens)) {
    probe.style.color = `var(${variable})`;
    colors[name] = getComputedStyle(probe).color;
  }
  probe.remove();
  return colors;
}
const theme = () => {
  const chosen = document.documentElement.dataset.theme;
  return chosen === "dark" || chosen === "light"
    ? chosen
    : dark.matches
      ? "dark"
      : "light";
};

// The plugin's own document in a sandboxed frame. The frame has an opaque
// origin: no host page, storage, cookies or native commands. It reaches the
// host only through the port handed over below.
export default function WebPanel(props: Props) {
  const latest = useRef(props);
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | undefined>(undefined);
  const asked = useRef<number | undefined>(undefined);
  const [doc, load] = useState<string>();
  const [error, stop] = useState("");
  const [request, ask] = useState<Request>();
  useLayoutEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    let open = true;
    isolated()
      .then((ok) => {
        if (!ok) throw Error("当前系统无法安全运行此类插件");
        return prepare(latest.current.manifest.html, bridge);
      })
      .then(
        (text) => open && load(text),
        (e) => open && stop(e instanceof Error ? e.message : "插件无法加载"),
      );
    const tell = () =>
      port.current?.postMessage({ theme: theme(), colors: palette() });
    const watch = new MutationObserver(tell);
    dark.addEventListener("change", tell);
    watch.observe(document.documentElement, {
      attributeFilter: ["data-theme"],
    });
    return () => {
      open = false;
      watch.disconnect();
      dark.removeEventListener("change", tell);
      port.current?.close();
    };
  }, []);
  function answer(id: number, ok: boolean, value: string | null) {
    port.current?.postMessage({ id, ok, value });
  }
  function handle({ id, op, value }: Call) {
    const { plugin, write } = latest.current;
    if (typeof id !== "number" || typeof op !== "string") return;
    if (typeof value !== "string" || value.length > 65536)
      return answer(id, false, "内容过长");
    if (op === "storage.get" || op === "storage.set") {
      if (!permit(plugin, "storage")) return answer(id, false, "未授权");
      if (op === "storage.get") return answer(id, true, plugin.data);
      return write(value)
        ? answer(id, true, "")
        : answer(id, false, "未能保存");
    }
    if (
      !Object.hasOwn(nativePermissions, op) ||
      !permit(plugin, op as NativeOperation)
    )
      return answer(id, false, "未授权");
    if (asked.current !== undefined) return answer(id, false, "请稍后再试");
    asked.current = id;
    ask({ op: op as NativeOperation, value });
  }
  // The frame reaches the bottom of the window wherever the title bar ends,
  // so the plugin scrolls inside one area instead of two.
  useEffect(() => {
    const fit = () => {
      const node = frame.current;
      if (!node) return;
      const top = node.getBoundingClientRect().top + scrollY;
      node.style.height = Math.max(360, innerHeight - top - 16) + "px";
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [doc]);
  if (error) return <p role="alert">{error}</p>;
  if (doc === undefined) return <p>正在准备插件…</p>;
  return (
    <>
      <iframe
        ref={frame}
        className="web-view"
        title={props.manifest.name}
        sandbox="allow-scripts"
        allow=""
        referrerPolicy="no-referrer"
        srcDoc={doc}
        onLoad={() => {
          // A second load means the frame left the signed document.
          if (port.current) {
            port.current.close();
            return stop("插件离开了自身页面，已停止运行");
          }
          const channel = new MessageChannel();
          port.current = channel.port1;
          channel.port1.onmessage = (e) => handle(e.data);
          frame.current?.contentWindow?.postMessage(
            { anypath: 1, theme: theme(), colors: palette() },
            "*",
            [channel.port2],
          );
        }}
      />
      {request && (
        <CapabilityPrompt
          name={props.manifest.name}
          request={request}
          reply={(value) => {
            const id = asked.current!;
            asked.current = undefined;
            ask(undefined);
            answer(id, value !== null, value);
          }}
        />
      )}
    </>
  );
}
