"use client";
/**
 * One tab's page. A tab that is not in front stays where it is, out of sight
 * and out of reach (`inert`), so it comes back exactly as it was left: how far
 * it was scrolled, where the caret was, and with Clov still writing.
 *
 * Two can be side by side. The one last clicked in, or typed in, is in front:
 * the address, the keys and the row follow it.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { PaneContext } from "./WorkspaceContext";
import type { Side } from "./workspaceModel";

/** The least width a side can have. */
export const LEAST = 420;

/** The left side's width. In CSS, so that it follows the window by itself. */
export const leftWidth = (share: number) => `clamp(${LEAST}px, ${share * 100}%, calc(100% - ${LEAST}px))`;

interface Props {
  id: string;
  label: string;
  active: boolean;
  /** Its side of the page, when another tab is beside it. */
  side: Side | null;
  /** The left side's share of the width. */
  share: number;
  /** It was clicked in or typed in. `focus`: the focus is not in it yet. */
  onFront: (id: string, focus: boolean) => void;
  /** Whether the tab was brought to the front to be worked in. */
  takeFocus: () => boolean;
  children: React.ReactNode;
}

export const paneId = (id: string) => `workspace-pane-${id}`;

export function Pane({ id, label, active, side, share, onFront, takeFocus, children }: Props) {
  const shown = active || side !== null;
  const ref = React.useRef<HTMLDivElement>(null);
  /** Where the focus, and the caret in a text, were when it was left. */
  const left = React.useRef<{ el: HTMLElement; range: Range | null } | null>(null);

  React.useEffect(() => {
    const pane = ref.current;
    if (!active || !pane) return;
    const at = document.activeElement;
    // Focus in a page that just went out of sight has nowhere to be.
    const stray = !at || at === document.body || !!at.closest("[inert]");
    if (!takeFocus() && !stray) return;
    if (at && pane.contains(at)) return;
    const back = left.current;
    if (!back?.el.isConnected) { pane.focus({ preventScroll: true }); return; }
    back.el.focus({ preventScroll: true });
    if (back.range?.startContainer.isConnected) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(back.range);
    }
  }, [active, takeFocus]);

  const half = side !== null;
  const context = React.useMemo(() => ({ id, active, half }), [id, active, half]);
  const place = side === "left" ? { right: "auto", width: leftWidth(share) }
    : side === "right" ? { left: leftWidth(share) } : undefined;
  return (
    <div
      ref={ref}
      id={paneId(id)}
      data-workspace-pane=""
      data-half={half ? "" : undefined}
      data-testid={`workspace-pane-${id}`}
      role="tabpanel"
      aria-label={label}
      tabIndex={-1}
      inert={!shown}
      onPointerDownCapture={active ? undefined : () => onFront(id, true)}
      onFocusCapture={active ? undefined : () => onFront(id, false)}
      onBlur={e => {
        const el = e.target as HTMLElement;
        if (el === e.currentTarget) return;
        const sel = window.getSelection();
        const range = sel?.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
        left.current = { el, range };
      }}
      // Isolated, and under the tab in front: nothing in it can show through.
      className={cn(
        "absolute inset-0 isolate flex flex-col outline-none [--notes-arrive:0ms]", shown ? "z-1" : "z-0 invisible",
        // Of two, a line over the one that is being worked in.
        half && active && "after:absolute after:inset-x-0 after:top-0 after:z-50 after:h-0.5 after:bg-accent after:pointer-events-none",
      )}
      style={place}
    >
      <PaneContext.Provider value={context}>{children}</PaneContext.Provider>
    </div>
  );
}
