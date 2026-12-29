"use client";
/**
 * The row of open tabs above the page, in the order the student has put them,
 * then the plus, which brings up the Library in a new one.
 *
 * Two tabs shown side by side are joined into one here, and come to the front
 * together. A tab held over the page goes beside what is there.
 *
 * It is one stop for the Tab key. The arrow keys move along it, Delete closes
 * the tab they are on, and the Menu key (or a right click) opens its menu.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { DropSides } from "./DropSides";
import { Glyph } from "./icons";
import { paneId } from "./Pane";
import { TabMenu } from "./TabMenu";
import { useTabDrag } from "./useTabDrag";
import type { TabInfo } from "./WorkspaceContext";
import { partnerOf, sideOf, type Side, type Tab, type Workspace } from "./workspaceModel";

export interface TabRowProps {
  w: Workspace;
  describe: (tab: Tab) => TabInfo;
  onGo: (id: string, focus?: boolean) => void;
  onClose: (ids: string[], focus?: boolean) => void;
  onMove: (id: string, to: number) => void;
  onReopen: () => void;
  /** The plus. */
  onNew: () => void;
  /** The page under the row, for a tab to be dropped on. */
  pageRef: React.RefObject<HTMLElement | null>;
  /** Whether there is room for two tabs side by side. */
  canSplit: boolean;
  onPutBeside: (id: string, side: Side) => void;
  onSeparate: (id: string) => void;
}

const TAB = "relative h-8 box-border inline-flex items-center gap-1.5 border border-b-0 rounded-t-sm text-md select-none cursor-pointer";
const FRONT = "border-border text-ink-800 font-semibold";
const BEHIND = "border-transparent text-ink-600 font-medium hover:bg-bg-soft";
/** On the page beside the one in front. */
const BESIDE = "border-border text-ink-600 font-medium";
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
  const { w, describe, onGo, onClose, onMove, onReopen, onNew, pageRef, canSplit, onPutBeside, onSeparate } = props;
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [menu, setMenu] = React.useState<{ id: string; x: number; y: number } | null>(null);
  const drag = useTabDrag(rowRef, onMove, canSplit ? pageRef : null, onPutBeside);

  const tabEl = React.useCallback((id: string) =>
    [...(rowRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
      .find(el => el.dataset.id === id), []);

  // The tab in front is always in sight.
  React.useEffect(() => {
    // All of it, with its close button.
    tabEl(w.active)?.closest("[data-tab]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [w.active, w.tabs.length, tabEl]);

  const all = w.tabs.map(t => t.id);
  /** One Library tab alone in the row: there is nothing to close it for. */
  const last = w.tabs.length === 1 && w.tabs[0].view === "library";
  /** To a tab, with the focus staying in the row. */
  const step = (id: string | undefined) => {
    if (!id) return;
    onGo(id, false);
    tabEl(id)?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent, id: string) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const at = all.indexOf(id);
    const to: Record<string, () => void> = {
      ArrowRight: () => step(all[(at + 1) % all.length]),
      ArrowLeft: () => step(all[(at - 1 + all.length) % all.length]),
      Home: () => step(all[0]),
      End: () => step(all.at(-1)),
      Delete: () => {
        if (last) return;
        tabEl(all[at + 1] ?? all[at - 1])?.focus();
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
  const inFront = canSplit ? partnerOf(w, w.active)?.id : undefined;
  const nameOf = (tab: Tab | null) => (tab && canSplit ? describe(tab).name : undefined);
  const tabProps = (id: string) => ({
    role: "tab",
    "data-id": id,
    "aria-selected": id === w.active,
    "aria-controls": id === w.active || id === inFront ? paneId(id) : undefined,
    "aria-description": nameOf(partnerOf(w, id)) && `Side by side with ${nameOf(partnerOf(w, id))}`,
    tabIndex: id === w.active ? 0 : -1,
    onKeyDown: (e: React.KeyboardEvent) => onKeyDown(e, id),
    onClick: () => { if (!drag.wasDrag()) onGo(id); },
  } as const);

  return (
    <div data-testid="workspace-tabs" className="relative z-30 shrink-0 h-9 flex items-end gap-1 px-2 bg-bg-subtle border-b border-b-border">
      <div
        ref={rowRef}
        role="tablist"
        aria-label="Open documents"
        onWheel={e => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}
        // One pixel over the line, for the front tab to cover it.
        className="min-w-0 h-9 -mb-px flex items-end gap-0.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
        style={drag.past ? { paddingRight: drag.past } : undefined}
      >
        {w.tabs.map((tab, index) => {
          const info = describe(tab);
          const front = tab.id === w.active;
          const side = canSplit ? sideOf(w, tab.id) : null;
          const paired = side && !drag.dragging;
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
                TAB, "group w-55 shrink min-w-30 pr-1", last && "w-auto min-w-0 pr-3", front ? [FRONT, "bg-bg-panel", JOIN] : tab.id === inFront ? [BESIDE, "bg-bg-panel", JOIN] : BEHIND,
                paired && "border-border",
                paired && (side === "left" ? "rounded-tr-none border-r-0" : "rounded-tl-none -ml-0.5"),
                drag.lift?.id === tab.id && "opacity-50",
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
        title="New tab (Alt+T)"
        aria-label="New tab"
        aria-keyshortcuts="Alt+T"
        data-testid="workspace-add"
        className="sapHoverWarm shrink-0 size-7 mb-0.5 grid place-items-center border-0 rounded-sm bg-transparent text-ink-600 cursor-pointer"
      >
        <Glyph of="plus" />
      </button>

      {drag.lift && <DropSides lift={drag.lift} w={w} describe={describe} />}
      {menu && (
        <TabMenu
          at={menu}
          canSplit={canSplit}
          onPutBeside={onPutBeside}
          onSeparate={onSeparate}
          w={w}
          onDone={() => { const id = menu.id; setMenu(null); (tabEl(id) ?? tabEl(w.active))?.focus(); }}
          onClose={onClose}
          onMove={onMove}
          onReopen={onReopen}
        />
      )}
    </div>
  );
}
