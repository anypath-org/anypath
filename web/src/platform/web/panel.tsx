import { original, said, t } from "../../i18n";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { invoke } from "../invoke";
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
import { readSync, syncKey, watchSync, writeSync } from "../sync";
import {
  keyState,
  loadSecret,
  openText,
  saveSecret,
  sealText,
  vaultOf,
  type KeyState,
} from "../vault";
import { BackupDialog, SyncKeyDialog } from "../vault-dialogs";
import {
  hotkeysShown,
  onHotkey,
  pluginKey,
  setHotkey,
  settled,
} from "../hotkeys";
import { HotkeyRecorder } from "../hotkey-settings";
import { pluginDevice } from "../background";
import { MediaPlayer, type Media } from "../player";
import { bridge } from "./bridge";
import { prepare } from "./document";
import { isolated } from "./probe";

type Props = {
  plugin: Installed;
  manifest: WebManifest | NativeManifest;
  write: (data: string) => boolean;
  // A hidden instance that runs with the space (plugin-background).
  background?: boolean;
  failed?: (error: string) => void;
};
type Call = { id: number; op: string; value: unknown };
type Fields = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
// A native plugin's own program runs on this device: its view may reach it.
const local = (m: WebManifest | NativeManifest) =>
  nativeHost && hasProgram(m, target);
const message = (e: unknown) =>
  (e instanceof Error ? e.message : typeof e === "string" ? e : "") ||
  original("操作失败");
// Answered once the user is done in the host's window.
const later = Symbol();
const secretOps = [
  "get",
  "set",
  "seal",
  "open",
  "setup",
  "backup",
  "restore",
].map((op) => "secret." + op);
const secretLimit = 512 * 1024;
// Height of the title bar row, as in style.css.
const titleHeight = 56;
// Plugins that drew into the title bar: reopened, they start that way.
const tall = new Set<string>();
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
  // The synced revision this instance last saw, so it is told of others' changes only.
  const seen = useRef<{ revision: number; value: string } | undefined>(
    undefined,
  );
  const [doc, load] = useState<string>();
  const [error, stop] = useState("");
  const [request, ask] = useState<Request>();
  const [media, play] = useState<Media>();
  // A page waiting for the user to press a new hotkey.
  const [recording, record] = useState<{ id: number; action: string }>();
  // The sync key or a backup, in the host's window.
  const [secret, discuss] = useState<{
    id: number;
    key?: KeyState;
    text?: string;
  }>();
  const waiting = useRef(false);
  const [full, fill] = useState(
    () => !props.background && tall.has(props.manifest.id),
  );
  const free = useRef({ left: 0, right: 0 });
  const place = useRef(() => {});
  useLayoutEffect(() => {
    latest.current = { ...props, services };
  });
  const background = !!props.background;
  useEffect(() => {
    if (error && background) latest.current.failed?.(error);
  }, [error]);
  useEffect(() => {
    let open = true;
    isolated()
      .then((ok) => {
        if (!ok) throw Error(t("当前系统无法安全运行此类插件"));
        return prepare(latest.current.manifest.html, bridge);
      })
      .then(
        (text) => open && load(text),
        (e) =>
          open &&
          stop(e instanceof Error ? said(e.message) : t("插件无法加载")),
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
      // Plugins tell errors apart by the original and show the translation.
      { id, ok, value, ...(ok ? {} : { text: said(String(value)) }) },
      body instanceof ArrayBuffer ? [body] : [],
    );
  }
  // Service and local operations: the plugin names a device and service;
  // the host checks the declaration and reaches the device itself.
  async function serve(op: string, v: Fields, id: number) {
    const { plugin, manifest, services: h } = latest.current;
    if (op === "local" || op === "pickDirectory") {
      if (manifest.view !== "native") throw Error(original("未授权"));
      if (!local(manifest)) throw Error(original("本机没有此插件的程序"));
      if (op === "pickDirectory")
        return invoke<string | null>("pick_directory");
      const body = str(v.body);
      if (body.length > 4 * 1024 * 1024) throw Error(original("内容过长"));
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
      if (!all && !local(manifest)) throw Error(original("未授权"));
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
      throw Error(original("未声明服务 {0}", service || original("（空）")));
    if (!h || !h.mesh) throw Error(original("此空间未启用设备组网"));
    if (op === "call") {
      const body = v.body;
      if (
        body !== null &&
        typeof body !== "string" &&
        !(body instanceof Blob) &&
        !(body instanceof ArrayBuffer)
      )
        throw Error(original("请求内容无效"));
      const headers: Record<string, string> = {};
      if (v.headers && typeof v.headers === "object")
        for (const [k, x] of Object.entries(v.headers as Fields))
          if (typeof x === "string") headers[k] = x;
      const init: CallInit = { method: str(v.method) || "GET", headers, body };
      return callService(h, str(v.device), service, str(v.path), init);
    }
    // The host plays it in its own page; the plugin learns nothing more.
    if (op === "play") {
      if (background) throw Error(original("请在插件页面中操作"));
      const path = str(v.path);
      if (!/^[a-f0-9]{32}$/.test(str(v.device)))
        throw Error(original("设备无效"));
      if (/[?#]/.test(path)) throw Error(original("路径无效"));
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
    throw Error(original("未授权"));
  }
  // Synced data: the key follows from the publisher and ID, never from the plugin.
  function syncTarget() {
    const { plugin, services: h } = latest.current;
    if (!permit(plugin, "sync")) throw Error(original("未授权"));
    if (!h?.sync) throw Error(original("此空间不支持同步数据"));
    return {
      space: h.sync,
      key: syncKey(plugin.current.fingerprint, plugin.current.manifest.id),
    };
  }
  async function sync(op: string, v: Fields) {
    const { space, key } = syncTarget();
    if (op === "sync.get") {
      const d = await readSync(space, key);
      if (!d.offline) seen.current = d;
      return d;
    }
    const value = v.value;
    const revision = v.revision;
    if (typeof value !== "string" || typeof revision !== "number")
      throw Error(original("参数无效"));
    const r = await writeSync(space, key, value, revision);
    seen.current = r.ok
      ? { revision: r.revision, value }
      : { revision: r.revision, value: r.value };
    return r;
  }
  // Secrets: the shell encrypts for the plugin, which never gets a key.
  async function secrets(op: string, v: Fields, id: number) {
    const { plugin, services: h } = latest.current;
    if (!permit(plugin, "secret")) throw Error(original("未授权"));
    const scope = vaultOf(h);
    const key = syncKey(plugin.current.fingerprint, plugin.current.manifest.id);
    if (op === "secret.get") return loadSecret(scope, key);
    if (
      ["secret.set", "secret.seal", "secret.open", "secret.backup"].includes(op)
    ) {
      const text = v.text;
      if (typeof text !== "string") throw Error(original("参数无效"));
      if (text.length > secretLimit) throw Error(original("内容过长"));
      if (op === "secret.set") return saveSecret(scope, key, text);
      if (op === "secret.seal") return sealText(scope, key, text);
      if (op === "secret.open") return openText(scope, key, text);
    }
    if (background) throw Error(original("请在插件页面中操作"));
    if (waiting.current) throw Error(original("请稍后再试"));
    waiting.current = true;
    try {
      if (op !== "secret.setup")
        discuss({ id, text: op === "secret.backup" ? str(v.text) : undefined });
      else {
        const { space } = syncTarget();
        const state = await keyState(space, scope);
        if (state.step === "ready") {
          waiting.current = false;
          return true;
        }
        discuss({ id, key: state });
      }
    } catch (e) {
      waiting.current = false;
      throw e;
    }
    return later;
  }
  function finish(value: unknown) {
    const { id } = secret!;
    waiting.current = false;
    discuss(undefined);
    answer(id, true, value);
  }
  // Notifications: the shell shows them, titled with the plugin's name.
  function notify(op: string, v: Fields) {
    const { plugin, manifest } = latest.current;
    if (!permit(plugin, "notifications")) throw Error(original("未授权"));
    if (!nativeHost) throw Error(original("系统通知只在电脑上可用"));
    const key = syncKey(plugin.current.fingerprint, manifest.id);
    const id = str(v.id).slice(0, 64) || "default";
    if (op === "notify.cancel")
      return invoke("notify_cancel", { plugin: key, id });
    const at = v.at;
    if (at !== undefined && at !== null && !Number.isFinite(at))
      throw Error(original("时间无效"));
    return invoke("notify_schedule", {
      item: {
        plugin: key,
        name: manifest.name,
        id,
        at: typeof at === "number" ? Math.round(at) : null,
        title: str(v.title),
        body: str(v.body),
      },
    });
  }
  // A page sees its own keys; the user changes them and the host takes
  // the presses.
  function hotkeys() {
    const { plugin, services: h } = latest.current;
    if (!permit(plugin, "hotkeys")) throw Error(original("未授权"));
    if (!nativeHost || !h?.sync) throw Error(original("快捷键只在电脑上可用"));
    return hotkeysShown(h.sync.slot, plugin);
  }
  async function changeHotkeys(op: string, action: string, id: number) {
    const list = hotkeys();
    if (op === "hotkeys.list") return list;
    // Only for a page the user is in, so none changes keys behind their back.
    if (background || document.activeElement !== frame.current)
      throw Error(original("请在插件页面中操作"));
    if (waiting.current) throw Error(original("请稍后再试"));
    const own = list.find((h) => h.id === action);
    if (!own) throw Error(original("参数无效"));
    if (op === "hotkeys.record") {
      if (own.state === "off" || own.state === "unsupported")
        throw Error(original("参数无效"));
      waiting.current = true;
      record({ id, action });
      return later;
    }
    if (op !== "hotkeys.disable" && op !== "hotkeys.reset")
      throw Error(original("未授权"));
    return saveHotkey(action, op === "hotkeys.disable" ? null : undefined);
  }
  async function saveHotkey(action: string, key: string | null | undefined) {
    const { plugin, services: h } = latest.current;
    setHotkey(h!.sync!.slot, pluginKey(plugin), action, key);
    await settled();
    return hotkeys();
  }
  function recorded(key: string | undefined, held: boolean) {
    // Giving the keyboard back blurs the recorder, which reports again.
    if (!recording || !waiting.current) return;
    waiting.current = false;
    record(undefined);
    if (held) frame.current?.focus();
    (key
      ? saveHotkey(recording.action, key)
      : Promise.resolve().then(hotkeys)
    ).then(
      (v) => answer(recording.id, true, v),
      (e) => answer(recording.id, false, message(e)),
    );
  }
  // Hotkeys reach the background instance only.
  useEffect(() => {
    if (doc === undefined || !background) return;
    const { plugin } = latest.current;
    if (!permit(plugin, "hotkeys")) return;
    return onHotkey(
      syncKey(plugin.current.fingerprint, plugin.current.manifest.id),
      (action) => port.current?.postMessage({ event: "hotkey", action }),
    );
  }, [doc]);
  // Tells the plugin of changes made elsewhere: on another device, by another
  // instance here, or by clearing in the plugin details.
  useEffect(() => {
    if (doc === undefined) return;
    let current = true;
    let key: string;
    try {
      key = syncTarget().key;
    } catch {
      return;
    }
    const stop = watchSync(key, async () => {
      try {
        const { space } = syncTarget();
        const d = await readSync(space, key);
        const last = seen.current;
        if (
          !current ||
          d.offline ||
          (last && last.revision === d.revision && last.value === d.value)
        )
          return;
        seen.current = d;
        port.current?.postMessage({ event: "sync", value: d });
      } catch {
        /* The next notice or read tries again. */
      }
    });
    return () => {
      current = false;
      stop();
    };
  }, [doc]);
  function handle({ id, op, value }: Call) {
    const { plugin, write } = latest.current;
    if (typeof id !== "number" || typeof op !== "string") return;
    // The document failed while loading: a background instance stops.
    if (op === "failed") {
      if (background) stop(t("后台运行失败：{0}", str(value).slice(0, 200)));
      return answer(id, true, null);
    }
    if (op === "titleBar") {
      const { left, right } = (value ?? {}) as Fields;
      if (background || !Number.isFinite(left) || !Number.isFinite(right))
        return answer(id, false, original("参数无效"));
      free.current = { left: left as number, right: right as number };
      tall.add(latest.current.manifest.id);
      fill(true);
      place.current();
      return answer(id, true, null);
    }
    if (op === "notify" || op === "notify.cancel") {
      if (!value || typeof value !== "object")
        return answer(id, false, original("参数无效"));
      Promise.resolve()
        .then(() => notify(op, value as Fields))
        .then(
          () => answer(id, true, null),
          (e) => answer(id, false, message(e)),
        );
      return;
    }
    if (op.startsWith("hotkeys.")) {
      changeHotkeys(op, str((value as Fields | null)?.action), id).then(
        (v) => {
          if (v !== later) answer(id, true, v);
        },
        (e) => answer(id, false, message(e)),
      );
      return;
    }
    if (secretOps.includes(op)) {
      if (!value || typeof value !== "object")
        return answer(id, false, original("参数无效"));
      secrets(op, value as Fields, id).then(
        (v) => {
          if (v !== later) answer(id, true, v ?? null);
        },
        (e) => answer(id, false, message(e)),
      );
      return;
    }
    if (op === "sync.get" || op === "sync.set") {
      if (!value || typeof value !== "object")
        return answer(id, false, original("参数无效"));
      sync(op, value as Fields).then(
        (v) => answer(id, true, v),
        (e) => answer(id, false, message(e)),
      );
      return;
    }
    if (
      ["devices", "call", "save", "play", "local", "pickDirectory"].includes(op)
    ) {
      if (!value || typeof value !== "object")
        return answer(id, false, original("参数无效"));
      serve(op, value as Fields, id).then(
        (v) => answer(id, true, v ?? null),
        (e) => answer(id, false, message(e)),
      );
      return;
    }
    if (typeof value !== "string" || value.length > 65536)
      return answer(id, false, original("内容过长"));
    if (op === "storage.get" || op === "storage.set") {
      if (!permit(plugin, "storage"))
        return answer(id, false, original("未授权"));
      if (op === "storage.get") return answer(id, true, plugin.data);
      return write(value)
        ? answer(id, true, "")
        : answer(id, false, original("未能保存"));
    }
    if (
      !Object.hasOwn(nativePermissions, op) ||
      !permit(plugin, op as NativeOperation)
    )
      return answer(id, false, original("未授权"));
    if (background) return answer(id, false, original("请在插件页面中操作"));
    if (asked.current !== undefined)
      return answer(id, false, original("请稍后再试"));
    asked.current = id;
    ask({ op: op as NativeOperation, value });
  }
  // The frame reaches the bottom of the window wherever the title bar ends,
  // so the plugin scrolls inside one area instead of two.
  // A full page also covers the title bar row, unless the host shows a notice
  // above it (style.css). The bar then only holds what the plugin leaves free.
  useLayoutEffect(() => {
    const node = frame.current;
    if (background || !node) return;
    const bar = node.closest("section")?.querySelector<HTMLElement>(".bar");
    let told = "";
    const fit = () => {
      const box = node.getBoundingClientRect();
      const top = box.top + scrollY;
      const over = full && !!bar && top < 1;
      node.style.height =
        Math.max(360, innerHeight - top - (over ? 0 : 16)) + "px";
      const title = { height: 0, left: 0, right: 0 };
      if (over) {
        const menu = bar.querySelector(".menu")?.getBoundingClientRect();
        const status = bar.querySelector("span")?.getBoundingClientRect();
        title.height = titleHeight;
        if (menu?.width) title.left = Math.ceil(menu.right - box.left);
        title.right = status?.width
          ? Math.ceil(box.right - status.left) + 8
          : parseFloat(getComputedStyle(bar).paddingRight);
        const left = Math.max(free.current.left, title.left);
        const right = Math.min(free.current.right, box.width - title.right);
        bar.style.setProperty("--free-left", left + "px");
        bar.style.setProperty("--free-width", Math.max(0, right - left) + "px");
      }
      const now = JSON.stringify(title);
      if (!port.current || now === told) return;
      told = now;
      port.current.postMessage({ title });
    };
    place.current = fit;
    fit();
    // The width changes with the layout; the status in the bar comes and goes.
    const size = new ResizeObserver(fit);
    size.observe(node);
    const change = new MutationObserver(fit);
    if (bar)
      change.observe(bar, {
        attributeFilter: ["data-tauri-drag-region"],
        childList: true,
        characterData: true,
        subtree: true,
      });
    addEventListener("resize", fit);
    return () => {
      size.disconnect();
      change.disconnect();
      removeEventListener("resize", fit);
    };
  }, [doc, full]);
  if (error) return background ? null : <p role="alert">{error}</p>;
  if (doc === undefined) return background ? null : <p>{t("正在准备插件…")}</p>;
  const h = latest.current.services;
  return (
    <>
      <iframe
        ref={frame}
        className={
          "web-view" + (background ? " background" : full ? " full" : "")
        }
        tabIndex={background ? -1 : undefined}
        title={props.manifest.name}
        sandbox="allow-scripts"
        allow=""
        referrerPolicy="no-referrer"
        srcDoc={doc}
        onLoad={() => {
          // A second load means the frame left the signed document.
          if (port.current) {
            port.current.close();
            return stop(t("插件离开了自身页面，已停止运行"));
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
                background,
                device: pluginDevice(
                  h?.sync?.slot ?? h?.origin ?? "",
                  syncKey(props.plugin.current.fingerprint, props.manifest.id),
                ),
                ...(latest.current.manifest.view === "native"
                  ? { local: local(latest.current.manifest) }
                  : {}),
              },
            },
            "*",
            [channel.port2],
          );
          place.current();
          // A frame cannot take the keyboard by itself. Leave it to what the
          // user is typing in, if anything.
          if (
            !background &&
            !document.activeElement?.matches(
              "input, textarea, select, [contenteditable], dialog *",
            )
          )
            frame.current?.focus();
        }}
      />
      {media && services && (
        <MediaPlayer
          host={services}
          media={media}
          close={() => play(undefined)}
        />
      )}
      {recording && (
        <HotkeyRecorder
          key={recording.id}
          problem={(progress) =>
            port.current?.postMessage({ id: recording.id, progress })
          }
          done={recorded}
        />
      )}
      {secret?.key && h?.sync && h.vault && (
        <SyncKeyDialog
          space={h.sync}
          scope={h.vault}
          plugin={props.manifest.name}
          start={secret.key}
          close={finish}
        />
      )}
      {secret && !secret.key && (
        <BackupDialog
          name={props.manifest.name}
          plugin={syncKey(
            props.plugin.current.fingerprint,
            props.plugin.current.manifest.id,
          )}
          text={secret.text}
          close={finish}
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
