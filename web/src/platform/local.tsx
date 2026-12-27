import { t } from "../i18n";
import { Manager } from "./manager";
import { readList, slot } from "./workspaces";
import { ArrowRight } from "lucide-react";
import { bundled } from "./transport";
import { ProxyEntry } from "../updates";
const preset = import.meta.env.VITE_SERVER_URL || "";
export const defaultServer = preset.endsWith(".invalid") ? "" : preset;
export function savedServer() {
  try {
    const saved = readList(
      localStorage.getItem(slot),
      localStorage.getItem("workspace.url"),
    );
    return saved.last || saved.spaces[0]?.origin || defaultServer;
  } catch {
    return defaultServer;
  }
}
// Start page of native clients without an open space: the saved servers,
// and in official builds the official account at the top.
export function ServerList({
  incoming,
  clear,
  official,
}: {
  incoming: string;
  clear: () => void;
  official?: () => void;
}) {
  return (
    <>
      {official && (
        <button className="official-space" onClick={official}>
          <ArrowRight />
          {t("打开 AnyPath 官方账号")}
        </button>
      )}
      <Manager
        bundled={bundled}
        preset={official ? "" : defaultServer}
        incoming={incoming}
        clear={clear}
      />
      <ProxyEntry />
    </>
  );
}
