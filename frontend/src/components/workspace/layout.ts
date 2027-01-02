/**
 * Where the windows are: two columns at most, two windows at most in each. In
 * CSS, so that they follow the browser's window by themselves.
 */
import type { Workspace } from "./workspaceModel";

/** The least a window can have. */
export const LEAST = { x: 420, y: 240 } as const;
export type Axis = keyof typeof LEAST;
/** A row of tabs is this high (h-9). */
const ROW = "36px";

type Windows = Pick<Workspace, "windows" | "share" | "rows">;
/** For an absolutely placed box, from each side of the whole. */
export interface Place { left: string; right: string; top: string; bottom: string }

/** The line between two, from the left or the top. */
export const lineAt = (share: number, axis: Axis) =>
  `clamp(${LEAST[axis]}px, ${share * 100}%, calc(100% - ${LEAST[axis]}px))`;

export const columns = (w: Windows) => new Set(w.windows.map(win => win.col)).size;
/** The windows of a column, from the top. */
export const inColumn = (w: Windows, col: number) => w.windows.filter(win => win.col === col);

export function placeOf(w: Windows, at: number): Place {
  const win = w.windows[at];
  const column = inColumn(w, win.col);
  const [x, y] = [lineAt(w.share, "x"), lineAt(w.rows[win.col], "y")];
  const two = columns(w) > 1;
  const lower = column[1] === win;
  return {
    left: win.col ? x : "0px",
    right: two && !win.col ? `calc(100% - ${x})` : "0px",
    top: lower ? y : "0px",
    bottom: column.length > 1 && !lower ? `calc(100% - ${y})` : "0px",
  };
}

export const WHOLE: Place = { left: "0px", right: "0px", top: "0px", bottom: "0px" };

/** A window's row of tabs, and the page under it. */
export const rowPlace = ({ left, right, top }: Place) => ({ left, right, top });
export const pagePlace = (place: Place) => ({ ...place, top: `calc(${place.top} + ${ROW})` });

/** What a window is called: "left", "top right"; empty when it is the only one. */
export function nameOf(w: Windows, at: number): string {
  const win = w.windows[at];
  const column = inColumn(w, win.col);
  return [
    column.length > 1 && (column[0] === win ? "top" : "bottom"),
    columns(w) > 1 && (win.col ? "right" : "left"),
  ].filter(Boolean).join(" ");
}
