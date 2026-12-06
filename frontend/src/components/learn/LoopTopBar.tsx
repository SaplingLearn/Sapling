"use client";
// The loop screen's top bar (Chat.dc.html `.x-head` and `.x-toolbar`, wf-session's
// steps): Back to the course, the title (a guided session says so), the course's
// name, then the phase steps, Artifacts and Wrap up on the right, with the plan's
// concepts under it. A phone has no sidebar or panel on screen, so the map and
// New session sit here too.
//
// Moved out of LoopLearn.tsx unchanged: same markup, same classes, same testids.
import Link from "next/link";
import type { EnrolledCourse, LoopPanelConcept, LoopPhase } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Icon } from "../Icon";
import { ShowSessions } from "./chat/ChatHome";
import { PhaseStepper } from "./tutor/PhaseStepper";
import { PlanPills } from "./tutor/PlanPills";
import { TUTOR_GUTTER } from "./tutor/gutter";

export interface LoopMobileActionsProps {
  /** The map is the dashboard's graph (the Tree page and hide_tree are gone, #950). */
  treeVisible: boolean;
  treeHref: string;
  onNew: () => void;
  newDisabled: boolean;
}

export function LoopMobileActions({ treeVisible, treeHref, onNew, newDisabled }: LoopMobileActionsProps) {
  return (
    <>
      {treeVisible && <Link data-testid="loop-tree-link" href={treeHref} className="btn btn--sm btn--ghost">Map</Link>}
      <button data-testid="loop-new-session" type="button" className="btn btn--sm" onClick={onNew}
        disabled={newDisabled}>+ New</button>
    </>
  );
}

export interface LoopTopBarProps {
  /** The main column shows a session (else a page keeps a bar for the drawer). */
  inSession: boolean;
  isMobile: boolean;
  course: EnrolledCourse | null;
  onShowCourse: (courseId: string) => void;
  title: string;
  /** A live session of this course is on screen (not a transcript, not an error). */
  liveSession: boolean;
  /** "Just ask": the session grades nothing, so it is not Guided and has no steps. */
  ungraded: boolean;
  phase: LoopPhase;
  /** "2 of 4" beside the stepper's Learn step. */
  learnProgress: string | null;
  sideOpen: boolean;
  onShowSide: () => void;
  panelOpen: boolean;
  onShowPanel: () => void;
  onHidePanel: () => void;
  artifactCount: number;
  /** Wrap up: offered while the session is teaching. */
  teaching: boolean;
  sessionId: string | null;
  onClose: () => void;
  closeBusy: boolean;
  closeDisabled: boolean;
  /** The plan's concepts: done ones ticked, the current one filled. */
  plan: LoopPanelConcept[] | null;
  planCursor: number;
  currentNodeId: string | null;
  checked: readonly string[];
  names: Map<string, string>;
  mobileActions: LoopMobileActionsProps;
}

function LoopHeader(p: LoopTopBarProps) {
  const { course, liveSession, ungraded, isMobile } = p;
  return (
    <header data-testid="tutor-topbar" className={cn("flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-b-border bg-bg pt-8 pb-5", TUTOR_GUTTER)}>
      <div className="min-w-0">
        {(!p.sideOpen || isMobile) && <span className="mr-3"><ShowSessions onClick={p.onShowSide} /></span>}
        {course && (
          <button type="button" data-testid="tutor-crumb-course" onClick={() => p.onShowCourse(course.course_id)}
            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent px-0 pt-0 pb-1 font-sans text-md text-text-muted hover:text-text">
            <Icon name="chev-left" size={12} /> Back to {course.course_code || course.nickname || course.course_name}
          </button>
        )}
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="h-serif m-0 truncate text-4xl leading-[1.15] font-medium" title={p.title}>{p.title}</h1>
          {liveSession && !ungraded && <span className="chip shrink-0" data-testid="tutor-session-kind">Guided</span>}
        </div>
        {course && <div className="mt-1 text-md text-text-dim">{course.course_name}</div>}
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        {liveSession && !ungraded && <PhaseStepper phase={p.phase} learnProgress={p.learnProgress} />}
        {liveSession && !isMobile && (
          <button type="button" className="btn btn--sm" data-testid="tutor-panel-toggle" aria-pressed={p.panelOpen}
            onClick={p.panelOpen ? p.onHidePanel : p.onShowPanel}>
            Artifacts{p.artifactCount > 0 ? ` · ${p.artifactCount}` : ""}
          </button>
        )}
        {p.inSession && p.teaching && p.sessionId && (
          <button data-testid="loop-close-button" type="button" className="btn btn--sm" onClick={p.onClose}
            disabled={p.closeDisabled} title="Wrap up this session">
            {p.closeBusy ? "Wrapping up…" : "Wrap up"}
          </button>
        )}
        {isMobile && <LoopMobileActions {...p.mobileActions} />}
      </div>
    </header>
  );
}

/** A phone: New session, a course and the goal editor keep a bar for the drawer.
 *  In its own ChangeFade: the session's bar arrives with its page, not ahead of it. */
export function LoopTopBar(p: LoopTopBarProps) {
  if (p.inSession) {
    return (
      <>
        <LoopHeader {...p} />
        <PlanPills concepts={p.plan ?? []} cursor={p.planCursor}
          currentNodeId={p.currentNodeId} checked={p.checked} names={p.names} />
      </>
    );
  }
  if (!p.isMobile) return null;
  return (
    <header className="flex shrink-0 items-center gap-3 border-b border-b-border bg-bg px-4 py-3">
      <ShowSessions onClick={p.onShowSide} />
      <div className="ml-auto flex items-center gap-2"><LoopMobileActions {...p.mobileActions} /></div>
    </header>
  );
}
