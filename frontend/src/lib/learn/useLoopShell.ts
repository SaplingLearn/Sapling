"use client";
/**
 * The Tutor shell's own state (wireframes T1–T3, T17): which page the main
 * column shows, which course page it is on, the sidebar's filter, the artifact
 * open in the session's pane, and whether this session grades anything.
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
  /** "Just ask": the session grades nothing (no Check me). */
  ungraded: boolean;
  setUngraded: (on: boolean) => void;
  sideQuery: string;
  setSideQuery: (q: string) => void;
  /** The artifact open in the session's pane. */
  paneOpenId: string | null;
  setPaneOpenId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function useLoopShell(): LoopShell {
  const [view, setView] = useState<TutorView>("session");
  const [courseView, setCourseView] = useState<string | null>(null);
  const [ungraded, setUngraded] = useState(false);
  const [sideQuery, setSideQuery] = useState("");
  const [paneOpenId, setPaneOpenId] = useState<string | null>(null);
  return { view, setView, courseView, setCourseView, ungraded, setUngraded, sideQuery, setSideQuery, paneOpenId, setPaneOpenId };
}
