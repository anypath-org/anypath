// Runs first inside the plugin's frame. It is the plugin's only way to the
// host: a message port the host hands over once, after the frame has loaded.
import { language } from "../../i18n";

export const bridge = `(() => {
  let port, seq = 0, theme = "light";
  // The page follows the host: colour scheme on the root element and the host
  // colours as --anypath-* variables. A plugin may override either.
  const root = document.documentElement;
  const apply = (data) => {
    if (data.theme === "light" || data.theme === "dark") {
      theme = data.theme;
      root.style.colorScheme = theme;
    }
    for (const [name, value] of Object.entries(data.colors || {}))
      if (/^[a-z-]+$/.test(name) && typeof value === "string")
        root.style.setProperty("--anypath-" + name, value);
    // Space the window's own controls take in the title bar, in pixels.
    for (const side of ["height", "left", "right"])
      if (data.title)
        root.style.setProperty("--anypath-title-" + side, Number(data.title[side]) + "px");
  };
  const waiting = new Map(), queue = [], listeners = [], changes = [], hotkeys = [];
  let open;
  const ready = new Promise((resolve) => (open = resolve));
  // Older operations take a string; service operations take an object.
  const call = (op, value, progress) =>
    new Promise((resolve, reject) => {
      const message = {
        id: ++seq,
        op,
        value: value !== null && typeof value === "object" ? value : String(value ?? ""),
      };
      waiting.set(message.id, [resolve, reject, progress]);
      port ? port.postMessage(message) : queue.push(message);
    });
  const headers = (h) => Object.fromEntries(new Headers(h || {}));
  addEventListener("message", (e) => {
    if (port || e.source !== parent || !e.ports[0] || !e.data || e.data.anypath !== 1) return;
    port = e.ports[0];
    apply(e.data);
    port.onmessage = ({ data }) => {
      if (data.theme) {
        apply(data);
        for (const fn of listeners) fn(theme);
        return;
      }
      if (data.title) return apply(data);
      if (data.event === "sync") {
        for (const fn of changes) fn(data.value);
        return;
      }
      if (data.event === "hotkey") {
        for (const fn of hotkeys) fn(String(data.action));
        return;
      }
      const reply = waiting.get(data.id);
      if (!reply) return;
      if (data.progress) {
        if (typeof reply[2] === "function") reply[2](data.progress);
        return;
      }
      waiting.delete(data.id);
      data.ok ? reply[0](data.value) : reply[1](Object.assign(Error(data.value), { text: data.text }));
    };
    for (const message of queue.splice(0)) port.postMessage(message);
    open(Object.freeze({ ...(e.data.info || {}) }));
  });
  // A file dropped where the page does not take it would replace the page.
  for (const type of ["dragover", "drop"])
    addEventListener(type, (e) => {
      if (e.defaultPrevented || !e.dataTransfer || !e.dataTransfer.types.includes("Files")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "none";
    });
  // An error thrown while the document loads stops a background instance.
  let loading = true;
  addEventListener("load", () => setTimeout(() => (loading = false)));
  addEventListener("error", (e) => {
    if (!loading) return;
    loading = false;
    call("failed", String((e && e.message) || "脚本错误"));
  });
  // The free part of the title bar row lies over the page and moves the window.
  // An open modal dialog may reach into that row, so nothing is free meanwhile.
  let free, modal = false;
  const titleBar = () => call("titleBar", modal ? { left: 0, right: 0 } : free);
  new MutationObserver(() => {
    const now = !!document.querySelector("dialog:modal");
    if (now === modal) return;
    modal = now;
    if (free) titleBar().catch(() => {});
  }).observe(document, { attributeFilter: ["open"], subtree: true });
  const notify = (n = {}) =>
    call("notify", {
      id: String(n.id ?? ""),
      at: n.at == null ? null : Number(n.at),
      title: String(n.title ?? ""),
      body: String(n.body ?? ""),
    });
  notify.cancel = (id) => call("notify.cancel", { id: String(id ?? "") });
  Object.freeze(notify);
  Object.defineProperty(window, "anypath", {
    value: Object.freeze({
      apiVersion: 1,
      language: "${language}",
      ready,
      get theme() { return theme; },
      onTheme(fn) { listeners.push(fn); },
      storage: Object.freeze({
        get: () => call("storage.get"),
        set: (value) => call("storage.set", value),
      }),
      sync: Object.freeze({
        get: () => call("sync.get", {}),
        set: (value, revision) => call("sync.set", { value: String(value), revision: Number(revision) }),
        onChange(fn) { if (typeof fn === "function") changes.push(fn); },
      }),
      secret: Object.freeze({
        get: () => call("secret.get", {}),
        set: (text) => call("secret.set", { text: String(text) }),
        setup: () => call("secret.setup", {}),
        seal: (text) => call("secret.seal", { text: String(text) }),
        open: (sealed) => call("secret.open", { text: String(sealed) }),
        backup: (text) => call("secret.backup", { text: String(text) }),
        restore: () => call("secret.restore", {}),
      }),
      notify,
      hotkeys: Object.freeze({
        list: () => call("hotkeys.list", {}),
        record: (action, problem) => call("hotkeys.record", { action: String(action ?? "") }, problem),
        disable: (action) => call("hotkeys.disable", { action: String(action ?? "") }),
        reset: (action) => call("hotkeys.reset", { action: String(action ?? "") }),
      }),
      onHotkey(fn) { if (typeof fn === "function") hotkeys.push(fn); },
      request: (op, value) => call(op, value),
      devices: () => call("devices", {}),
      call: (device, service, path, init = {}) =>
        call("call", {
          device: String(device),
          service: String(service),
          path: String(path ?? ""),
          method: String(init.method || "GET").toUpperCase(),
          headers: headers(init.headers),
          body: init.body ?? null,
        }),
      save: (device, service, path, name, progress) =>
        call("save", { device: String(device), service: String(service), path: String(path ?? ""), name: String(name ?? "") }, progress),
      play: (device, service, path, name) =>
        call("play", { device: String(device), service: String(service), path: String(path ?? ""), name: String(name ?? "") }),
      local: (path, init = {}) =>
        call("local", {
          path: String(path ?? ""),
          method: String(init.method || "GET").toUpperCase(),
          type: String(headers(init.headers)["content-type"] || ""),
          body: init.body == null ? "" : String(init.body),
        }),
      titleBar: (left, right) => {
        free = { left: Number(left), right: Number(right) };
        return titleBar();
      },
      pickDirectory: () => call("pickDirectory", {}),
    }),
  });
})();`;
