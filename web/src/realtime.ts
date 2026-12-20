import { Channel, invoke } from "@tauri-apps/api/core";
import { announce } from "./platform/sync";
// Treat notifications as invalidations. Only authenticated HTTP reads carry data.
export function subscribe(
  refresh: () => void,
  signal: AbortSignal,
  id?: string,
) {
  let socket: WebSocket | undefined, channel: Channel<string> | undefined;
  let retry = 1000,
    reconnect = 0,
    heartbeat = 0;
  let live = false;
  function connect() {
    if (signal.aborted) return;
    if (id) {
      try {
        const events = new Channel<string>();
        channel = events;
        events.onmessage = (data) => {
          if (channel === events && !signal.aborted) received(data);
        };
        const ended = () => {
          if (channel === events) lost();
        };
        void invoke("workspace_events", { id, events }).then(ended, ended);
      } catch {
        lost();
      }
      return;
    }
    const url = new URL("/api/events", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    try {
      socket = new WebSocket(url);
    } catch {
      lost();
      return;
    }
    const ws = socket;
    function arm() {
      clearTimeout(heartbeat);
      heartbeat = window.setTimeout(() => {
        ws.close();
        lost();
      }, 50000);
    }
    arm();
    ws.onmessage = ({ data }) => {
      if (socket !== ws || signal.aborted) return;
      arm();
      received(data);
    };
    ws.onclose = () => {
      if (socket === ws) lost();
    };
  }
  function received(data: string) {
    live = true;
    retry = 1000;
    if (data === "sync") {
      refresh();
      // The channel (re)opened: synced plugin data may have changed meanwhile.
      announce("");
    }
    if (data === "devices") window.dispatchEvent(new Event("anypath-devices"));
    if (data.startsWith("plugin-data:")) announce(data.slice(12));
  }
  function lost() {
    channel = undefined;
    socket = undefined;
    clearTimeout(heartbeat);
    if (signal.aborted) return;
    if (live) {
      live = false;
      refresh();
    }
    reconnect = window.setTimeout(connect, retry);
    retry = Math.min(30000, retry * 2);
  }
  function resume() {
    if (document.hidden) return;
    if (!socket && !channel) {
      clearTimeout(reconnect);
      connect();
    }
    refresh();
  }
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(reconnect);
      clearTimeout(heartbeat);
      socket?.close();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    },
    { once: true },
  );
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  connect();
  return () => live;
}
