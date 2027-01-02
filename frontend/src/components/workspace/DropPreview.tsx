"use client";
/**
 * What is shown while a tab is held out of its row: where it would go, and the
 * tab under the pointer. At an edge of the only window, that is the two windows
 * as they will be; of one of several, the new one; in the middle of a page, all
 * of it; in a row, the place.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { Glyph } from "./icons";
import { pagePlace, placeOf, WHOLE } from "./layout";
import type { Lift } from "./useTabDrag";
import type { TabInfo } from "./WorkspaceContext";
import { split, tabOf, windowOf, type Edge, type Tab, type Workspace } from "./workspaceModel";

type Describe = (tab: Tab) => TabInfo;

const CHIP = "inline-flex items-center gap-1.5 max-w-[80%] h-8 px-3 rounded-md border bg-bg-panel text-md font-semibold";
const LANDS = "size-full grid place-items-center rounded-md border-2 border-dashed border-accent bg-sap-100";

function Chip({ tab, describe, className, style }: { tab: Tab; describe: Describe; className: string; style?: React.CSSProperties }) {
  return (
    <span className={cn(CHIP, className)} style={style}>
      <Glyph of={tab.view} />
      <span className="truncate">{describe(tab).name ?? "Document"}</span>
    </span>
  );
}

/** The new window, and beside the only one there was, that one too. */
function Split({ w, tab, edge, window, describe }: { w: Workspace; tab: Tab; edge: Edge; window: number; describe: Describe }) {
  const after = split(w, tab.id, edge, window);
  const mine = windowOf(after, tab.id);
  return after.windows.map((win, i) => (i === mine || w.windows.length === 1) && (
    <div key={win.id} className="absolute p-2" style={placeOf(after, i)}>
      <div className={cn(LANDS, i !== mine && "border-border bg-transparent")}>
        <Chip
          tab={tabOf(after, win.active)!} describe={describe}
          className={i === mine ? "border-accent text-ink-800" : "border-border text-ink-600"}
        />
      </div>
    </div>
  ));
}

export function DropPreview({ lift, w, describe }: { lift: Lift; w: Workspace; describe: Describe }) {
  const tab = tabOf(w, lift.id);
  const { target } = lift;
  if (!tab) return null;
  return (
    <>
      {target && (
        <div
          data-testid="workspace-drop"
          data-in={target.kind}
          data-edge={target.kind === "edge" ? target.edge : undefined}
          data-at={target.window}
          className={cn(
            "z-40 cursor-grabbing", target.kind === "edge" ? "absolute" : "fixed",
            // The only window's page fades, for the two it will be.
            target.kind === "edge" ? w.windows.length === 1 && "bg-bg-panel/85" : target.kind === "page" && "p-2",
          )}
          style={target.kind !== "edge" ? { ...target.box } : w.windows.length === 1 ? pagePlace(WHOLE) : WHOLE}
        >
          {target.kind === "row" && <div className="size-full rounded-full bg-accent" />}
          {target.kind === "page" && (
            <div className={LANDS}><Chip tab={tab} describe={describe} className="border-accent text-ink-800" /></div>
          )}
          {target.kind === "edge" && <Split w={w} tab={tab} edge={target.edge} window={target.window} describe={describe} />}
        </div>
      )}
      <Chip
        tab={tab} describe={describe}
        className="fixed z-41 max-w-55 border-border text-ink-800 shadow-md pointer-events-none"
        style={{ left: lift.x + 12, top: lift.y + 12 }}
      />
    </>
  );
}
