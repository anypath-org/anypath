// Runs first inside the plugin's frame. It is the plugin's only way to the
// host: a message port the host hands over once, after the frame has loaded.
export const bridge = `(() => {
  let port, seq = 0, theme = "light";
  const waiting = new Map(), queue = [], listeners = [];
  let open;
  const ready = new Promise((resolve) => (open = resolve));
  const call = (op, value) =>
    new Promise((resolve, reject) => {
      const message = { id: ++seq, op, value: String(value ?? "") };
      waiting.set(message.id, [resolve, reject]);
      port ? port.postMessage(message) : queue.push(message);
    });
  addEventListener("message", (e) => {
    if (port || e.source !== parent || !e.ports[0] || !e.data || e.data.anypath !== 1) return;
    port = e.ports[0];
    theme = e.data.theme;
    port.onmessage = ({ data }) => {
      if (data.theme) {
        theme = data.theme;
        for (const fn of listeners) fn(theme);
        return;
      }
      const reply = waiting.get(data.id);
      if (!reply) return;
      waiting.delete(data.id);
      data.ok ? reply[0](data.value) : reply[1](Error(data.value));
    };
    for (const message of queue.splice(0)) port.postMessage(message);
    open();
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
    }),
  });
})();`;
