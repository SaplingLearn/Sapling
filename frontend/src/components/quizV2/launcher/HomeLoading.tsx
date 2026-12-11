"use client";

/**
 * The quiz home while its concepts are read: the same five tiles in the same
 * places, in outline, so nothing moves when the data lands.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";

import { BENTO, CARD, TILE } from "./homeKit";

/** A tile's title, at the title's own height. */
const Title = ({ width }: { width: number }) => <Skeleton width={width} height={24} />;

/** A labelled field: the label, then the control. */
function GhostField() {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Skeleton width={92} height={14} />
      <Skeleton height={36} />
    </div>
  );
}

/** One of the two small cards: a figure, and what sits at its foot. */
function GhostFigure({ className, title, foot }: { className: string; title: number; foot: React.ReactNode }) {
  return (
    <div className={cn(CARD, className)}>
      <Title width={title} />
      <Skeleton width={120} height={34} />
      <div className="mt-auto">{foot}</div>
    </div>
  );
}

export function HomeLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Getting your concepts"
      className={BENTO}
      data-testid="quiz-v2-home-loading"
    >
      <div className={cn(CARD, TILE.start)}>
        <Title width={132} />
        <GhostField />
        <div className="grid gap-4 sm:grid-cols-2">
          <GhostField />
          <GhostField />
        </div>
        <div className="flex justify-end gap-2">
          <Skeleton width={124} height={40} />
          <Skeleton width={108} height={40} />
        </div>
      </div>
      <GhostFigure className={TILE.due} title={148} foot={<Skeleton width={124} height={40} />} />
      <GhostFigure
        className={TILE.mastery}
        title={128}
        foot={
          <div className="flex flex-col gap-2">
            <Skeleton height={6} radius={999} />
            <Skeleton width={150} height={13} />
          </div>
        }
      />
      <div className={cn(CARD, TILE.map, "min-h-80")}>
        <Title width={104} />
        {/* A row, so the block stretches to the tile's height. */}
        <div className="flex min-h-0 flex-1">
          <Skeleton height="auto" radius="var(--r-md)" />
        </div>
      </div>
      <div className={cn(CARD, TILE.history)}>
        <Title width={84} />
        {["40%", "52%"].map((width) => (
          <div key={width} className="flex items-center gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton width={width} height={14} />
              <Skeleton width={112} height={12} />
            </div>
            <Skeleton width={36} height={14} />
          </div>
        ))}
      </div>
    </div>
  );
}
