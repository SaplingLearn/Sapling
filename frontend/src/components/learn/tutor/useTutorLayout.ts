"use client";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useShellAside } from "@/components/ShellAside";
import { MIN_CHAT_W, PANEL_W, setPanelRoom, usePanelSize } from "./panelWidth";

export { MIN_CHAT_W, PANEL_W };
/** The Tutor sidebar's width (TutorSidebar's `w-63`), and a plan session's
 *  sidebar's too (owner, 2026-12-06: the two are one width, not resizable).
 *  The session panel's is the student's own (panelWidth.ts), and the
 *  conversation column takes what is left. */
export const SIDEBAR_W = 252;
/** A plan session's sidebar folded to its icon rail (PlanSidebar's `w-14`, board 4). */
export const RAIL_W = 56;

/**
 * Which side columns are open in a shell `width` px wide (null: not measured
 * yet, read as wide). An explicit choice (`side` / `panel`, from the student's
 * own Show/Hide) always stands; the sidebar with no choice opens only while the
 * conversation keeps MIN_CHAT_W beside it, and the panel with no choice stays
 * closed. The session panel gives way first;
 * the sidebar gives way to a panel the student asked for, while that panel can
 * show at all (`panelShows`: a live session on screen).
 */
export function tutorColumns(
  width: number | null,
  side: boolean | null,
  panel: boolean | null,
  panelShows = true,
): { side: boolean; panel: boolean } {
  const w = width ?? Number.POSITIVE_INFINITY;
  const sideOpen = side ?? w >= MIN_CHAT_W + SIDEBAR_W + (panel === true && panelShows ? PANEL_W : 0);
  // The artifacts panel opens only when asked for (owner, 2026-12-01): the
  // Artifacts button, or an artifact card in the chat.
  const panelOpen = panel ?? false;
  return { side: sideOpen, panel: panelOpen };
}

/** The control each Show/Hide hands keyboard focus to: the one that undoes it. */
const FOCUS_AFTER = {
  showSide: "tutor-sidebar-hide",
  hideSide: "tutor-sidebar-show",
  showPanel: "tutor-panel-hide",
  hidePanel: "tutor-panel-toggle",
} as const;

/**
 * The Tutor shell's two side columns (wireframe "AI tutor structure layout V2").
 * On a computer the sidebar and the session panel sit beside the conversation
 * and collapse on their own when the shell is too narrow for both (U5: at about
 * 950px wide the conversation was three words a line). On a phone the sidebar is
 * a drawer, closed until asked for, and the panel is not shown.
 *
 * A Show or Hide removes the control that was pressed, so focus moves to the
 * control that undoes it (spec §13 A135), never to the page. The move runs in a
 * layout effect of the shell, after the closing drawer has given the page back
 * (its inert cleanup runs while the commit mutates the DOM).
 */
export function useTutorLayout(
  rootRef: RefObject<HTMLElement | null>, isMobile: boolean, panelShows: boolean, sessionKey: string | null = null,
  /** A plan session (board 13): its sidebar never hides, it folds to the rail
   *  while an artifact is open beside it or there is no room for it whole. */
  folds = false,
) {
  const [width, setWidth] = useState<number | null>(null);
  const [sideChoice, setSideChoice] = useState<boolean | null>(null);
  const [panelChoice, setPanelChoice] = useState<boolean | null>(null);
  // Each session starts with the artifacts panel closed, whatever the last one had.
  const [panelSession, setPanelSession] = useState(sessionKey);
  if (panelSession !== sessionKey) {
    setPanelSession(sessionKey);
    setPanelChoice(null);
  }
  const [drawerOpen, setDrawerOpen] = useState(false);
  // A phone's drawer starts closed whenever the screen becomes a phone.
  const [drawerMobile, setDrawerMobile] = useState(isMobile);
  if (drawerMobile !== isMobile) {
    setDrawerMobile(isMobile);
    setDrawerOpen(false);
  }
  const focusNext = useRef<readonly string[] | null>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [rootRef]);

  // The panel as its own window beside the page (ShellAside, a computer's
  // side-nav layout): what it takes is the page's loss, so the room the Tutor
  // lays out is the page plus that window, and opening it never reads as the
  // page getting too narrow for it.
  const aside = useShellAside();
  const [asideW, setAsideW] = useState(0);
  useEffect(() => {
    if (!aside || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setAsideW(entries[0].contentRect.width));
    ro.observe(aside);
    return () => { ro.disconnect(); setAsideW(0); };
  }, [aside]);
  const total = width === null ? null : width + (aside ? asideW : 0);

  useLayoutEffect(() => {
    const ids = focusNext.current;
    if (!ids) return;
    focusNext.current = null;
    // the first of them on the page
    for (const id of ids) {
      const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (el) { el.focus(); return; }
    }
  });

  const cols = tutorColumns(total, sideChoice, panelChoice, panelShows);
  const move = (to: keyof typeof FOCUS_AFTER) => { focusNext.current = [FOCUS_AFTER[to]]; };
  // A plan session's sidebar: whole while it has room and no artifact is open, else the rail.
  const folded = folds && !isMobile && (!cols.side || (cols.panel && panelShows));
  // The room the conversation shares with the panel: the shell less the sidebar (or its rail).
  const sideW = isMobile ? 0 : folded ? RAIL_W : !cols.side ? 0 : SIDEBAR_W;
  const room = total === null ? null : total - sideW;
  // The panel's width (panelWidth.ts), shared with the course page's and the
  // home's artifact window, which read the room published here.
  const size = usePanelSize(room);
  useEffect(() => { setPanelRoom(room); }, [room]);
  return {
    ...size,
    /** The sidebar is on screen: beside the conversation, or (a phone) as the drawer. */
    sideOpen: isMobile ? drawerOpen : cols.side,
    panelOpen: cols.panel,
    /** A plan session's sidebar is its icon rail (`folds`). */
    folded,
    showSide: () => {
      // a phone's drawer focuses its own first control as it opens
      if (isMobile) setDrawerOpen(true);
      else { move("showSide"); setSideChoice(true); }
    },
    /** Hide, Escape or the drawer's scrim: focus goes back to "Show sidebar". */
    hideSide: () => {
      move("hideSide");
      if (isMobile) setDrawerOpen(false);
      else setSideChoice(false);
    },
    /** A pick in the drawer: the page it opens takes focus itself. */
    closeDrawer: () => { if (isMobile) setDrawerOpen(false); },
    showPanel: () => { move("showPanel"); setPanelChoice(true); },
    /** Opens the panel for what the conversation just showed (an artifact card,
     *  the plan, the summary): focus stays where it is. */
    revealPanel: () => setPanelChoice(true),
    hidePanel: () => { move("hidePanel"); setPanelChoice(false); },
    /** Hide from where there is no Artifacts button (a chat): focus goes to
     *  the first of `testIds` on the page (the card that opened the pane). */
    hidePanelTo: (...testIds: string[]) => { focusNext.current = testIds; setPanelChoice(false); },
  };
}
