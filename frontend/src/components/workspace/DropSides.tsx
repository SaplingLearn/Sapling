"use client";
/**
 * What the page shows while a tab is held over it: the two sides as they will
 * be, with the one the tab lands on filled in, and the tab under the pointer.
 */
import React from "react";

import { cn } from "@/lib/cn";

import { Glyph } from "./icons";
import { leftWidth } from "./Pane";
import type { Lift } from "./useTabDrag";
import type { TabInfo } from "./WorkspaceContext";
import { pairOf, putBeside, sideOf, type Side, type Tab, type Workspace } from "./workspaceModel";

const CHIP = "inline-flex items-center gap-1.5 max-w-[80%] h-8 px-3 rounded-md border text-md font-semibold";

export function DropSides({ lift, w, describe }: { lift: Lift; w: Workspace; describe: (tab: Tab) => TabInfo }) {
  const after = putBeside(w, lift.id, lift.side);
  const pair = pairOf(after, lift.id);
  if (!pair) return null;
  const on = (side: Side) => after.tabs.find(t => pair.ids.includes(t.id) && sideOf(after, t.id) === side)!;
  const held = on(lift.side);
  const { left, top, width, height } = lift.page;
  return (
    <>
      <div
        data-testid="workspace-drop"
        data-side={lift.side}
        className="fixed flex cursor-grabbing bg-bg-panel/85"
        style={{ left, top, width, height }}
      >
        {(["left", "right"] as const).map(side => (
          <div
            key={side}
            style={side === "left" ? { width: leftWidth(pair.share) } : undefined}
            className={cn("p-2", side === "right" && "flex-1 min-w-0")}
          >
            <div className={cn(
              "size-full grid place-items-center rounded-md border-2 border-dashed",
              side === lift.side ? "border-accent bg-sap-100" : "border-border",
            )}
            >
              <span className={cn(CHIP, "bg-bg-panel", side === lift.side ? "border-accent text-ink-800" : "border-border text-ink-600")}>
                <Glyph of={on(side).view} />
                <span className="truncate">{describe(on(side)).name ?? "Document"}</span>
              </span>
            </div>
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className={cn(CHIP, "fixed z-1 max-w-55 bg-bg-panel border-border text-ink-800 shadow-md pointer-events-none")}
        style={{ left: lift.x + 12, top: lift.y + 12 }}
      >
        <Glyph of={held.view} />
        <span className="truncate">{describe(held).name ?? "Document"}</span>
      </div>
    </>
  );
}
