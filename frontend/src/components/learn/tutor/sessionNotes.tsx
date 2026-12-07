"use client";
// What the session has to tell the student about itself (the budget pause, a
// `?topic=` offer, practice it has run out of, where the goal stands, a
// course with no questions or questions still being made), said by the tutor IN the conversation, at the point it happens,
// once (owner, 2026-12-05: "not up above, that's ugly" — these were a notice
// box pinned over the log, LoopNotices).
//
// `noteSpecsOf` decides, from the session's state, which notes stand now (pure).
// `useSessionNotes` records each new one under the latest message on screen
// when it first stands, and keeps it there for the rest of the session (it
// is history: it stays when what it said is over). A note's action shows only
// while it still applies ("Check for new questions" while the concepts are
// still out of questions). Crisis support is never one of these: the card is
// its own turn, and the preparing note waits while it is the
// latest thing on screen (docs/safety/crisis-support.md).
import React, { useState } from "react";
import { BUBBLE, TutorRow, type ChatMsg } from "@/components/chat/ChatPanel";
import { Icon } from "@/components/Icon";
import type { LoopBudgetPause, LoopGoalProgress } from "@/lib/api";
import { practiceUnavailableHandoffCtas, type HandoffCta } from "@/lib/learningHandoffs";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { nameList } from "../plan/PlanV2";
import { tutorPauseMessage } from "../BudgetPausedBanner";
import { PREPARING_COPY } from "../checkNote";
import { TURN_ACTION, TURN_ACTIONS_ROW } from "../TeachActions";
import { SectionAction } from "./SectionAction";

export const NO_CHECK_ITEMS_COPY =
  "No practice questions for this course yet. You can still learn with me; nothing is graded until the course has some.";

/** A note's action: "Check for new questions", the topic's "Learn <topic>". */
type NoteAction = "refresh" | "topic";

export type NoteSpec = {
  /** Who it is: a new `sig` is a new note (the same one standing again is not). */
  sig: string;
  testId: string;
  text: string;
  /** Data attributes the journeys read (the pause's reset time). */
  data?: Record<string, string>;
  actions?: NoteAction[];
  /** Links to elsewhere (the concept's quiz). */
  links?: HandoffCta[];
};

export type NotesInput = {
  paused: LoopBudgetPause | null;
  topicOffer: string | null;
  practiceUnavailable: readonly string[];
  /** The goal already practised these: a new session, not a refresh, brings more. */
  exhausted: boolean;
  /** Where the goal stands (`goalNotice`: none inside a plan session for its next step). */
  goal: LoopGoalProgress | null;
  noCheckItems: "none" | "preparing" | null;
  /** A crisis-support card is the latest thing on screen: the preparing note waits. */
  crisisOnScreen: boolean;
  names: Map<string, string>;
  courseId: string | null;
  /** False while `hide_quiz` hides Quiz. */
  quizVisible: boolean;
};

/** " for Recursion, Stacks": the concepts the session can name ("" when it names none). */
const forNamed = (ids: readonly string[], names: Map<string, string>) => {
  const named = ids.flatMap((id) => names.get(id) ?? []);
  return named.length > 0 ? ` for ${named.join(", ")}` : "";
};

/** "Your goal needs practice on Recursion and Stacks first.": the goal's
 *  unresolved prerequisites, by name. Null when the session can name none of
 *  them (a goal note that names nothing tells the student nothing). The
 *  wrap-up carries it over as its own line (WrapUpV2). */
export function goalPrereqLine(goal: LoopGoalProgress | null, names: Map<string, string>): string | null {
  if (goal?.status !== "needs_more_practice") return null;
  const named = (goal.unresolved_prerequisite_ids ?? []).flatMap((id) => names.get(id) ?? []);
  return named.length > 0 ? `Your goal needs practice on ${nameList(named)} first.` : null;
}

/** The goal's standing, in a sentence; null when it is not worth saying. */
function goalText(goal: LoopGoalProgress, names: Map<string, string>): string | null {
  if (goal.status === "continue_available") return "The next step toward your goal is ready: approve the new plan to continue.";
  if (goal.status === "needs_more_practice") return goalPrereqLine(goal, names);
  return "That’s this session’s planned practice done. It isn’t mastery yet: check what you remember after some time away.";
}

/** The notes that stand now, in the order they are said. */
export function noteSpecsOf(s: NotesInput): NoteSpec[] {
  const out: NoteSpec[] = [];
  if (s.paused) {
    const { resetAt, sessionCapped, pauseNovice, aiLimit } = s.paused;
    out.push({
      sig: `paused:${resetAt ?? ""}:${sessionCapped}:${!!aiLimit}`, testId: "loop-budget-paused",
      text: tutorPauseMessage(resetAt, sessionCapped, pauseNovice, aiLimit),
      data: { "data-reset-at": resetAt ?? "", "data-session-capped": sessionCapped ? "true" : "false" },
    });
  }
  if (s.topicOffer) {
    out.push({ sig: `topic:${s.topicOffer}`, testId: "loop-topic-offer", text: `You picked “${s.topicOffer}”. Learning it wraps up this session first.`, actions: ["topic"] });
  }
  if (s.practiceUnavailable.length > 0) {
    const named = forNamed(s.practiceUnavailable, s.names);
    out.push({
      sig: `practice:${s.practiceUnavailable.join(",")}:${s.exhausted}`, testId: "loop-practice-unavailable",
      text: s.exhausted
        ? `No new practice questions${named}. Once new ones are ready, a new session can practice them.`
        : `No new practice questions${named} right now.`,
      actions: s.exhausted ? [] : ["refresh"],
      // the concept's own quiz; the generic study Review is the sidebar's
      links: practiceUnavailableHandoffCtas({ courseId: s.courseId, conceptIds: s.practiceUnavailable, visibility: { study: false, quiz: s.quizVisible } }),
    });
  }
  const goal = s.goal && goalText(s.goal, s.names);
  if (s.goal && goal) {
    const prereqs = s.goal.unresolved_prerequisite_ids ?? [];
    out.push({ sig: `goal:${s.goal.status}:${prereqs.join(",")}`, testId: "loop-goal-progress", text: goal });
  }
  if (s.noCheckItems === "none") out.push({ sig: "no-items", testId: "loop-no-check-items", text: NO_CHECK_ITEMS_COPY });
  if (s.noCheckItems === "preparing" && !s.crisisOnScreen) out.push({ sig: "preparing", testId: "loop-preparing-items", text: PREPARING_COPY });
  return out;
}

/** The goal's standing the notes say, if any. Inside a plan session the
 *  plan's own Start this plan and the turn's actions already offer the next
 *  step, so "The next step toward your goal is ready" is not said a third time. */
export function goalNotice(goal: LoopGoalProgress | null, kind: "plan" | "chat" | "session"): LoopGoalProgress | null {
  return kind === "plan" && goal?.status === "continue_available" ? null : goal;
}

/** What the notes' actions do, and whether they can now. */
export type NoteHandlers = {
  /** "Check for new questions" is offered (a plan, or teaching between checks). */
  canRefresh: boolean;
  refreshDisabled: boolean;
  onRefresh: () => void;
  topicDisabled: boolean;
  onTopic: () => void;
};

type Recorded = { spec: NoteSpec; anchor: string | null };

/**
 * The session's notes as tutor turns: `after(id)` draws the ones said after
 * message `id`, `first()` the ones said before any message (the head of the
 * log), `unanchored()` the ones whose message has left the log (its end).
 *
 * `wrappedUp`: the session is over, so none is drawn (owner, 2026-12-06).
 * Every note is about the lesson as it runs (its pause, its practice, its
 * goal's next step); after the wrap-up they read as lines of the wrap-up, and
 * the reopened transcript never had them. What is worth keeping, the wrap-up
 * says itself (`goalPrereqLine`).
 */
export function useSessionNotes(sessionId: string | null, specs: readonly NoteSpec[], messages: readonly ChatMsg[], handlers: NoteHandlers,
  wrappedUp = false) {
  const [log, setLog] = useState<{ sid: string | null; notes: Recorded[] }>({ sid: sessionId, notes: [] });
  const notes = log.sid === sessionId ? log.notes : [];
  // A note that stands for the first time this session is said now, under
  // the latest message (state adjusted during render: no flash without it).
  const fresh = specs.filter((s) => !notes.some((n) => n.spec.sig === s.sig));
  if (log.sid !== sessionId || fresh.length > 0) {
    const anchor = messages[messages.length - 1]?.id ?? null;
    setLog({ sid: sessionId, notes: [...notes, ...fresh.map((spec) => ({ spec, anchor }))] });
  }
  const standing = new Map(specs.map((s) => [s.sig, s]));
  const shown = new Set(messages.map((m) => m.id));

  const draw = (list: Recorded[]) => wrappedUp ? null : list.map((n) => {
    const now = standing.get(n.spec.sig);
    return <NoteTurn key={n.spec.sig} spec={now ?? n.spec} live={!!now} handlers={handlers} />;
  });
  return {
    after: (id: string): React.ReactNode => {
      const list = notes.filter((n) => n.anchor === id);
      return list.length > 0 ? draw(list) : null;
    },
    /** Said before any message: at the head of the log. */
    first: (): React.ReactNode => {
      const list = notes.filter((n) => n.anchor === null);
      return list.length > 0 ? draw(list) : null;
    },
    /** Said after a message the log no longer shows: at its end. */
    unanchored: (): React.ReactNode => {
      const list = notes.filter((n) => n.anchor !== null && !shown.has(n.anchor));
      return list.length > 0 ? draw(list) : null;
    },
  };
}

/** One note: a tutor turn, its actions under it as the turn actions are. */
function NoteTurn({ spec, live, handlers }: { spec: NoteSpec; live: boolean; handlers: NoteHandlers }) {
  const acts = live ? spec.actions ?? [] : [];
  const refresh = acts.includes("refresh") && handlers.canRefresh;
  const topic = acts.includes("topic");
  const links = live ? spec.links ?? [] : [];
  const topicName = spec.sig.slice("topic:".length);
  return (
    <TutorRow testId="tutor-note">
      <div className={BUBBLE} data-testid={spec.testId} {...spec.data}>{spec.text}</div>
      {(refresh || topic || links.length > 0) && (
        <div className={TURN_ACTIONS_ROW}>
          {refresh && (
            <button type="button" data-testid="loop-practice-refresh" className={TURN_ACTION} disabled={handlers.refreshDisabled} onClick={handlers.onRefresh}>
              <Icon name="search" size={16} />Check for new questions
            </button>
          )}
          {topic && (
            <button type="button" data-testid="loop-topic-start" className={TURN_ACTION} disabled={handlers.topicDisabled} onClick={handlers.onTopic}>
              <Icon name="art-play" size={16} />{LEARNING_COPY.learnConcept(topicName)}
            </button>
          )}
          {links.map((l) => <SectionAction key={l.testId} icon={<Icon name="art-cards" size={16} />} label={l.label} href={l.href} testId={l.testId} />)}
        </div>
      )}
    </TutorRow>
  );
}
