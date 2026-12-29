"use client";
/**
 * One window's row of tabs, in the order the student has put them, then its
 * plus, which brings up the Library in a new one there. A tab can be dragged
 * along it, to the other window, or out to be a window of its own.
 *
 * It is one stop for the Tab key. The arrow keys move along it, Delete closes
 * the tab they are on, and the Menu key (or a right click) opens its menu.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { Glyph } from "./icons";
import { placeOf } from "./layout";
import { paneId } from "./Pane";
import { TabMenu, type WindowActions } from "./TabMenu";
import type { RowDrag } from "./useTabDrag";
import type { TabInfo } from "./WorkspaceContext";
import type { Side, Tab } from "./workspaceModel";

export interface TabRowProps {
  /** Its window: the place of it, and its side when there are two. */
  at: number;
  side: Side | null;
  /** The left window's share of the width. */
  share: number;
  /** It is the window being worked in. */
  inFront: boolean;
  tabs: Tab[];
  /** The one on the page. */
  active: string;
  describe: (tab: Tab) => TabInfo;
  drag: RowDrag;
  windows: WindowActions;
  onGo: (id: string, focus?: boolean) => void;
  onClose: (ids: string[], focus?: boolean) => void;
  onMove: (id: string, to: number) => void;
  /** Null when no tab was closed. */
  onReopen: (() => void) | null;
  /** The plus. */
  onNew: () => void;
}

const TAB = "relative h-8 box-border inline-flex items-center gap-1.5 border border-b-0 rounded-t-sm text-md select-none cursor-pointer";
const FRONT = "border-border text-ink-800 font-semibold";
const BEHIND = "border-transparent text-ink-600 font-medium hover:bg-bg-soft";
/** Of two windows, a line over the tab of the one being worked in. */
const IN_USE = "before:absolute before:inset-x-2 before:top-0 before:h-0.5 before:rounded-full before:bg-accent";
/** Covers the line under the row, so the tab and its page are one surface. */
const JOIN = "after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-inherit";

/** What a tab has to say, in a mark and in words. */
function Mark({ info }: { info: TabInfo }) {
  if (info.failed) {
    return (
      <span data-testid="workspace-tab-failed" className="shrink-0 grid place-items-center size-3.5 rounded-full bg-err text-bg-panel text-2xs font-bold">
        <span aria-hidden="true">!</span><span className="sr-only"> (not saved)</span>
      </span>
    );
  }
  if (info.writing) {
    return (
      <span data-testid="workspace-tab-writing" className="shrink-0 size-2 rounded-full bg-accent animate-pulse motion-reduce:animate-none">
        <span className="sr-only"> (Clov is writing)</span>
      </span>
    );
  }
  return null;
}

export function TabRow(props: TabRowProps) {
  const { at, side, share, inFront, tabs, active, describe, drag, windows, onGo, onClose, onMove, onReopen, onNew } = props;
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [menu, setMenu] = React.useState<{ id: string; x: number; y: number } | null>(null);

  const tabEl = React.useCallback((id: string) =>
    [...(rowRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
      .find(el => el.dataset.id === id), []);

  // The tab in front is always in sight.
  React.useEffect(() => {
    // All of it, with its close button.
    tabEl(active)?.closest("[data-tab]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length, tabEl]);

  const all = tabs.map(t => t.id);
  /** One Library tab and nothing else: there is nothing to close it for. */
  const last = !windows.two && tabs.length === 1 && tabs[0].view === "library";
  /** To a tab, with the focus staying in the row. */
  const step = (id: string | undefined) => {
    if (!id) return;
    onGo(id, false);
    tabEl(id)?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent, id: string) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const index = all.indexOf(id);
    const to: Record<string, () => void> = {
      ArrowRight: () => step(all[(index + 1) % all.length]),
      ArrowLeft: () => step(all[(index - 1 + all.length) % all.length]),
      Home: () => step(all[0]),
      End: () => step(all.at(-1)),
      Delete: () => {
        if (last) return;
        tabEl(all[index + 1] ?? all[index - 1])?.focus();
        onClose([id], false);
      },
    };
    if (!to[e.key]) return;
    e.preventDefault();
    to[e.key]();
  };
  const openMenu = (e: React.MouseEvent<HTMLElement>, id: string) => {
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setMenu({ id, x: box.left, y: box.bottom });
  };
  const tabProps = (id: string) => ({
    role: "tab",
    "data-id": id,
    "aria-selected": id === active,
    "aria-controls": id === active ? paneId(id) : undefined,
    tabIndex: id === active ? 0 : -1,
    onKeyDown: (e: React.KeyboardEvent) => onKeyDown(e, id),
    onClick: () => { if (!drag.wasDrag()) onGo(id); },
  } as const);

  return (
    <div
      data-testid={side === "right" ? "workspace-tabs-right" : "workspace-tabs"}
      data-window={at}
      className={cn("absolute top-0 z-30 h-9 box-border flex items-end gap-1 px-2 bg-bg-subtle border-b border-b-border", side && "rounded-t-md")}
      style={placeOf(side, share)}
    >
      <div
        ref={rowRef}
        role="tablist"
        aria-label={side ? `Open documents, ${side} window` : "Open documents"}
        onWheel={e => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}
        // One pixel over the line, for the front tab to cover it.
        className="min-w-0 h-9 -mb-px flex items-end gap-0.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
        style={drag.past ? { paddingRight: drag.past } : undefined}
      >
        {tabs.map((tab, index) => {
          const info = describe(tab);
          const front = tab.id === active;
          const shift = drag.shift(tab.id, index);
          return (
            <div
              key={tab.id}
              data-tab={tab.id}
              role="presentation"
              title={info.name}
              onPointerDown={e => drag.onPointerDown(e, tab.id)}
              onContextMenu={e => openMenu(e, tab.id)}
              onAuxClick={e => { if (e.button === 1) { e.preventDefault(); onClose([tab.id]); } }}
              // A middle press would start the browser's scrolling.
              onMouseDown={e => { if (e.button === 1) e.preventDefault(); }}
              className={cn(
                TAB, "group w-55 shrink min-w-30 pr-1", last && "w-auto min-w-0 pr-3", front ? [FRONT, "bg-bg-panel", JOIN] : BEHIND,
                front && side && (inFront ? IN_USE : "text-ink-600 font-medium"),
                drag.lifted === tab.id && "opacity-50",
                drag.dragging === tab.id
                  ? "z-2 bg-bg-panel border-border shadow-md"
                  : drag.dragging && "[transition:transform_var(--dur-fast)_var(--ease)] motion-reduce:transition-none",
              )}
              style={shift ? { transform: `translateX(${shift}px)` } : undefined}
            >
              <button
                type="button"
                {...tabProps(tab.id)}
                data-testid={`workspace-tab-${tab.id}`}
                aria-keyshortcuts="Delete"
                className="min-w-0 flex-1 h-full pl-2.5 pr-0 flex items-center gap-1.5 border-0 bg-transparent text-inherit [font:inherit] text-left cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent rounded-t-sm"
              >
                <Glyph of={tab.view} />
                <span className="min-w-0 truncate">{info.name ?? "Opening…"}</span>
                {tab.view === "notes" && <span className="sr-only"> notes</span>}
                <Mark info={info} />
              </button>
              {/* For the pointer only: the tab itself closes with Delete, and
                  its menu has Close. A tab may not hold a second control. */}
              {!last && <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                data-testid={`workspace-close-${tab.id}`}
                onClick={() => { if (!drag.wasDrag()) onClose([tab.id]); }}
                className={cn("shrink-0 size-5.5 grid place-items-center border-0 rounded-xs bg-transparent text-ink-600 cursor-pointer hover:bg-bg-soft", !front && "invisible group-hover:visible")}
              >
                <Glyph of="close" size={12} />
              </button>}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onNew}
        title={inFront ? "New tab (Alt+T)" : "New tab"}
        aria-label={side ? `New tab, ${side} window` : "New tab"}
        aria-keyshortcuts={inFront ? "Alt+T" : undefined}
        data-testid={side === "right" ? "workspace-add-right" : "workspace-add"}
        className="sapHoverWarm shrink-0 size-7 mb-0.5 grid place-items-center border-0 rounded-sm bg-transparent text-ink-600 cursor-pointer"
      >
        <Glyph of="plus" />
      </button>

      {menu && (
        <TabMenu
          at={menu}
          tabs={tabs}
          windows={windows}
          onDone={() => { const id = menu.id; setMenu(null); (tabEl(id) ?? tabEl(active))?.focus(); }}
          onClose={onClose}
          onMove={onMove}
          onReopen={onReopen}
        />
      )}
    </div>
  );
}
