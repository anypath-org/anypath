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
// A low-frequency action reachable from quick navigation.
export type Command = {
  name: string;
  icon: Entry["icon"];
  run: () => void;
};
export function Palette({
  go,
  pages,
  commands = [],
}: {
  pages: Entry[];
  go: (p: Page) => void;
  commands?: Command[];
}) {
  const [q, search] = useState(""),
    [index, focus] = useState(0);
  const query = q.toLowerCase();
  const matches = [
    ...pages.map((p) => ({ ...p, key: p.id, run: () => go(p.id) })),
    ...commands.map((c) => ({ ...c, key: "command:" + c.name })),
  ].filter(({ name: n }) => n.toLowerCase().includes(query));
  return (
    <div className="palette">
      <label>
        <Search />
        <input
          autoFocus
          placeholder="搜索页面或命令"
          value={q}
          onChange={(e) => {
            focus(0);
            search(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !matches.length) return;
            if (e.key === "Enter") matches[index].run();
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
      {matches.map(({ key, name, icon: Icon, run }, i) => {
        return (
          <button
            key={key}
            className={i === index ? "active" : ""}
            onClick={run}
          >
            <Icon />
            {name}
          </button>
        );
      })}
      {!matches.length && <p>没有匹配的页面或命令</p>}
    </div>
  );
}
