"use client";
/**
 * The frame every Study page sits in: the Study sidebar beside a main column.
 * The Study hub (../StudyHub.tsx) and the three tool list pages (Quizzes,
 * Flashcards, Study guides, through ./StudyListShell.tsx) all render it, so
 * the sidebar is one thing in one place on all four.
 *
 * The layout is ./StudyFrame.tsx's (the Tutor's: the sidebar full height at
 * the left, collapsing on its own when the frame is too narrow, a hide button
 * and a reopen, a drawer on a phone). This file fills it with the sidebar and
 * keeps what the sidebar opens that must outlive a phone's drawer: the daily
 * goal's dialog. A pick in the drawer closes it.
 *
 * Props:
 *   sidebar   the StudySidebar's props (../StudySidebar.tsx), or null for no
 *             sidebar (a list page while `hide_study` hides Study: its rows
 *             would lead into a page the student cannot open).
 *   ownTitle  the main column has a title of its own (a list page's header);
 *             without one (the hub) "Study" stands as the page's h1 while the
 *             sidebar's is not shown.
 *   leaving   true while the page fades out on its way to a tool (the hub's
 *             `useToolNav`); off by default.
 *   fit       the main column fits the window on a computer and scrolls its
 *             own regions (the hub); off by default.
 *   children  the main column, then anything the page mounts beside it (a modal).
 *
 * Headings: read the levels with `useShellHeadings()` rather than hard-coding
 * them (./StudyFrame.tsx says how they follow the sidebar).
 */
import React from "react";
import { StudySidebar, type StudySidebarProps } from "../StudySidebar";
import { GoalDialog } from "../SidebarGoal";
import { StudyFrame, type RenderSide } from "./StudyFrame";

export { useShellHeadings, type ShellHeadings } from "./StudyFrame";

export interface StudyShellProps {
  sidebar: StudySidebarProps | null;
  ownTitle?: boolean;
  leaving?: boolean;
  fit?: boolean;
  children: React.ReactNode;
}

/** `fn`, after `first` (closing a phone's drawer) when there is one. */
function after<A extends unknown[]>(first: (() => void) | null, fn: (...args: A) => void): (...args: A) => void {
  return first ? (...args: A) => { first(); fn(...args); } : fn;
}

export function StudyShell({ sidebar, ownTitle = false, leaving, fit, children }: StudyShellProps) {
  const [goalOpen, setGoalOpen] = React.useState(false);
  const renderSide: RenderSide | null = sidebar && ((placement, layout) => {
    const close = placement === "drawer" ? layout.closeDrawer : null;
    return (
      <StudySidebar {...sidebar}
        onSelect={after(close, sidebar.onSelect)} onPickCourse={after(close, sidebar.onPickCourse)}
        onAdd={sidebar.onAdd && after(close, sidebar.onAdd)} onManage={sidebar.onManage && after(close, sidebar.onManage)}
        chrome={{ placement, onHide: layout.hide, onOpenGoal: after(close, () => setGoalOpen(true)) }} />
    );
  });
  return (
    <StudyFrame renderSide={renderSide} studyHeading={!ownTitle} leaving={leaving} fit={fit}>
      {children}
      {sidebar && <GoalDialog open={goalOpen} onClose={() => setGoalOpen(false)} daily={sidebar.daily} onSave={sidebar.onSaveGoal} />}
    </StudyFrame>
  );
}
