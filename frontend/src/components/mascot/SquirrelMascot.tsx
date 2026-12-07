import React from "react";
import { cn } from "@/lib/cn";

/**
 * Sapling's squirrel, in one of its poses. The drawings live in
 * `public/art/mascot/` (flat SVG, transparent, no text). Every pose shares
 * one scale, so two poses drawn at the same `height` show the squirrel at the
 * same size; only the frame around it changes.
 */
export const SQUIRREL_POSES = {
  stand: { w: 392.7, h: 489.6 },
  wave: { w: 446.4, h: 489.6 },
  cheer: { w: 444, h: 508.8 },
  point: { w: 458.5, h: 489.6 },
  acorn: { w: 392.7, h: 489.6 },
  read: { w: 392.7, h: 489.6 },
  think: { w: 392.7, h: 489.6 },
  sad: { w: 393.6, h: 382.5 },
  leap: { w: 557, h: 463.6 },
  sleep: { w: 457.3, h: 259.9 },
  peek: { w: 389.5, h: 296 },
  lean: { w: 404.6, h: 451.3 },
} as const;

export type SquirrelPose = keyof typeof SQUIRREL_POSES;

export function squirrelSrc(pose: SquirrelPose): string {
  return `/art/mascot/squirrel-${pose}.svg`;
}

/** The width a pose takes at `height`, so the image reserves its box before it loads. */
export function squirrelWidth(pose: SquirrelPose, height: number): number {
  const { w, h } = SQUIRREL_POSES[pose];
  return Math.round((height * w) / h);
}

/**
 * The squirrel as an image. Decorative by default (empty alt, hidden from
 * assistive tech): it sits beside words that already say what it means.
 * Pass `label` when the squirrel carries meaning of its own.
 */
export function SquirrelMascot({
  pose,
  height,
  label,
  className,
}: {
  pose: SquirrelPose;
  /** The image's height in CSS pixels. */
  height: number;
  label?: string;
  className?: string;
}) {
  const width = squirrelWidth(pose, height);
  return (
    <img
      src={squirrelSrc(pose)}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      width={width}
      height={height}
      decoding="async"
      draggable={false}
      data-testid="squirrel-mascot"
      data-pose={pose}
      className={cn("block shrink-0 select-none", className)}
      style={{ width, height }}
    />
  );
}
