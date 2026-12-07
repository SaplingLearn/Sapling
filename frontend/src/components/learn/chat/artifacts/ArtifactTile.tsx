"use client";
// An artifact in a gallery (Chat.dc.html `.x-gitem`): its miniature, its
// title, and its kind when the title doesn't already say it.
import React from "react";
import { cn } from "@/lib/cn";
import { KIND, leanKind, type Artifact } from "./model";
import { Thumb } from "./Thumb";

/** A tile's frame; the home's skeleton tiles share it (RecentArtifacts). */
export const TILE = "flex min-w-0 flex-col items-stretch gap-1 overflow-hidden rounded-[--spacing(3.5)] border border-border bg-bg-panel p-2 pb-3 text-left font-sans";
/** A tile's title and kind lines. */
export const TILE_TITLE = "px-1 text-base font-semibold";
export const TILE_KIND = "px-1 text-sm text-text-muted";

export function ArtifactTile({ a, onOpen, flat = false }: { a: Artifact; onOpen: () => void; flat?: boolean }) {
  const kind = leanKind(a.title, KIND[a.kind].label);
  return (
    <button type="button" onClick={onOpen} data-testid={`artifact-row-${a.id}`}
      className={cn(TILE, "transition-colors hover:border-accent", !flat && "shadow-sm")}>
      <Thumb a={a} className="mb-1 w-full" />
      <span className={cn(TILE_TITLE, "line-clamp-2")} title={a.title}>{a.title}</span>
      {kind && <span className={TILE_KIND}>{kind}</span>}
    </button>
  );
}
