"use client";
/**
 * The Study hub's interaction state that more than one panel reads or resets:
 * what is selected, what is filtered, and which concept's menu is open.
 * (A pop-up only its own panel cares about keeps its state there.)
 */
import React from "react";
import type { Status } from "./studyModel";

export interface HubState {
  /** The exam or quiz selected in the sidebar; null (or `ALL_TAB`) is "All concepts", the default. */
  exam: string | null;
  /** The clicked concept: the Up Next block follows it. */
  topic: string | null;
  /** The concept under the pointer: its prerequisites light up in the concept list. */
  hover: string | null;
  /** The legend's status filter. */
  lvl: Status | null;
  /** The concept whose "..." menu is open. */
  tileMenu: string | null;
  /** Concept groups opened past their fold, by course id + label. */
  openCols: Record<string, boolean>;
  /** The concept list past its concept cap ("Show all", lib/conceptCap.ts). */
  allConcepts: boolean;
}

export type SetHub = (patch: Partial<HubState>) => void;

const INITIAL: HubState = {
  exam: null, topic: null, hover: null, lvl: null,
  tileMenu: null, openCols: {}, allConcepts: false,
};

/** Selecting an exam (its sidebar row, or one just added) starts its readiness figure clean. */
export const examPicked = (id: string): Partial<HubState> => ({ exam: id, topic: null, hover: null, lvl: null });

/** A course change keeps only which concept groups were opened. */
export const COURSE_PICKED: Partial<HubState> = {
  exam: null, topic: null, hover: null, lvl: null, tileMenu: null, allConcepts: false,
};

/** `initialExam`: the exam or quiz the page opens on (`/study?exam=`, from a
 *  Study list page's sidebar); one the course does not have selects nothing. */
export function useHubState(initialExam: string | null = null): { st: HubState; set: SetHub; closeTileMenu: (id: string) => void } {
  const [st, setSt] = React.useState<HubState>(() => ({ ...INITIAL, exam: initialExam || null }));
  const set = React.useCallback<SetHub>(patch => setSt(prev => ({ ...prev, ...patch })), []);
  /** Closes the tile menu only if it is still `id`'s: a press on another tile
   *  has already handed it over by the time this runs. */
  const closeTileMenu = React.useCallback(
    (id: string) => setSt(prev => (prev.tileMenu === id ? { ...prev, tileMenu: null } : prev)),
    [],
  );
  return { st, set, closeTileMenu };
}
