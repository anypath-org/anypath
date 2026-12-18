import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  hasProgram,
  nativePermissions,
  permit,
  permitService,
  type Installed,
  type NativeManifest,
  type NativeOperation,
  type WebManifest,
} from "../sdk";
import { target } from "../target";
import { nativeHost } from "../native";
import {
  ServiceContext,
  callService,
  listDevices,
  saveFile,
  type CallInit,
} from "../services";
import { CapabilityPrompt, type Request } from "../script/prompt";
import { MediaPlayer, type Media } from "../player";
import { bridge } from "./bridge";
import { prepare } from "./document";
import { isolated } from "./probe";

type Props = {
  plugin: Installed;
  manifest: WebManifest | NativeManifest;
  write: (data: string) => boolean;
};
type Call = { id: number; op: string; value: unknown };
type Fields = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
// A native plugin's own program runs on this device: its view may reach it.
const local = (m: WebManifest | NativeManifest) =>
  nativeHost && hasProgram(m, target);
const message = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === "string" ? e : "操作失败";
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
  const services = useContext(ServiceContext);
  const latest = useRef({ ...props, services });
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | undefined>(undefined);
  const asked = useRef<number | undefined>(undefined);
  const [doc, load] = useState<string>();
  const [error, stop] = useState("");
  const [request, ask] = useState<Request>();
  const [media, play] = useState<Media>();
  useLayoutEffect(() => {
    latest.current = { ...props, services };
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
  function answer(id: number, ok: boolean, value: unknown) {
    const body = (value as { body?: unknown } | null)?.body;
    port.current?.postMessage(
      { id, ok, value },
      body instanceof ArrayBuffer ? [body] : [],
    );
  }
  // Service and local operations: the plugin names a device and service;
  // the host checks the declaration and reaches the device itself.
  async function serve(op: string, v: Fields, id: number) {
    const { plugin, manifest, services: h } = latest.current;
    if (op === "local" || op === "pickDirectory") {
      if (manifest.view !== "native") throw Error("未授权");
      if (!local(manifest)) throw Error("本机没有此插件的程序");
      if (op === "pickDirectory")
        return invoke<string | null>("pick_directory");
      const body = str(v.body);
      if (body.length > 4 * 1024 * 1024) throw Error("内容过长");
      return invoke("plugin_local", {
        id: manifest.id,
        method: str(v.method) || "GET",
        path: str(v.path),
        kind: str(v.type) || null,
        body,
      });
    }
    if (op === "devices") {
      const all = permit(plugin, "services");
      if (!all && !local(manifest)) throw Error("未授权");
      if (!h) return [];
      return listDevices(h, !all);
    }
    const service = str(v.service);
    // A native plugin's own program on this device needs no permission: it
    // was accepted on installation. Other devices do.
    const own =
      local(manifest) &&
      !!h?.status &&
      str(v.device) === h.status.id &&
      !!manifest.services?.includes(service);
    if (!own && !permitService(plugin, service))
      throw Error("未声明服务 " + (service || "（空）"));
    if (!h || !h.mesh) throw Error("此空间未启用设备组网");
    if (op === "call") {
      const body = v.body;
      if (
        body !== null &&
        typeof body !== "string" &&
        !(body instanceof Blob) &&
        !(body instanceof ArrayBuffer)
      )
        throw Error("请求内容无效");
      const headers: Record<string, string> = {};
      if (v.headers && typeof v.headers === "object")
        for (const [k, x] of Object.entries(v.headers as Fields))
          if (typeof x === "string") headers[k] = x;
      const init: CallInit = { method: str(v.method) || "GET", headers, body };
      return callService(h, str(v.device), service, str(v.path), init);
    }
    // The host plays it in its own page; the plugin learns nothing more.
    if (op === "play") {
      const path = str(v.path);
      if (!/^[a-f0-9]{32}$/.test(str(v.device))) throw Error("设备无效");
      if (/[?#]/.test(path)) throw Error("路径无效");
      const name = str(v.name).slice(0, 200) || path.split("/").pop() || "";
      play({ device: str(v.device), service, path, name });
      return null;
    }
    if (op === "save")
      return saveFile(
        h,
        str(v.device),
        service,
        str(v.path),
        str(v.name),
        (p) => port.current?.postMessage({ id, progress: p }),
      );
    throw Error("未授权");
  }
  function handle({ id, op, value }: Call) {
    const { plugin, write } = latest.current;
    if (typeof id !== "number" || typeof op !== "string") return;
    if (
      ["devices", "call", "save", "play", "local", "pickDirectory"].includes(op)
    ) {
      if (!value || typeof value !== "object")
        return answer(id, false, "参数无效");
      serve(op, value as Fields, id).then(
        (v) => answer(id, true, v ?? null),
        (e) => answer(id, false, message(e)),
      );
      return;
    }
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
            {
              anypath: 1,
              theme: theme(),
              colors: palette(),
              info: {
                platform: target.platform,
                mesh: !!latest.current.services?.mesh,
                ...(latest.current.manifest.view === "native"
                  ? { local: local(latest.current.manifest) }
                  : {}),
              },
            },
            "*",
            [channel.port2],
          );
        }}
      />
      {media && services && (
        <MediaPlayer
          host={services}
          media={media}
          close={() => play(undefined)}
        />
      )}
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
