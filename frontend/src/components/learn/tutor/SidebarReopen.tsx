"use client";
// The one control that brings the hidden Tutor sidebar back (owner,
// 2026-12-05). LoopLearn draws it once, wherever the sidebar can be hidden:
// pinned in the main column's top-left corner over the home, a course page,
// New plan and Plans (absolute, so no page's content moves it, and it stays
// where the sidebar's own hide button was), and at the leading edge of a
// session's bar or a phone's page bar (`inBar`). The hide button's glyph, no
// words; its name is "Show sidebar".
import React from "react";
import { cn } from "@/lib/cn";
import { SidebarGlyph } from "./TutorIcons";
import { GLYPH_BUTTON } from "./glyphButton";

export const SHOW_SIDEBAR = "Show sidebar";

/** `testId`: the Study sidebar's reopen (study/shell/StudyFrame.tsx) is the
 *  same control under its own E2E anchor. */
export function SidebarReopen({ onClick, inBar = false, testId = "tutor-sidebar-show" }: { onClick: () => void; inBar?: boolean; testId?: string }) {
  return (
    <button type="button" data-testid={testId} data-placement={inBar ? "bar" : "corner"} onClick={onClick} aria-label={SHOW_SIDEBAR} title={SHOW_SIDEBAR}
      className={cn(GLYPH_BUTTON, "size-7.5", !inBar && "absolute top-4 left-3 z-30 bg-bg")}>
      <SidebarGlyph />
    </button>
  );
}
