import { Inbox, Plus } from "lucide-react";
import type { ReactNode } from "react";
import type { Entry, Page } from "./platform/modules";

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Inbox />
      {text}
    </div>
  );
}
// The home page: the account's devices, then one entry for every enabled
// plugin of this space, including pages that keep out of the sidebar.
export function Home({
  go,
  pages,
  devices,
}: {
  go: (p: Page) => void;
  pages: Entry[];
  devices?: ReactNode;
}) {
  const features = pages.filter((p) => p.plugin);
  return (
    <div className="home">
      {devices}
      <article className="home-section">
        <header>
          <h2>功能</h2>
          <button onClick={() => go("插件中心")}>管理插件</button>
        </header>
        <ul className="home-grid features">
          {features.map(({ id, name, icon: Icon, plugin }) => (
            <li key={id}>
              <button
                className="home-card"
                aria-label={"打开 " + name}
                onClick={() => go(id)}
              >
                <span className="home-icon">
                  <Icon />
                </span>
                <span className="home-text">
                  <b>{name}</b>
                  <small>{plugin!.current.manifest.description}</small>
                </span>
              </button>
            </li>
          ))}
          <li>
            <button className="home-card add" onClick={() => go("插件中心")}>
              <span className="home-icon">
                <Plus />
              </span>
              <span className="home-text">
                <b>添加功能</b>
                <small>去插件中心</small>
              </span>
            </button>
          </li>
        </ul>
      </article>
    </div>
  );
}
