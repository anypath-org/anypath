import { t } from "./i18n";
import { Inbox } from "lucide-react";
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
// The first sentence of a description, which fits on one line of a card.
export const brief = (text: string) =>
  (text.split(/[。！？；;!?]/)[0] || text).trim();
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
          <h2>{t("功能")}</h2>
          <button onClick={() => go("插件中心")}>{t("管理插件")}</button>
        </header>
        <ul className="home-grid features">
          {features.map(({ id, name, icon: Icon, plugin }) => (
            <li key={id}>
              <button
                className="home-card"
                aria-label={t("打开 {0}", name)}
                onClick={() => go(id)}
              >
                <span className="home-icon">
                  <Icon />
                </span>
                <span className="home-text">
                  <b>{name}</b>
                  <small title={plugin!.current.manifest.description}>
                    {brief(plugin!.current.manifest.description)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {features.length === 0 && (
          <p className="home-note">{t("还没有启用功能，可在插件中心安装。")}</p>
        )}
      </article>
    </div>
  );
}
