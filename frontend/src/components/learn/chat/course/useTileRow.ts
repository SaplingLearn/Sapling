"use client";
import { useLayoutEffect, useState } from "react";

// The course page's Artifacts section shows one row of tiles (owner,
// 2026-12-03): as many as the page's main column fits, so a wide window shows
// more and a phone shows two; "All artifacts" opens the rest. The count comes
// from the column's measured width, so the row is always full and never wraps.

/** A tile's narrowest width (11rem), and the gap between tiles (`gap-3`). */
export const TILE_MIN_W = 176;
export const TILE_GAP = 12;
/** A phone still shows two; no window shows more than six. */
export const TILE_COLS_MIN = 2;
export const TILE_COLS_MAX = 6;
/** Before the column is measured (and where nothing measures). */
export const TILE_COLS_DEFAULT = 4;

/** How many tiles fit one row of a column `width` px wide. */
export function tileColumns(width: number): number {
  if (!(width > 0)) return TILE_COLS_DEFAULT;
  const fit = Math.floor((width + TILE_GAP) / (TILE_MIN_W + TILE_GAP));
  return Math.min(TILE_COLS_MAX, Math.max(TILE_COLS_MIN, fit));
}

/** `[attach, columns]`: `attach` is the callback ref for the column the row
 *  fills; `columns` is how many tiles fit it. */
export function useTileRow<T extends HTMLElement>(): [attach: (el: T | null) => void, columns: number] {
  const [el, setEl] = useState<T | null>(null);
  const [columns, setColumns] = useState(TILE_COLS_DEFAULT);
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => setColumns(tileColumns(el.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, columns];
}
