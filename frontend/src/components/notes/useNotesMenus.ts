"use client";
/**
 * Which of the page's two hand-built menus is open, and the exit beat.
 *
 * The toolbar's Align and Insert popups are the page's own, not ui/Menu:
 * each acts on the editor's live selection, so focus has to stay in the
 * contenteditable and an ARIA menu (which takes focus on open) cannot be
 * used. That means this page also owns what a menu primitive would normally
 * do for it — only one open at a time, and a close that plays the exit
 * animation before the panel unmounts.
 *
 * `closing` drives that: it flips true, the panel animates out for
 * MENU_EXIT_MS, and only then does the open menu become null. Opening the
 * other one cancels a close in flight rather than queueing behind it.
 *
 * The header's Download menu is NOT in here — it is ui/Menu now, and Radix
 * owns its own exit. It still reads `header` so the header row's squeeze,
 * which narrows while a menu is open, is unchanged.
 */
import React from "react";

/** The design's menu-exit duration. */
export const MENU_EXIT_MS = 130;

export interface NotesMenus<T, H> {
  toolbar: T | null;
  header: H | null;
  /** True while the open panel is playing its exit animation. */
  closing: boolean;
  openToolbar: (m: T | null) => void;
  openHeader: (m: H | null) => void;
  close: () => void;
}

export function useNotesMenus<T, H>(): NotesMenus<T, H> {
  const [toolbar, setToolbar] = React.useState<T | null>(null);
  const [header, setHeader] = React.useState<H | null>(null);
  const [closing, setClosing] = React.useState(false);
  const exitTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = React.useCallback(() => {
    setClosing(true);
    if (exitTimer.current) clearTimeout(exitTimer.current);
    exitTimer.current = setTimeout(() => {
      setClosing(false);
      setToolbar(null);
      setHeader(null);
    }, MENU_EXIT_MS);
  }, []);

  React.useEffect(() => () => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
  }, []);

  /** Opening either one closes the other at once — no exit beat between two
   *  menus, only on the way to nothing. */
  const begin = React.useCallback(() => {
    if (exitTimer.current) clearTimeout(exitTimer.current);
    setClosing(false);
  }, []);

  const openToolbar = React.useCallback((m: T | null) => {
    if (m === null) { close(); return; }
    begin();
    setHeader(null);
    setToolbar(m);
  }, [begin, close]);

  const openHeader = React.useCallback((m: H | null) => {
    if (m === null) { close(); return; }
    begin();
    setToolbar(null);
    setHeader(m);
  }, [begin, close]);

  return { toolbar, header, closing, openToolbar, openHeader, close };
}
