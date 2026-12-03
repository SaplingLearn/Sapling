import { useSyncExternalStore } from "react";
import { KIND, leanKind, type Artifact } from "./model";

// The home's Recent artifacts card, as it last looked on this browser: how
// many tiles it had and which carried a kind line under the title. The card
// sits under a block that is centred in the page, so a card arriving after the
// course's reads moved the greeting and the box up; the skeleton shown while
// they load takes the remembered shape, and the page stays where it is.

/** How many the home shows: two rows of three. */
export const RECENT_MAX = 6;

/** One entry per tile: whether a kind line sits under its title. */
export type RecentShape = readonly boolean[];

/** Before this browser has seen the course's card: one row. */
export const UNSEEN_SHAPE: RecentShape = [false, false, false];

const KEY = "sapling.tutor.recentShape";
/** The user's last home, whatever the course: read until the course is known. */
const ANY = "*";

export function shapeOf(artifacts: readonly Artifact[]): boolean[] {
  return artifacts.slice(0, RECENT_MAX).map((a) => leanKind(a.title, KIND[a.kind].label) !== "");
}

/** A shape as it is stored: a character per tile ("1": it has a kind line). */
export const encodeShape = (shape: RecentShape): string => shape.map((k) => (k ? "1" : "0")).join("");
const decode = (s: string): boolean[] => [...s].slice(0, RECENT_MAX).map((c) => c === "1");

type Stored = { user: string; by: Record<string, string> };

function stored(userId: string): Stored {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Stored | null;
    if (raw && raw.user === userId && raw.by && typeof raw.by === "object") return raw;
  } catch { /* unreadable: start again */ }
  return { user: userId, by: {} };
}

/** The remembered shape, encoded; null when this browser has not seen it. */
function read(userId: string | null | undefined, courseId: string | null): string | null {
  if (!userId || typeof window === "undefined") return null;
  const by = stored(userId).by;
  const hit = (courseId ? by[courseId] : undefined) ?? by[ANY];
  return typeof hit === "string" && /^[01]*$/.test(hit) ? hit : null;
}

/** Remember the card the home just showed (an empty one too: no card). */
export function rememberRecentShape(userId: string | null | undefined, courseId: string | null, encoded: string): void {
  if (!userId || typeof window === "undefined") return;
  try {
    const next = stored(userId);
    if (courseId) next.by[courseId] = encoded;
    next.by[ANY] = encoded;
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage is full or blocked: the skeleton falls back to one row */ }
}

const subscribe = () => () => {};

/** The shape the skeleton takes for this course's card. */
export function useRecentShape(userId: string | null | undefined, courseId: string | null): RecentShape {
  const held = useSyncExternalStore(subscribe, () => read(userId, courseId), () => null);
  return held === null ? UNSEEN_SHAPE : decode(held);
}
