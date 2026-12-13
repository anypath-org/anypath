import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, Copy, X } from "lucide-react";

export function Frame({
  children,
}: {
  children: (drag?: string) => React.ReactNode;
}) {
  const [win, setWin] = useState<ReturnType<typeof getCurrentWindow>>();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    // Only the new Windows main window grants this permission.
    async function enable() {
      const current = getCurrentWindow();
      await current.setDecorations(false);
      setWin(current);
    }
    enable().catch(() => {
      /* Older clients retain their system frame. */
    });
  }, []);
  useEffect(() => {
    if (!win) return;
    const sync = () => void win.isMaximized().then(setMaximized);
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [win]);
  const label = maximized ? "还原窗口" : "最大化";
  return (
    <>
      {children(win ? "deep" : undefined)}
      {win && (
        <div className="window-controls">
          <button
            aria-label="最小化"
            title="最小化"
            onClick={() => win.minimize()}
          >
            <Minus />
          </button>
          <button
            aria-label={label}
            title={label}
            onClick={() => win.toggleMaximize()}
          >
            {maximized ? <Copy /> : <Square />}
          </button>
          <button
            aria-label="关闭窗口"
            title="关闭窗口"
            onClick={() => win.close()}
          >
            <X />
          </button>
        </div>
      )}
    </>
  );
}
