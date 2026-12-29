/** Where the windows are. In CSS, so that they follow the browser's by themselves. */
import type React from "react";

import type { Side } from "./workspaceModel";

/** The least width a window can have. */
export const LEAST = 420;
/** Between two windows. */
export const GAP = 8;

/** The left window's width. */
export const leftWidth = (share: number) =>
  `clamp(${LEAST}px, calc(${share * 100}% - ${GAP / 2}px), calc(100% - ${LEAST + GAP}px))`;

/** For an absolutely placed box: all of the width, or one window's. */
export function placeOf(side: Side | null, share: number): React.CSSProperties {
  if (side === "left") return { left: 0, width: leftWidth(share) };
  if (side === "right") return { left: `calc(${leftWidth(share)} + ${GAP}px)`, right: 0 };
  return { left: 0, right: 0 };
}
