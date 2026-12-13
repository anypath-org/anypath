// Treat notifications as invalidations. Only authenticated HTTP reads carry data.
export function subscribe(
  refresh: (device: boolean) => void,
  signal: AbortSignal,
) {
  let socket: WebSocket | undefined;
  let retry = 1000,
    reconnect = 0,
    heartbeat = 0;
  let live = false;
  function connect() {
    if (signal.aborted) return;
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
      live = true;
      retry = 1000;
      arm();
      if (data === "sync" || data === "state") refresh(true);
      if (data === "sync" || data === "records") refresh(false);
    };
    ws.onclose = () => {
      if (socket === ws) lost();
    };
  }
  function lost() {
    socket = undefined;
    clearTimeout(heartbeat);
    if (signal.aborted) return;
    if (live) {
      live = false;
      refresh(false);
      refresh(true);
    }
    reconnect = window.setTimeout(connect, retry);
    retry = Math.min(30000, retry * 2);
  }
  function resume() {
    if (document.hidden) return;
    if (!socket) {
      clearTimeout(reconnect);
      connect();
    }
    refresh(true);
    refresh(false);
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
