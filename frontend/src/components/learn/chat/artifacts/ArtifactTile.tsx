"use client";
// An artifact in a gallery (Chat.dc.html `.x-gitem`): its miniature, its
// title, and its kind when the title doesn't already say it.
import React from "react";
import { cn } from "@/lib/cn";
import { KIND, leanKind, type Artifact } from "./model";
import { Thumb } from "./Thumb";

/** The design's pill (`.x-pill`): Make something's kinds, a set-up's choices. */
export const PILL = "inline-flex items-center gap-1.5 rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm leading-[1.3] font-medium text-text-dim transition-colors hover:border-accent-border hover:text-text aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-fg";

/** A tile's frame; the home's skeleton tiles share it (RecentArtifacts). */
export const TILE = "flex flex-col items-stretch gap-1 rounded-[14px] border border-border bg-bg-panel p-2 pb-3 text-left font-sans";
/** A tile's title and kind lines. */
export const TILE_TITLE = "px-1 text-base font-semibold";
export const TILE_KIND = "px-1 text-sm text-text-muted";

export function ArtifactTile({ a, onOpen, flat = false }: { a: Artifact; onOpen: () => void; flat?: boolean }) {
  const kind = leanKind(a.title, KIND[a.kind].label);
  return (
    <button type="button" onClick={onOpen} data-testid={`artifact-row-${a.id}`}
      className={cn(TILE, "transition-colors hover:border-accent", !flat && "shadow-sm")}>
      <Thumb a={a} className="mb-1 w-full" />
      <span className={TILE_TITLE}>{a.title}</span>
      {kind && <span className={TILE_KIND}>{kind}</span>}
    </button>
  );
}
