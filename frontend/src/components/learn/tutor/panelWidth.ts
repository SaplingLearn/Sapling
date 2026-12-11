import { useSyncExternalStore } from "react";

// The artifacts panel's width: the student drags the gap between the
// conversation and the panel (PanelResizer), and the width they chose is
// remembered on this browser. The conversation always keeps MIN_CHAT_W, and
// the panel never takes more than PANEL_MAX_SHARE of the room beside the
// sidebar; a remembered width that no longer fits is shown narrower, never
// rewritten, so a wider window gets it back.

/** The panel's width before the student drags it (and the width the shell's
 *  fit check, `tutorColumns`, opens it at). */
export const PANEL_W = 440;
/** The narrowest panel that still shows an artifact's head row whole. */
export const PANEL_MIN_W = 360;
/** The panel's largest share of the room it shares with the conversation. */
export const PANEL_MAX_SHARE = 0.65;
/** The gap between the conversation and the panel: the drag handle (its grab
 *  area reaches a little past it on both sides). */
export const PANEL_GAP_W = 8;
/** The docked panel's own margin on the right edge (ArtifactPane `mr-2`). */
export const PANEL_EDGE_W = 8;
/** The narrowest conversation column that still reads as prose (about ten words
 *  a line) and shows the composer's placeholder whole. */
export const MIN_CHAT_W = 560;
/** One arrow key press on the handle; with Shift, four. */
export const PANEL_STEP = 16;

const KEY = "sapling.tutor.panelWidth";

/** The widest the panel can be in `room` px (the conversation + gap + panel),
 *  never below PANEL_MIN_W (a narrow room squeezes the conversation instead,
 *  as the fixed panel always did). `room` null: not measured yet. */
export function panelMaxWidth(room: number | null): number {
  if (room === null) return Number.POSITIVE_INFINITY;
  const fit = Math.min(room - PANEL_GAP_W - PANEL_EDGE_W - MIN_CHAT_W, Math.floor(room * PANEL_MAX_SHARE));
  return Math.max(PANEL_MIN_W, fit);
}

/** `w` held to [PANEL_MIN_W, panelMaxWidth(room)], whole pixels. */
export function clampPanelWidth(w: number, room: number | null): number {
  return Math.round(Math.min(Math.max(w, PANEL_MIN_W), panelMaxWidth(room)));
}

/** The remembered width, or null (none yet, unreadable storage, junk). */
export function readPanelWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) && n >= PANEL_MIN_W ? Math.round(n) : null;
  } catch {
    return null;
  }
}

/** Remember `w`; null forgets it (back to PANEL_W). Storage failures are ignored:
 *  the width then lasts for this page only. */
export function savePanelWidth(w: number | null): void {
  try {
    if (w === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(Math.round(w)));
  } catch {
    /* private window / blocked storage: not remembered */
  }
}

// ── One width for every artifacts window on the page ─────────────────────
// The session's panel, and the window the course page and the home open an
// artifact in, share the student's width: this page's drag (module state, so
// each window reads the same value), else the remembered one, else PANEL_W.
// The Tutor's layout publishes the room it measured (setPanelRoom); a window
// clamps to it.

let draggedW: number | null = null;
let sharedRoom: number | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((fn) => fn());

function subscribePanel(fn: () => void): () => void {
  subs.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    subs.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

const getDragged = () => draggedW;
const getRoom = () => sharedRoom;
const none = () => null;

/** The Tutor layout's measured room (the conversation + gap + panel), for the
 *  windows that do not measure it themselves. */
export function setPanelRoom(room: number | null): void {
  if (room === sharedRoom) return;
  sharedRoom = room;
  emit();
}

/** Forget this page's drag and room (tests). */
export function resetPanelSize(): void {
  draggedW = null;
  sharedRoom = null;
  emit();
}

/** An artifacts window's width and its resize handle's controls. `room`: the
 *  room measured by the caller (the layout); omitted, the published one. */
export function usePanelSize(room?: number | null) {
  const saved = useSyncExternalStore(subscribePanel, readPanelWidth, none);
  const dragged = useSyncExternalStore(subscribePanel, getDragged, none);
  const published = useSyncExternalStore(subscribePanel, getRoom, none);
  const r = room === undefined ? published : room;
  return {
    /** The width on screen: the student's choice, held to what fits now. */
    panelWidth: clampPanelWidth(dragged ?? saved ?? PANEL_W, r),
    /** The widest it can be dragged right now (the handle's aria-valuemax). */
    panelMax: panelMaxWidth(r),
    /** A drag or key on the handle: `save` remembers it (a drag's end, a key press). */
    setPanelWidth: (w: number, save: boolean) => {
      draggedW = clampPanelWidth(w, r);
      emit();
      if (save) savePanelWidth(draggedW);
    },
    /** Double-click or Enter on the handle: back to PANEL_W, forgotten. */
    resetPanelWidth: () => {
      draggedW = null;
      savePanelWidth(null);
      emit();
    },
  };
}

export type PanelSize = ReturnType<typeof usePanelSize>;

