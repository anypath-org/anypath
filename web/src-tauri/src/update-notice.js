// Installed by the Windows shell before the page runs. Only a real click on
// these buttons may answer the currently verified native update.
(() => {
  if (!["http://tauri.localhost","https://tauri.localhost","https://anypath.invalid"].includes(location.origin) || window.top !== window)
    return;
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const token = "__NOTICE_SECRET__";
  const host = document.createElement("anypath-update-notice");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host {
        position:fixed; left:16px; bottom:16px; z-index:2;
        display:block; box-sizing:border-box; max-width:calc(100vw - 32px);
        padding:14px 16px; border:1px solid var(--line,#dce5eb); border-radius:14px;
        background:var(--paper,#fff); color:var(--text,#182636);
        font:14px/1.45 system-ui,"Microsoft YaHei",sans-serif;
        box-shadow:0 6px 26px #061e3421;
      }
      .title, .actions {display:flex;align-items:center;gap:10px}
      .title {font-weight:600}
      svg {color:var(--green,#007b70);flex:none}
      .actions {margin-top:12px;justify-content:flex-end;gap:6px}
      button {border:0;cursor:pointer;font:inherit;font-size:13px;font-weight:500;
        padding:8px 12px;border-radius:8px;color:var(--muted,#556578);background:transparent}
      button:hover {background:var(--soft,#f4f7fa)}
      button:disabled {opacity:.65;cursor:default}
      button.primary {background:var(--accent,#008575);color:var(--on-accent,#fff)}
      button.primary:hover {filter:brightness(.94)}
      button:focus-visible {outline:2px solid var(--green,#007b70);outline-offset:2px}
      @media(min-width:851px) and (max-width:1050px){:host{left:10px;padding-inline:10px}}
    </style>
    <div class="title" role="status">
      <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>
      </svg>
      <span></span>
    </div>
    <div class="actions"><button>稍后</button><button class="primary">安装并重启</button></div>`;
  const title = root.querySelector("span");
  const [later, install] = root.querySelectorAll("button");
  let displayed,
    busy = false,
    sequence = 0;
  async function sync() {
    const request = ++sequence;
    const version = await invoke("pending_update").catch(() => undefined);
    if (request !== sequence || busy || version === undefined) return;
    if (!version) {
      displayed = null;
      host.remove();
      return;
    }
    if (displayed !== version) {
      displayed = version;
      title.textContent = "新版本 " + version + " 已就绪";
    }
    if (!host.isConnected) document.body.append(host);
  }
  async function answer(event) {
    if (!event.isTrusted || !displayed || busy) return;
    const apply = event.currentTarget === install;
    busy = install.disabled = later.disabled = true;
    try {
      await invoke("answer_update", {
        version: displayed,
        install: apply,
        token,
      });
      displayed = null;
      host.remove();
    } catch {
      title.textContent = apply ? "安装失败，请重试" : "暂缓失败，请重试";
    } finally {
      busy = install.disabled = later.disabled = false;
      sync();
    }
  }
  later.addEventListener("click", answer);
  install.addEventListener("click", answer);
  function start() {
    window.addEventListener("anypath-update", sync);
    window.addEventListener("pageshow", sync);
    sync();
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
