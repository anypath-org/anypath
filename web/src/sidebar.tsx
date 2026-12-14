import { GripVertical } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Entry, Page } from "./platform/modules";

type Drag = {
  pointer: number;
  startY: number;
  from: number;
  to: number;
  y: number;
  frame?: number;
};

export function Sidebar({
  updates,
  pages,
  page,
  go,
  order,
  reorder,
}: {
  updates: number;
  pages: Entry[];
  page: Page;
  go: (page: Page) => void;
  order: string[];
  reorder: (order: string[]) => boolean;
}) {
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const [marker, mark] = useState<{ from: number; to: number }>();
  const [notice, announce] = useState("");
  const fixed = pages.filter((entry) => !entry.plugin && entry.id !== "设置");
  const settings = pages.find((entry) => entry.id === "设置")!;
  const plugins = pages.filter(({ plugin }) => {
    const m = plugin?.current.manifest;
    return m && (m.view !== "page" || m.sidebar !== false);
  });
  // Keep hidden or disabled entries in their saved positions. Navigation order
  // must never change selection of an action target or the overview layout.
  const ids = Array.from(new Set([...order, ...plugins.map((p) => p.id)]));
  const rank = new Map(ids.map((id, index) => [id, index]));
  plugins.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);

  useEffect(() => {
    list.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [page]);
  useEffect(
    () => () => {
      if (drag.current?.frame !== undefined)
        cancelAnimationFrame(drag.current.frame);
    },
    [],
  );

  function move(from: number, to: number, keyboard = false) {
    if (from === to || !plugins[to]) return;
    const item = plugins[from];
    const next = ids.filter((id) => id !== item.id);
    next.splice(next.indexOf(plugins[to].id) + (to > from ? 1 : 0), 0, item.id);
    if (reorder(next)) {
      announce(item.name + " 已移至第 " + (to + 1) + " 位");
      requestAnimationFrame(() => {
        const button = list.current?.querySelectorAll("button")[to];
        if (keyboard) button?.focus({ preventScroll: true });
        button?.scrollIntoView({ block: "nearest" });
      });
    }
  }
  function aim(d: Drag) {
    const el = list.current!;
    const rect = el.getBoundingClientRect();
    // Resolve a position in the scrolled list, including gaps between icons.
    const targets = Array.from(el.children);
    const to = targets.findIndex(
      (node) => node.getBoundingClientRect().bottom >= d.y,
    );
    d.to = to < 0 ? targets.length - 1 : to;
    mark((old) =>
      old?.to === d.to && old.from === d.from
        ? old
        : { from: d.from, to: d.to },
    );
    const delta = d.y < rect.top + 16 ? -6 : d.y > rect.bottom - 16 ? 6 : 0;
    if (delta && d.frame === undefined) {
      const before = el.scrollTop;
      el.scrollTop += delta;
      if (el.scrollTop !== before)
        d.frame = requestAnimationFrame(() => {
          d.frame = undefined;
          if (drag.current === d) aim(d);
        });
    }
  }
  function start(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    moved.current = false;
    if (plugins.length < 2) return;
    if (
      e.pointerType === "touch" &&
      !(e.target as Element).closest(".grip") &&
      matchMedia("(max-width:850px)").matches
    )
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      startY: e.clientY,
      y: e.clientY,
      from,
      to: from,
    };
  }
  function track(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!moved.current && Math.abs(e.clientY - d.startY) < 5) return;
    moved.current = true;
    d.y = e.clientY;
    aim(d);
  }
  function finish(e: PointerEvent<HTMLButtonElement>, commit: boolean) {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    if (d.frame !== undefined) cancelAnimationFrame(d.frame);
    mark(undefined);
    if (commit && moved.current) {
      const rect = list.current!.getBoundingClientRect();
      if (e.clientX >= rect.left - 12 && e.clientX <= rect.right + 12)
        move(d.from, d.to);
    }
  }
  function button(entry: Entry, index?: number) {
    const Icon = entry.icon;
    const sortable = index !== undefined && plugins.length > 1;
    const drop =
      marker && index === marker.to && marker.from !== marker.to
        ? marker.to < marker.from
          ? "before"
          : "after"
        : undefined;
    return (
      <button
        key={entry.id}
        title={entry.name}
        aria-label={entry.name}
        aria-current={page === entry.id ? "page" : undefined}
        className={page === entry.id ? "active" : ""}
        data-dragging={(marker && marker.from === index) || undefined}
        data-drop={drop}
        aria-keyshortcuts={sortable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
        onPointerDown={index === undefined ? undefined : (e) => start(e, index)}
        onPointerMove={sortable ? track : undefined}
        onPointerUp={sortable ? (e) => finish(e, true) : undefined}
        onLostPointerCapture={sortable ? (e) => finish(e, false) : undefined}
        onPointerCancel={sortable ? (e) => finish(e, false) : undefined}
        onKeyDown={(e) => {
          if (
            index === undefined ||
            !e.altKey ||
            !["ArrowUp", "ArrowDown"].includes(e.key)
          )
            return;
          e.preventDefault();
          move(index, index + (e.key === "ArrowUp" ? -1 : 1), true);
        }}
        onClick={(e) => {
          if (index !== undefined && moved.current && e.detail > 0) return;
          go(entry.id);
        }}
      >
        <Icon />
        <span>{entry.name}</span>
        {entry.id === "插件中心" && updates > 0 && (
          <b className="plugin-badge" aria-hidden="true">
            {updates}
          </b>
        )}
        {sortable && (
          <span className="grip" aria-hidden="true">
            <GripVertical />
          </span>
        )}
      </button>
    );
  }
  return (
    <nav>
      <div role="group" aria-label="内置功能" className="core-list">
        <small>内置功能</small>
        {fixed.map((p) => button(p))}
      </div>
      {plugins.length > 0 && (
        <>
          <div className="nav-divider" role="separator" />
          <small>插件</small>
          <div
            role="group"
            aria-label="插件"
            ref={list}
            className="plugin-list"
          >
            {plugins.map(button)}
          </div>
        </>
      )}
      {button(settings)}
      <span className="sort-notice" role="status">
        {notice}
      </span>
    </nav>
  );
}
