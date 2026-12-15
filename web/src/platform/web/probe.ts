// A web view must not reach native commands. Tauri keeps its command channel
// out of sandboxed frames differently on each platform, so the host checks
// instead of assuming: a frame with the same sandbox tries a harmless
// command, and web views only load when that is refused.
const script = `(async () => {
  const internals = window.__TAURI_INTERNALS__;
  let result = "absent";
  if (internals && typeof internals.invoke === "function")
    result = await Promise.race([
      internals.invoke("update_progress").then(() => "executed", () => "refused"),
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
      script.replace("NONCE", JSON.stringify(nonce)) +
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
      finish(e.data.result === "absent" || e.data.result === "refused");
    }
    addEventListener("message", listen);
    document.body.append(frame);
  });
  return verdict;
}
