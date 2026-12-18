// Runs first inside the plugin's frame. It is the plugin's only way to the
// host: a message port the host hands over once, after the frame has loaded.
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
  };
  const waiting = new Map(), queue = [], listeners = [];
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
      const reply = waiting.get(data.id);
      if (!reply) return;
      if (data.progress) {
        if (typeof reply[2] === "function") reply[2](data.progress);
        return;
      }
      waiting.delete(data.id);
      data.ok ? reply[0](data.value) : reply[1](Error(data.value));
    };
    for (const message of queue.splice(0)) port.postMessage(message);
    open(Object.freeze({ ...(e.data.info || {}) }));
  });
  Object.defineProperty(window, "anypath", {
    value: Object.freeze({
      apiVersion: 1,
      ready,
      get theme() { return theme; },
      onTheme(fn) { listeners.push(fn); },
      storage: Object.freeze({
        get: () => call("storage.get"),
        set: (value) => call("storage.set", value),
      }),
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
      pickDirectory: () => call("pickDirectory", {}),
    }),
  });
})();`;
