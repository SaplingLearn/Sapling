"use client";
/**
 * Whether the Study sidebar is on screen, the Tutor's way (learn/tutor/
 * useTutorLayout.ts): on a computer it sits beside the main column, open while
 * the frame has room for both and collapsing on its own when it does not; the
 * student's own Hide or Show always stands. On a phone it is a drawer, closed
 * until asked for.
 *
 * The choice is remembered for the tab (sessionStorage), so it holds across
 * the four Study pages (each mounts its own frame) and a reload, and a new tab
 * starts from the width rule again: the Tutor's choice lasts while its page
 * is open, and a choice kept for good would switch the auto-collapse off for
 * good after one click.
 *
 * Nothing is drawn until the frame has been measured (a layout effect, so
 * before the first paint): an unmeasured frame would show the sidebar and then
 * slide it shut on every narrow Study page.
 *
 * A Show or Hide removes the control that was pressed, so focus moves to the
 * one that undoes it (spec §13 A135), as in the Tutor.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { SIDEBAR_W } from "@/components/learn/tutor/useTutorLayout";

export { SIDEBAR_W };

/** The narrowest main column a Study page lays out whole: the hub's concept
 *  list beside its study tools, and its hero split in two (`@3xl/main`, 48rem). */
export const MIN_MAIN_W = 768;

/** The tab's remembered Show/Hide. */
export const SIDEBAR_CHOICE_KEY = "sapling.study.sidebar";

export const HIDE_ID = "study-sidebar-hide";
export const SHOW_ID = "study-sidebar-show";

/** The sidebar beside the main column in a frame `width` px wide (null: not
 *  measured, read as wide): the student's choice, else while the main column
 *  keeps MIN_MAIN_W beside it. */
export function studySideOpen(width: number | null, choice: boolean | null): boolean {
  return choice ?? (width ?? Number.POSITIVE_INFINITY) >= MIN_MAIN_W + SIDEBAR_W;
}

/** The remembered choice, or null (none, unreadable storage, junk). */
export function readSideChoice(): boolean | null {
  try {
    const v = window.sessionStorage.getItem(SIDEBAR_CHOICE_KEY);
    return v === "open" ? true : v === "closed" ? false : null;
  } catch {
    return null;
  }
}

function saveSideChoice(open: boolean): void {
  try {
    window.sessionStorage.setItem(SIDEBAR_CHOICE_KEY, open ? "open" : "closed");
  } catch {
    /* blocked storage: the choice lasts for this page only */
  }
}

export interface StudyLayout {
  /** The frame has been measured: until then neither the sidebar nor its reopen is drawn. */
  ready: boolean;
  /** The sidebar beside the main column (a computer). */
  inline: boolean;
  /** The sidebar as a phone's drawer. */
  drawer: boolean;
  show: () => void;
  /** Hide, Escape or the drawer's scrim: focus goes back to "Show sidebar". */
  hide: () => void;
  /** A pick in the drawer: what it opens takes focus itself. */
  closeDrawer: () => void;
}

export function useStudyLayout(rootRef: RefObject<HTMLElement | null>, isMobile: boolean): StudyLayout {
  const [ready, setReady] = useState(false);
  const [width, setWidth] = useState<number | null>(null);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // A phone's drawer starts closed whenever the screen becomes a phone.
  const [drawerMobile, setDrawerMobile] = useState(isMobile);
  if (drawerMobile !== isMobile) {
    setDrawerMobile(isMobile);
    setDrawerOpen(false);
  }
  const focusNext = useRef<string | null>(null);

  // The first measure, before the first paint: what is drawn depends on the
  // frame's width and the tab's choice, and neither can be known in render
  // (no layout yet; the server has no sessionStorage). Measuring layout before
  // paint is what a layout effect is for, so the set-state rule stands aside.
  useLayoutEffect(() => {
    // 0 is a frame with no layout (jsdom): read as not measured.
    const w = rootRef.current?.getBoundingClientRect().width ?? 0;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWidth(w > 0 ? w : null);
    setChoice(readSideChoice());
    setReady(true);
  }, [rootRef]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [rootRef]);

  useLayoutEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.focus();
  });

  const choose = (open: boolean) => {
    focusNext.current = open ? HIDE_ID : SHOW_ID;
    setChoice(open);
    saveSideChoice(open);
  };
  return {
    ready,
    inline: ready && !isMobile && studySideOpen(width, choice),
    drawer: isMobile && drawerOpen,
    // a phone's drawer focuses its own first control as it opens
    show: () => (isMobile ? setDrawerOpen(true) : choose(true)),
    hide: () => {
      if (!isMobile) return choose(false);
      focusNext.current = SHOW_ID;
      setDrawerOpen(false);
    },
    closeDrawer: () => setDrawerOpen(false),
  };
}
