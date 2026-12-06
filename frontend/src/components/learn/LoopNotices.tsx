"use client";
// The session's notices region: the budget pause, the ?topic= offer (F3), the
// goal's exhausted practice, the course's item state (A26/A128) and the
// materials outage (A128), one at a time in that order (a StatusSlot).
import { CtaLink, HandoffLink } from "@/components/ui/HandoffLink";
import { StatusSlot, type StatusNotice } from "@/components/ui/StatusSlot";
import React from "react";
import Link from "next/link";
import type { LoopBudgetPause, LoopGoalProgress } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { handoffStudyHref, practiceUnavailableHandoffCtas } from "@/lib/learningHandoffs";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { BudgetPausedBanner, tutorPauseMessage } from "./BudgetPausedBanner";
import { PREPARING_COPY } from "./checkNote";
import { Button } from "@/components/ui";
import { PRESS_CLASS } from "./loopShared";

// The notices region: always in the DOM (an empty polite region takes no
// room); with notices it is a padded column, and the padding tweens so the
// region opens and closes with the notice collapsing in or out of it.
const REGION =
  "[transition:padding_var(--dur)_var(--ease-in-out)] data-[has-notices=true]:flex data-[has-notices=true]:flex-col data-[has-notices=true]:gap-2 data-[has-notices=true]:px-[var(--tutor-gutter,var(--sp-16))] data-[has-notices=true]:pt-3 data-[has-notices=true]:pb-0";
const NOTE = "rounded-md bg-info-soft px-3.5 py-2.5 text-md";

const NO_CHECK_ITEMS_COPY =
  "No practice questions for this course yet. You can still learn with the tutor; nothing is graded until the course has some.";
// spec §13 A128: the session's course-material retrieval failed (an outage, not
// an empty result). Shown once per session, from the turn's response field —
// never a prompt change.
const MATERIALS_UNAVAILABLE_COPY =
  "Your course materials are temporarily unavailable, so answers may be less specific to your class.";

export function LoopNotices({
  paused, studyVisible, quizVisible, courseId, noCheckItems, preparing, materialsNote, practiceUnavailable, names, exhaustedPracticeAttempt,
  libraryVisible, canRefreshPractice, refreshDisabled, onRefreshPractice, topicOffer, topicStartDisabled, onTopicStart, goalProgress = null,
}: {
  paused: LoopBudgetPause | null;
  studyVisible: boolean;
  /** False while `hide_quiz` hides Quiz. */
  quizVisible: boolean;
  courseId: string | null;
  noCheckItems: "none" | "preparing" | null;
  /** The A128 "preparing" note, unless a crisis-support card is on screen. */
  preparing: boolean;
  /** The A128 materials note, unless a crisis-support card is on screen. */
  materialsNote: boolean;
  practiceUnavailable: string[];
  names: Map<string, string>;
  exhaustedPracticeAttempt: boolean;
  libraryVisible: boolean;
  /** "Check for fresh practice" is offered (a plan, or teaching between checks). */
  canRefreshPractice: boolean;
  refreshDisabled: boolean;
  onRefreshPractice: () => void;
  topicOffer: string | null;
  topicStartDisabled: boolean;
  onTopicStart: () => void;
  /** Where a goal session stands (shown in the same notice as the practice it lacks). */
  goalProgress?: LoopGoalProgress | null;
}) {
  const practiceHandoffs = practiceUnavailableHandoffCtas({
    courseId,
    conceptIds: practiceUnavailable,
    visibility: { study: studyVisible, quiz: quizVisible },
  });
  // One notice at a time, most important first (components/ui/StatusSlot):
  // the pause stops the tutor; the ?topic= offer waits on the student's
  // choice; then what the session's practice lacks; then the outage note.
  const notices: StatusNotice[] = [
    {
      key: "paused",
      on: !!paused,
      render: () => paused && (
        <BudgetPausedBanner
          testId="loop-budget-paused"
          resetAt={paused.resetAt}
          sessionCapped={paused.sessionCapped}
          message={tutorPauseMessage(paused.resetAt, paused.sessionCapped, paused.pauseNovice, paused.aiLimit)}
        >
          {studyVisible && <>{" "}<HandoffLink variant="plain" testId="loop-budget-study-link" href={handoffStudyHref(courseId)} className="font-medium text-accent">
            {LEARNING_COPY.review}
          </HandoffLink></>}
        </BudgetPausedBanner>
      ),
    },
    {
      // ?topic= while a session is open: resume won (a reload never starts a
      // probe, §11.3); the link's concept is one click away, never automatic,
      // and the action says what it does to the open session.
      key: "topic-offer",
      on: !!topicOffer,
      render: () => (
        <div data-testid="loop-topic-offer" role="status" className="flex flex-wrap items-center gap-2.5 text-md">
          <span className="text-text-dim">You picked “{topicOffer}”. Learning it wraps up this session first.</span>
          <Button
            data-testid="loop-topic-start"
            size="sm"
            className={PRESS_CLASS}
            disabled={topicStartDisabled}
            onClick={onTopicStart}
          >
            {LEARNING_COPY.learnConcept(topicOffer ?? "")}
          </Button>
        </div>
      ),
    },
    {
      // One notice for what the session's practice lacks and where the goal
      // stands (owner, 2026-12-01: two blocks said it twice): a title, one
      // line, the concepts as chips, and a short row of actions.
      key: "practice",
      on: practiceUnavailable.length > 0 || !!goalProgress,
      render: () => (
        <PracticeGoalNotice practiceUnavailable={practiceUnavailable} names={names} exhausted={exhaustedPracticeAttempt} goal={goalProgress}>
          {!exhaustedPracticeAttempt && canRefreshPractice && practiceUnavailable.length > 0 && (
            <Button data-testid="loop-practice-refresh" size="sm" variant="primary"
              disabled={refreshDisabled} onClick={onRefreshPractice}>Check for new questions</Button>
          )}
          {/* the concept's own quiz; the generic study "Review" is the sidebar's */}
          {practiceHandoffs.filter((link) => link.key === "quiz").map((link) => (
            <CtaLink key={link.testId} cta={link} variant="plain" className="btn btn--sm" />
          ))}
          {libraryVisible && practiceUnavailable.length > 0 && (
            <Link data-testid="loop-practice-sources" href="/library" className="btn btn--sm btn--ghost">Course material</Link>
          )}
        </PracticeGoalNotice>
      ),
    },
    {
      key: "no-check-items",
      on: noCheckItems === "none",
      render: () => <div data-testid="loop-no-check-items" role="status" className={NOTE}>{NO_CHECK_ITEMS_COPY}</div>,
    },
    {
      key: "preparing",
      on: preparing,
      render: () => <div data-testid="loop-preparing-items" role="status" className={NOTE}>{PREPARING_COPY}</div>,
    },
    {
      key: "materials",
      on: materialsNote,
      render: () => <div data-testid="loop-materials-unavailable" role="status" className={NOTE}>{MATERIALS_UNAVAILABLE_COPY}</div>,
    },
  ];
  return <StatusSlot notices={notices} testId="loop-notices" className={REGION} />;
}

const chip = "inline-flex items-center rounded-full border border-border bg-bg-panel px-2.5 py-0.5 text-sm text-text";

function Chips({ ids, names, fallback }: { ids: readonly string[]; names: Map<string, string>; fallback: string }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {ids.map((id) => <span key={id} className={chip}>{names.get(id) ?? fallback}</span>)}
    </span>
  );
}

/** The goal's standing, as a title when no practice is missing. */
function goalTitle(goal: LoopGoalProgress): string {
  if (goal.status === "continue_available") return "The next step toward your goal is ready";
  if (goal.status === "needs_more_practice") return "Your goal needs prerequisite practice first";
  return "You finished this session’s planned practice";
}

function goalLine(goal: LoopGoalProgress): string | null {
  if (goal.status === "continue_available") return "Approve the new plan to continue.";
  if (goal.status === "needs_more_practice") return null;
  return "This does not establish mastery: check what you remember after some time away.";
}

/** The practice the session lacks and the goal it holds up, in one notice. */
function PracticeGoalNotice({ practiceUnavailable, names, exhausted, goal, children }: {
  practiceUnavailable: readonly string[];
  names: Map<string, string>;
  exhausted: boolean;
  goal: LoopGoalProgress | null;
  children: React.ReactNode;
}) {
  const blocked = practiceUnavailable.length > 0;
  const blockedNames = practiceUnavailable.map((id) => names.get(id) ?? "a selected concept").join(", ");
  const remaining = goal?.remaining_target_node_ids ?? [];
  const prereqs = goal?.unresolved_prerequisite_ids ?? [];
  const actions = React.Children.toArray(children).filter(Boolean);
  return (
    <div data-testid={blocked ? "loop-practice-unavailable" : undefined} role="status"
      className="flex gap-3 rounded-lg border border-border bg-bg-panel px-5 py-4 font-sans text-md leading-normal text-text shadow-sm">
      <span className="mt-0.5 flex-none text-info"><Icon name="art-alert" size={16} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        {blocked && <div className="flex flex-col gap-1">
          <strong className="font-semibold [overflow-wrap:anywhere]">{`No new practice questions for ${blockedNames}`}</strong>
          <span className="text-text-dim">
            {exhausted
              ? "This session already moved past these. Once new questions are available, start a new session to practice them."
              : "You’ve used this session’s questions for these. Starting another session will not replenish them, and reviewing the material with Clov does not assess or complete your goal."}
          </span>
        </div>}
        {goal && (
          <div data-testid="loop-goal-progress" className="flex flex-col gap-2 text-text-dim">
            {blocked ? <span className="font-medium text-text">{goalTitle(goal)}</span> : <strong className="font-semibold text-text">{goalTitle(goal)}</strong>}
            {goalLine(goal) && <span>{goalLine(goal)}</span>}
            {prereqs.length > 0 && (
              <span className="flex flex-wrap items-center gap-2"><span>Practice first:</span><Chips ids={prereqs} names={names} fallback="A prerequisite" /></span>
            )}
            {remaining.length > 0 && (
              <details className="group">
                <summary className="cursor-pointer list-none text-sm text-text-muted hover:text-text [&::-webkit-details-marker]:hidden">
                  {remaining.length} {remaining.length === 1 ? "concept" : "concepts"} left in your goal <span className="group-open:hidden">· show</span><span className="hidden group-open:inline">· hide</span>
                </summary>
                <span className="mt-2 block"><Chips ids={remaining} names={names} fallback="A selected concept" /></span>
              </details>
            )}
          </div>
        )}
        {actions.length > 0 && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

