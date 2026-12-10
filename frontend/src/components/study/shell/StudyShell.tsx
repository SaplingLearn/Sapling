"use client";
/**
 * The frame every Study page sits in: the Study sidebar beside a main column.
 * The Study hub (../StudyHub.tsx) and the three tool list pages (Quizzes,
 * Flashcards, Study guides, through ./StudyListShell.tsx) all render it, so
 * the sidebar is one thing in one place on all four.
 *
 * The sidebar sits beside the main column once the FRAME is wide enough
 * (`@container/hub`, whichever state the side nav is in), above it on a narrow
 * one. The main column is the caller's: the hub's hero and lists, or a list
 * page's header and sections.
 *
 * Props:
 *   sidebar   the StudySidebar's props (./../StudySidebar.tsx), or null for no
 *             sidebar (a list page while `hide_study` hides Study: its rows
 *             would lead into a page the student cannot open).
 *   leaving   true while the page fades out on its way to a tool (the hub's
 *             `useToolNav`); off by default.
 *   children  the main column, then anything the page mounts beside it (a modal).
 *
 * Headings: the sidebar's "Study" is the page's h1, so a list page's title is
 * an h2 and its sections h3. Without the sidebar the title is the h1. Read the
 * levels with `useShellHeadings()` rather than hard-coding them.
 */
import React from "react";
import { cn } from "@/lib/cn";
import s from "../StudyHub.module.css";
import { StudySidebar, type StudySidebarProps } from "../StudySidebar";

export interface StudyShellProps {
  sidebar: StudySidebarProps | null;
  leaving?: boolean;
  children: React.ReactNode;
}

/** The heading levels under the shell: the page title's, and its sections'. */
export interface ShellHeadings {
  title: "h1" | "h2";
  section: "h2" | "h3";
}

const WITH_SIDEBAR: ShellHeadings = { title: "h2", section: "h3" };
const ALONE: ShellHeadings = { title: "h1", section: "h2" };
const HeadingsContext = React.createContext<ShellHeadings>(WITH_SIDEBAR);

/** The heading levels for a page title and its sections inside the shell. */
export function useShellHeadings(): ShellHeadings {
  return React.useContext(HeadingsContext);
}

export function StudyShell({ sidebar, leaving = false, children }: StudyShellProps) {
  return (
    <HeadingsContext.Provider value={sidebar ? WITH_SIDEBAR : ALONE}>
      <div className={cn(s.page, "@container/hub")}>
        <div className={cn(s.hubType, "flex flex-col gap-6 px-5 pt-2 pb-4 @3xl/hub:px-8 @3xl/hub:pt-4.5 @3xl/hub:pb-6 @4xl/hub:flex-row @4xl/hub:gap-8",
          leaving && s.leaving)}>
          {sidebar && <StudySidebar {...sidebar} />}
          {children}
        </div>
      </div>
    </HeadingsContext.Provider>
  );
}
