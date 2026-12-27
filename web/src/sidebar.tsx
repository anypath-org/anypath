import { t } from "./i18n";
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

// Plugins the sidebar lists, in its order; the tray menu shows the same.
export function sidebarPlugins(pages: Entry[], order: string[]) {
  const plugins = pages.filter(({ plugin }) => {
    const m = plugin?.current.manifest;
    return m && (m.view !== "page" || m.sidebar !== false);
  });
  // Keep hidden or disabled entries in their saved positions. Navigation order
  // must never change selection of an action target or the overview layout.
  const ids = Array.from(new Set([...order, ...plugins.map((p) => p.id)]));
  const rank = new Map(ids.map((id, index) => [id, index]));
  return plugins.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
}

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
  // A press waiting to become a drag: touch needs a long press so that a
  // swipe still scrolls; a held mouse button lifts the icon the same way.
  const hold = useRef<{
    pointer: number;
    x: number;
    y: number;
    timer: number;
  } | null>(null);
  const [marker, mark] = useState<{ from: number; to: number }>();
  const [notice, announce] = useState("");
  const fixed = pages.filter((entry) => !entry.plugin && entry.id !== "设置");
  const settings = pages.find((entry) => entry.id === "设置")!;
  const plugins = sidebarPlugins(pages, order);
  const ids = Array.from(new Set([...order, ...plugins.map((p) => p.id)]));

  useEffect(() => {
    list.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [page]);
  useEffect(
    () => () => {
      if (drag.current?.frame !== undefined)
        cancelAnimationFrame(drag.current.frame);
      if (hold.current) clearTimeout(hold.current.timer);
    },
    [],
  );
  // Once an icon is lifted, finger movement drags it instead of scrolling.
  const hasPlugins = plugins.length > 0;
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (drag.current && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, [hasPlugins]);

  function move(from: number, to: number, keyboard = false) {
    if (from === to || !plugins[to]) return;
    const item = plugins[from];
    const next = ids.filter((id) => id !== item.id);
    next.splice(next.indexOf(plugins[to].id) + (to > from ? 1 : 0), 0, item.id);
    if (reorder(next)) {
      announce(t("{0} 已移至第 {1} 位", item.name, String(to + 1)));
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
  function release() {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  }
  function begin(
    el: HTMLButtonElement,
    pointer: number,
    y: number,
    from: number,
  ) {
    try {
      el.setPointerCapture(pointer);
    } catch {
      return;
    }
    drag.current = { pointer, startY: y, y, from, to: from };
  }
  function start(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    moved.current = false;
    release();
    if (plugins.length < 2) return;
    const el = e.currentTarget,
      pointer = e.pointerId;
    const h = {
      pointer,
      x: e.clientX,
      y: e.clientY,
      timer: window.setTimeout(() => {
        if (hold.current !== h) return;
        hold.current = null;
        if (!drag.current) begin(el, pointer, h.y, from);
        if (!drag.current || moved.current) return;
        // A long press never opens the page, even without moving.
        moved.current = true;
        mark({ from, to: from });
        navigator.vibrate?.(12);
      }, 450),
    };
    hold.current = h;
    // Mice and the grip drag at once; a finger on the icon waits.
    if (e.pointerType !== "touch" || (e.target as Element).closest(".grip"))
      begin(el, pointer, e.clientY, from);
  }
  function track(e: PointerEvent<HTMLButtonElement>) {
    const h = hold.current;
    if (
      h &&
      h.pointer === e.pointerId &&
      Math.hypot(e.clientX - h.x, e.clientY - h.y) > 8
    )
      release();
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!moved.current && Math.abs(e.clientY - d.startY) < 5) return;
    moved.current = true;
    d.y = e.clientY;
    aim(d);
  }
  function finish(e: PointerEvent<HTMLButtonElement>, commit: boolean) {
    if (hold.current?.pointer === e.pointerId) release();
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
        onContextMenu={sortable ? (e) => e.preventDefault() : undefined}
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
      <div role="group" aria-label={t("内置功能")} className="core-list">
        <small>{t("内置功能")}</small>
        {fixed.map((p) => button(p))}
      </div>
      {plugins.length > 0 && (
        <>
          <small>{t("插件")}</small>
          <div
            role="group"
            aria-label={t("插件")}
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
