import { ArrowRight, Inbox } from "lucide-react";
import type { Page } from "./navigation";

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <Inbox />
      {text}
    </div>
  );
}
export function Overview({ go }: { go: (p: Page) => void }) {
  return (
    <article>
      <h2>自定义空间</h2>
      <p>在插件中心选择要使用的功能。</p>
      <button className="primary" onClick={() => go("插件中心")}>
        管理插件
        <ArrowRight />
      </button>
    </article>
  );
}
