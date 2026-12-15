import { Manager } from "./manager";
import { readList, slot } from "./workspaces";
import type { Entry, Page } from "./modules";
import { bundled } from "./transport";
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
export function LocalHome({
  pages,
  go,
  incoming,
  clear,
}: {
  pages: Entry[];
  incoming: string;
  clear: () => void;
  go: (p: Page) => void;
}) {
  return (
    <div className="market">
      <Manager
        bundled={bundled}
        preset={defaultServer}
        incoming={incoming}
        clear={clear}
      />
      <h2>本地工具</h2>
      <div className="catalog">
        {pages
          .filter((p) => p.id !== "首页")
          .map(({ id, name, icon: Icon }) => (
            <button key={id} onClick={() => go(id)}>
              <Icon />
              {name}
            </button>
          ))}
      </div>
    </div>
  );
}
