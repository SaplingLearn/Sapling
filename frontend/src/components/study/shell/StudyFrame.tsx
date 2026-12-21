"use client";
/**
 * The Study pages' frame, laid out like the Tutor's (learn/LoopLearn.tsx): the
 * sidebar flush at the left, full height, beside a main column that scrolls on
 * its own. StudyShell puts the Study sidebar in it; the loading skeletons put
 * the sidebar's outline (./StudyShellSkeleton.tsx), so nothing moves when the
 * page arrives.
 *
 * Whether the sidebar shows is ./useStudyLayout.ts: open while the frame has
 * room for it, collapsing on its own when not, the student's Hide or Show
 * remembered for the tab. It slides open and shut (the Tutor's SideSlide).
 * Hidden, its reopen ("Show sidebar", the Tutor's SidebarReopen) sits in the
 * main column's top-left corner, and the column's content moves over to clear
 * it. On a phone the sidebar is a modal drawer (the Tutor's TutorDrawer),
 * opened from the page bar.
 *
 * Headings follow the sidebar: beside the main column its "Study" is the
 * page's h1, so a page title is an h2 and its sections h3 (useShellHeadings).
 * Without it the page title is the h1; a page with no title of its own (the
 * hub, `studyHeading`) gets "Study" as its h1 instead: the phone bar's, else
 * one for screen readers.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { useToolArrival } from "@/lib/toolArrival";
import { useIsMobile } from "@/lib/useIsMobile";
import { SideSlide } from "@/components/learn/tutor/Presence";
import { SidebarReopen } from "@/components/learn/tutor/SidebarReopen";
import { TutorDrawer } from "@/components/learn/tutor/TutorDrawer";
import s from "../StudyHub.module.css";
import { SHOW_ID, useStudyLayout, type StudyLayout } from "./useStudyLayout";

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

/** The sidebar for a placement: beside the main column, or in a phone's drawer. */
export type RenderSide = (placement: "inline" | "drawer", layout: StudyLayout) => React.ReactNode;

/** The main column's padding and type; `cleared`: room on the left for the
 *  corner reopen; `fit`: on a computer the column is exactly the frame's
 *  height, so the page scrolls inside its own regions, never as a whole. */
function mainClass(cleared: boolean, leaving: boolean, fit: boolean): string {
  // 48px either side on a computer, 28 above and 24 below (owner, 2026-12-11:
  // the content sat too close to the frame's edges).
  return cn(s.hubType, "flex min-h-full flex-col pt-2 pb-4 @3xl/hub:pt-7 @3xl/hub:pb-6",
    cleared ? "pr-5 pl-14 @3xl/hub:pr-12" : "px-5 @3xl/hub:px-12", fit && "@3xl/hub:h-full", leaving && s.leaving);
}

/** A phone's page bar: the reopen, and "Study" (the page's h1 when it has no title of its own). */
function PhoneBar({ onShow, heading }: { onShow: () => void; heading: boolean }) {
  const Label = heading ? "h1" : "span";
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-b-border bg-bg px-4 py-3">
      <SidebarReopen testId={SHOW_ID} inBar onClick={onShow} />
      <Label className="m-0 font-sans text-md font-semibold text-text">Study</Label>
    </header>
  );
}

export function StudyFrame({ renderSide, studyHeading, leaving = false, fit = false, children }: {
  /** Null: no sidebar (a list page while `hide_study` hides Study, the landing
   *  page's recording); the page title is the h1, and there is no reopen. */
  renderSide: RenderSide | null;
  /** The page has no title of its own: "Study" is its h1 while the sidebar's is not shown. */
  studyHeading: boolean;
  /** The main column fades out on its way to a tool (the hub's `useToolNav`). */
  leaving?: boolean;
  /** The page fits the window on a computer and scrolls its own regions (the hub). */
  fit?: boolean;
  children: React.ReactNode;
}) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const layout = useStudyLayout(rootRef, isMobile);
  const side = renderSide !== null;
  const inline = side && layout.inline;
  // A computer with the sidebar hidden: the corner reopen, and the column clears it.
  const corner = side && layout.ready && !isMobile && !layout.inline;
  // A Study list page the hub handed off to: its main column is the
  // arrival, from its skeleton to the page (lib/toolArrival.ts).
  const arrival = useToolArrival();
  // One element path to `children` whatever the sidebar does (each slot below
  // is always there, empty or not), so a sidebar arriving never remounts the page.
  return (
    <HeadingsContext.Provider value={inline ? WITH_SIDEBAR : ALONE}>
      <div ref={rootRef} data-testid="study-frame" data-sidebar={inline ? "open" : "closed"}
        className={cn(s.page, "flex h-full min-h-0 min-w-0")}>
        {side && layout.ready && !isMobile && <SideSlide show={layout.inline} testId="study-side-slide">{renderSide("inline", layout)}</SideSlide>}
        {side && layout.drawer && <TutorDrawer label="Study" onClose={layout.hide}>{renderSide("drawer", layout)}</TutorDrawer>}
        <div className="relative flex min-w-0 flex-1 flex-col">
          {side && isMobile && <PhoneBar onShow={layout.show} heading={studyHeading} />}
          {corner && <SidebarReopen testId={SHOW_ID} onClick={layout.show} />}
          <div className="@container/hub min-h-0 flex-1 overflow-y-auto">
            {corner && studyHeading && <h1 className="sr-only">Study</h1>}
            {/* Leaving drops the arrival: a finished animation's fill would hold
                the column against `.leaving`'s fade. */}
            <div className={cn(mainClass(corner, leaving, fit), !leaving && arrival.className)} style={leaving ? undefined : arrival.style}>{children}</div>
          </div>
        </div>
      </div>
    </HeadingsContext.Provider>
  );
}
