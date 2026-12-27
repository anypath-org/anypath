// Evaluated only inside QuickJS. No browser or host objects are passed in.
(raw, calculate) => {
  const initial = JSON.parse(raw);
  const handlers = new Map();
  let callback,
    output = { html: initial.html },
    data = initial.data;
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  globalThis.anypath = Object.freeze({
    apiVersion: 1,
    language: initial.language,
    template: initial.html,
    escape,
    on(action, handler) {
      handlers.set(action, handler);
    },
    notice(message) {
      output.notice = String(message);
    },
    render(html) {
      output.html = String(html);
    },
    storage: Object.freeze({
      get() {
        return data;
      },
      set(value) {
        data = output.data = String(value);
      },
    }),
    request(op, value, done) {
      if (output.request) throw Error("Only one request per action");
      callback = done;
      output.request = { op, value };
    },
    calculate,
  });
  return (message) => {
    const event = JSON.parse(message);
    if (event.type === "action") handlers.get(event.action)?.(event.fields);
    if (event.type === "result") {
      const done = callback;
      callback = undefined;
      done?.(event.value);
    }
    const result = JSON.stringify(output);
    output = {};
    return result;
  };
};
