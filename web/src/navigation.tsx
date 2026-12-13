import logo from "./anypath.svg";
import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import type { Entry, Page } from "./platform/modules";
export type { Page } from "./platform/modules";
export const brand = (
  <strong className="brand">
    <img src={logo} alt="" />
    <span>AnyPath</span>
  </strong>
);
export function Overlay({
  children,
  close,
}: {
  children: React.ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector("input")?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog">
        <button className="close" onClick={close} aria-label="关闭">
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function Palette({
  go,
  pages,
}: {
  pages: Entry[];
  go: (p: Page) => void;
}) {
  const [q, search] = useState(""),
    [index, focus] = useState(0);
  const matches = pages.filter(({ name: n }) =>
    n.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="palette">
      <label>
        <Search />
        <input
          autoFocus
          placeholder="搜索页面"
          value={q}
          onChange={(e) => {
            focus(0);
            search(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !matches.length) return;
            if (e.key === "Enter") go(matches[index].id);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              focus(
                (index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
                  matches.length,
              );
            }
          }}
        />
      </label>
      {matches.map(({ id: p, name, icon: Icon }, i) => {
        return (
          <button
            key={p}
            className={i === index ? "active" : ""}
            onClick={() => go(p)}
          >
            <Icon />
            {name}
          </button>
        );
      })}
      {!matches.length && <p>没有匹配的页面</p>}
    </div>
  );
}
