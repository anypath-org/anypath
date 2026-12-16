// A web view must not reach native commands. Tauri keeps its command channel
// out of sandboxed frames differently on each platform, so the host checks
// instead of assuming: a frame with the same sandbox tries a harmless
// command, and web views only load when that is refused.
//
// On Android a frame's call gets no answer at all, whether or not it ran.
// The command therefore leaves a mark in the host program, and when the
// frame hears nothing the page asks the host program whether the mark
// arrived.
const script = `(async () => {
  const internals = window.__TAURI_INTERNALS__;
  let result = "absent";
  if (internals && typeof internals.invoke === "function")
    result = await Promise.race([
      internals.invoke("isolation_mark", { nonce: NONCE }).then(() => "executed", () => "refused"),
      new Promise((done) => setTimeout(done, 2000, "unknown")),
    ]);
  parent.postMessage({ anypathProbe: NONCE, result }, "*");
})();`;

let verdict: Promise<boolean> | undefined;
export function isolated() {
  verdict ??= new Promise<boolean>((resolve) => {
    // Browsers have no native channel to reach.
    if (!("__TAURI_INTERNALS__" in window)) return resolve(true);
    const nonce = crypto.randomUUID();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("allow", "");
    frame.hidden = true;
    frame.srcdoc =
      "<!doctype html><script>" +
      script.replaceAll("NONCE", JSON.stringify(nonce)) +
      "</script>";
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      removeEventListener("message", listen);
      frame.remove();
      resolve(ok);
    };
    // No answer is not a refusal.
    const timer = setTimeout(finish, 5000, false);
    function listen(e: MessageEvent) {
      if (e.source !== frame.contentWindow || e.data?.anypathProbe !== nonce)
        return;
      const result = e.data.result;
      if (result !== "unknown")
        return finish(result === "absent" || result === "refused");
      clearTimeout(timer);
      import("@tauri-apps/api/core")
        .then(({ invoke }) => invoke<boolean>("isolation_seen", { nonce }))
        .then(
          (seen) => finish(seen === false),
          () => finish(false),
        );
    }
    addEventListener("message", listen);
    document.body.append(frame);
  });
  return verdict;
}
