"use client";
/**
 * A Study page while it loads: the Study frame (./StudyFrame.tsx) with the
 * sidebar's outline, shown or hidden exactly as the page will show it (the
 * same layout hook, so the student's Hide holds while a page loads and the
 * page never slides its sidebar in as it lands). The head is the real one:
 * "Study" and a working hide button. `children` is the main column's outline.
 */
import React from "react";
import { SIDEBAR_LISTS, SIDEBAR_PANEL, SIDEBAR_SECTION } from "@/components/learn/tutor/sidebarStyle";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { SidebarHead } from "../StudySidebar";
import { StudyFrame, type RenderSide } from "./StudyFrame";

/** A row of the sidebar: a title over a date, and a figure. */
function SideRow() {
  return (
    <div className="flex min-h-8.5 items-center gap-2.25 px-2 py-1.25">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <B className="h-3 w-3/5 rounded-xs" />
        <B className="h-2.5 w-2/5 rounded-xs" />
      </div>
      <B className="h-3 w-6 rounded-xs" />
    </div>
  );
}

/** The course picker (two lines: code over name), "All concepts", one list
 *  of dated rows, "Add an exam or quiz" under it, and the daily goal
 *  (../StudySidebar.tsx). */
const renderSkeletonSide: RenderSide = (_placement, layout) => (
  <div data-testid="study-sidebar-skeleton" className={SIDEBAR_PANEL}>
    <SidebarHead titleAs="div" onHide={layout.hide}>
      <B className="h-14 w-full rounded-sm" />
    </SidebarHead>
    <div className={SIDEBAR_LISTS}>
      <SideRow />
      <div className={SIDEBAR_SECTION}>
        <B className="mx-2 mb-1.5 h-4 w-16 rounded-xs" />
        <SideRow />
        <SideRow />
      </div>
      <B className="h-8 w-full rounded-sm" />
    </div>
    <div className="shrink-0 border-t border-border px-5 pt-3.5 pb-4.5">
      <B className="h-3 w-full rounded-xs" />
      <B className="mt-2 h-1.5 w-full rounded-full" />
    </div>
  </div>
);

export function StudyShellSkeleton({ children }: { children: React.ReactNode }) {
  return <StudyFrame renderSide={renderSkeletonSide} studyHeading={false}>{children}</StudyFrame>;
}
