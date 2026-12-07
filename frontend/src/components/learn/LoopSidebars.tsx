"use client";
// A plan session's left column (board 13), which stands in for the Tutor
// sidebar while one is on screen, and the read-only transcript of a finished
// plan session — the same shape of thing: a way back into the plan.
import React from "react";
import type { GraphNode } from "@/lib/data";
import type { ChatMsg } from "../chat/ChatPanel";
import { PlanSidebar } from "./tutor/PlanSidebar";
import { todayRowsOf } from "./tutor/planSession";
import { nextSession, skillByIdOf, startLabel as planStartLabel } from "@/lib/plans/usePlans";
import type { PlanSession } from "@/lib/plans/types";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { ReadOnlyTranscript, type ReadOnlyBarProps } from "./ReadOnlyTranscript";

type Plan = React.ComponentProps<typeof PlanSidebar>["plan"];

/** A plan session's sidebar: today's concepts, ticked as the session goes. */
export function LoopPlanSidebar({ plan, folded, today, live, nameOf, nodes, sessionIndex, startDisabled, onBack, onOpenDone, onStart }: {
  plan: Plan;
  folded: boolean;
  today: Parameters<typeof todayRowsOf>[0];
  live: boolean;
  nameOf: (id: string) => string;
  nodes: GraphNode[];
  sessionIndex: number | null;
  startDisabled: boolean;
  onBack: () => void;
  onOpenDone: (session: PlanSession) => void;
  onStart: (index: number) => void;
}) {
  return (
    <PlanSidebar plan={plan} folded={folded}
      todayRows={todayRowsOf(today)}
      onBack={onBack} backLabel="Tutor"
      live={live}
      onOpenDone={onOpenDone}
      onStart={onStart} startDisabled={startDisabled}
      nameOf={nameOf} skillById={skillByIdOf(nodes)} sessionIndex={sessionIndex ?? undefined} />
  );
}

/** A finished plan session, read-only: its conversation (with the artifact
 *  cards it made), and the way back to today's. */
export function LoopPlanTranscript({ topic, messages, plan, sessionIndex, busy, cards, onStart, onCourse }: {
  topic: string;
  messages: ChatMsg[];
  plan: NonNullable<Plan>;
  sessionIndex: number;
  busy: boolean;
  cards: React.ComponentProps<typeof ReadOnlyTranscript>["cards"];
  onStart: (index: number) => void;
  onCourse: (courseId: string) => void;
}) {
  const next = nextSession(plan);
  return <ReadOnlyTranscript topic={topic} messages={messages} startDisabled={!next || busy} cards={cards}
    lede={`Session ${sessionIndex} of ${plan.target.title}, done.`} startLabel={next ? `Back to session ${next.index}` : "Back to the course"}
    onStart={() => (next ? onStart(next.index) : onCourse(plan.course_id))} />;
}

/** What the read-only bar says under a session the moment it is wrapped up
 *  (LoopConversation's `footer`; the bar a reopened session shows, ReadOnlyBar).
 *  A plan's session: which one is done, and on to the plan's next session (or
 *  back to the course when none is left). Any other: New session. */
export function wrappedUpBar({ plan, sessionIndex, busy, onStartPlan, onCourse, onNew }: {
  plan: Plan | null;
  sessionIndex: number | null;
  busy: boolean;
  onStartPlan: (index: number) => void;
  onCourse: (courseId: string) => void;
  onNew: () => void;
}): ReadOnlyBarProps {
  if (!plan || !sessionIndex) {
    return { lede: "This session is wrapped up. Start a new one to keep learning.", startLabel: LEARNING_COPY.newSession, startDisabled: busy, onStart: onNew };
  }
  // the plan's next session after this one (the plan read may not have marked this one done yet)
  const next = plan.status === "active" ? plan.sessions.find((s) => s.index > sessionIndex && s.state !== "done") ?? null : null;
  return {
    lede: `Session ${sessionIndex} of ${plan.target.title}, done.`,
    startLabel: next ? planStartLabel(next) : "Back to the course",
    startDisabled: busy,
    onStart: () => (next ? onStartPlan(next.index) : onCourse(plan.course_id)),
  };
}
