import { t } from "./i18n";
import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, Copy, X } from "lucide-react";

function macMain() {
  try {
    return (
      (window as Window & { __ANYPATH_OS__?: string }).__ANYPATH_OS__ ===
        "macos" && getCurrentWindow().label === "main"
    );
  } catch {
    return false;
  }
}

export function Frame({
  children,
}: {
  children: (drag?: string) => React.ReactNode;
}) {
  const [win, setWin] = useState<ReturnType<typeof getCurrentWindow>>();
  const [maximized, setMaximized] = useState(false);
  const [mac] = useState(macMain);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    // The macOS main window overlays native traffic lights on the sidebar.
    if (mac) {
      document.documentElement.classList.add("mac");
      return;
    }
    // Only the new Windows main window grants this permission.
    async function enable() {
      const current = getCurrentWindow();
      await current.setDecorations(false);
      setWin(current);
    }
    enable().catch(() => {
      /* Older clients retain their system frame. */
    });
  }, [mac]);
  useEffect(() => {
    if (!win) return;
    const sync = () => void win.isMaximized().then(setMaximized);
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [win]);
  const label = maximized ? t("还原窗口") : t("最大化");
  return (
    <>
      {children(win || mac ? "deep" : undefined)}
      {win && (
        <div className="window-controls">
          <button
            aria-label={t("最小化")}
            title={t("最小化")}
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
            aria-label={t("关闭窗口")}
            title={t("关闭窗口")}
            onClick={() => win.close()}
          >
            <X />
          </button>
        </div>
      )}
    </>
  );
}
