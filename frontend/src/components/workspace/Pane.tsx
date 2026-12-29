"use client";
/**
 * One tab's page. A tab that is not in front stays where it is, out of sight
 * and out of reach (`inert`), so it comes back exactly as it was left: how far
 * it was scrolled, where the caret was, and with Clov still writing.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { PaneContext } from "./WorkspaceContext";

interface Props {
  id: string;
  label: string;
  active: boolean;
  /** Whether the tab was brought to the front to be worked in. */
  takeFocus: () => boolean;
  children: React.ReactNode;
}

export const paneId = (id: string) => `workspace-pane-${id}`;

export function Pane({ id, label, active, takeFocus, children }: Props) {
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
    const back = left.current;
    if (!back?.el.isConnected) { pane.focus({ preventScroll: true }); return; }
    back.el.focus({ preventScroll: true });
    if (back.range?.startContainer.isConnected) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(back.range);
    }
  }, [active, takeFocus]);

  const context = React.useMemo(() => ({ id, active }), [id, active]);
  return (
    <div
      ref={ref}
      id={paneId(id)}
      data-workspace-pane=""
      data-testid={`workspace-pane-${id}`}
      role="tabpanel"
      aria-label={label}
      tabIndex={-1}
      inert={!active}
      onBlur={e => {
        const el = e.target as HTMLElement;
        if (el === e.currentTarget) return;
        const sel = window.getSelection();
        const range = sel?.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
        left.current = { el, range };
      }}
      // Isolated, and under the tab in front: nothing in it can show through.
      className={cn("absolute inset-0 isolate flex flex-col outline-none [--notes-arrive:0ms]", active ? "z-1" : "z-0 invisible")}
    >
      <PaneContext.Provider value={context}>{children}</PaneContext.Provider>
    </div>
  );
}
