"use client";
/**
 * What is shown while a tab is held out of its row: where it would go, and the
 * tab under the pointer. On the page of the only window, that is the two windows
 * as they will be; on the other window's, all of it; in its row, the place.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { Glyph } from "./icons";
import { placeOf } from "./layout";
import type { Lift, Target } from "./useTabDrag";
import type { TabInfo } from "./WorkspaceContext";
import { split, tabOf, type Side, type Tab, type Workspace } from "./workspaceModel";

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

/** The two windows there will be. */
function Sides({ w, tab, side, describe }: { w: Workspace; tab: Tab; side: Side; describe: Describe }) {
  const after = split(w, tab.id, side);
  const sides = ["left", "right"] as const;
  return sides.map((name, i) => {
    const win = after.windows[i];
    return (
      <div key={name} className="absolute inset-y-0 p-2" style={placeOf(name, after.share)}>
        <div className={cn(LANDS, name !== side && "border-border bg-transparent")}>
          <Chip
            tab={tabOf(after, win.active)!} describe={describe}
            className={name === side ? "border-accent text-ink-800" : "border-border text-ink-600"}
          />
        </div>
      </div>
    );
  });
}

function Landing({ target, w, tab, describe }: { target: Target; w: Workspace; tab: Tab; describe: Describe }) {
  if (target.kind === "row") return <div className="size-full rounded-full bg-accent" />;
  if (target.kind === "side") return <Sides w={w} tab={tab} side={target.side} describe={describe} />;
  return (
    <div className="size-full p-2">
      <div className={LANDS}><Chip tab={tab} describe={describe} className="border-accent text-ink-800" /></div>
    </div>
  );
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
          data-side={target.kind === "side" ? target.side : target.window ? "right" : "left"}
          data-in={target.kind}
          className={cn("fixed z-40 cursor-grabbing", target.kind !== "row" && "bg-bg-panel/85")}
          style={{ ...target.box }}
        >
          <Landing target={target} w={w} tab={tab} describe={describe} />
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
