"use client";
/**
 * The Tutor shell's own state (wireframes T1–T3, T17): which page the main
 * column shows, which course page it is on, the sidebar's filter, and the
 * artifact open in the session's pane.
 *
 * Nothing here is fetched and nothing is server-driven: it is where the student
 * is looking.
 */

import { useState } from "react";
import type { TutorView } from "./types";

export interface LoopShell {
  view: TutorView;
  setView: React.Dispatch<React.SetStateAction<TutorView>>;
  courseView: string | null;
  setCourseView: (id: string | null) => void;
  sideQuery: string;
  setSideQuery: (q: string) => void;
  /** The artifact open in the session's pane. */
  paneOpenId: string | null;
  setPaneOpenId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useLoopShell(): LoopShell {
  const [view, setView] = useState<TutorView>("session");
  const [courseView, setCourseView] = useState<string | null>(null);
  const [sideQuery, setSideQuery] = useState("");
  const [paneOpenId, setPaneOpenId] = useState<string | null>(null);
  return { view, setView, courseView, setCourseView, sideQuery, setSideQuery, paneOpenId, setPaneOpenId };
}
