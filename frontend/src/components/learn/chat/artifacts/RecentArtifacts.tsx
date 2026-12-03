"use client";
// The chat home's "Recent artifacts" (Chat.dc.html): a card with one row of
// three tiles. Nothing when there is nothing yet. While the course's reads are
// out, its skeleton holds the room the card took last time (recentShape.ts).
import React from "react";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { ArtifactTile, TILE, TILE_KIND, TILE_TITLE } from "./ArtifactTile";
import type { Artifact } from "./model";
import { RECENT_MAX, type RecentShape } from "./recentShape";

export { RECENT_MAX };

const CARD = "card flex flex-col gap-3 px-[22px] py-[18px]";
/** One row: three tiles, or two on a phone (the third is not shown there). */
const GRID = "grid grid-cols-3 gap-2.5 max-md:grid-cols-2 max-md:[&>*:nth-child(n+3)]:hidden";
const TITLE = "Recent artifacts";
/** A tile's miniature (Thumb's `h-28`), and the bars standing in for its text. */
const THUMB_H = 112;
const TITLE_BAR_H = 12;
const KIND_BAR_H = 10;
/** A bar standing in for a line of text. The no-break space is set in the
 *  line's own type, so the line is exactly as tall as the text it stands for. */
function Line({ className, width, height }: { className: string; width: string; height: number }) {
  return (
    <span className={cn(className, "relative")}>
      {"\u00a0"}
      <Skeleton width={width} height={height} className="absolute top-1/2 left-1 -translate-y-1/2" />
    </span>
  );
}

export function RecentArtifacts({ artifacts, onOpen }: { artifacts: readonly Artifact[]; onOpen: (a: Artifact) => void }) {
  if (artifacts.length === 0) return null;
  return (
    <section className={CARD} aria-label={TITLE} data-testid="chat-home-recent-artifacts">
      <span className="label-micro">{TITLE}</span>
      <div className={GRID}>
        {artifacts.slice(0, RECENT_MAX).map((a) => <ArtifactTile key={a.id} a={a} flat onOpen={() => onOpen(a)} />)}
      </div>
    </section>
  );
}

/** The card while the course's artifacts load: a tile per remembered tile, each
 *  the height of the real one. Nothing when the card was empty last time. */
export function RecentArtifactsSkeleton({ shape }: { shape: RecentShape }) {
  if (shape.length === 0) return null;
  return (
    <section className={CARD} aria-label={TITLE} aria-busy="true" data-testid="chat-home-recent-skeleton">
      <span className="label-micro">{TITLE}</span>
      <div className={GRID} aria-hidden="true">
        {shape.slice(0, RECENT_MAX).map((kind, i) => (
          <div key={i} className={TILE}>
            <Skeleton height={THUMB_H} radius="var(--r-md)" className="mb-1" />
            <Line className={TILE_TITLE} width={i % 2 ? "55%" : "70%"} height={TITLE_BAR_H} />
            {kind && <Line className={TILE_KIND} width="35%" height={KIND_BAR_H} />}
          </div>
        ))}
      </div>
    </section>
  );
}
