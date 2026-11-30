"use client";
// New session in the chat-first Tutor (`tutor_chat`): one centred column, the
// greeting, one message box and the suggestions under it (the course page puts
// its sections under them, `ChatCourse`). The suggestions are New session's own starts
// (`intentsFor`); what is typed names the session and the check-in picks its
// concepts, as a whole-course start does (prose never sets a goal's concepts).
// Courses, sessions and reviews are the sidebar's, so they are not here again.
import React, { useLayoutEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import type { LoopGoal } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { useFlag } from "@/context/FlagsContext";
import { intentsFor, usePrepare, type Intent } from "../tutor/NewSessionV2";
import { MessageBox, Suggestions } from "./MessageBox";

export const CHAT_HOME_COPY = {
  greeting: (name: string | null) => (name ? `What are we working on, ${name}?` : "What are we working on?"),
  line: "Tell your tutor what's coming up or what you're stuck on. It checks where you are with a couple of questions, then you work through it together.",
  placeholder: "e.g. recursion and linked lists for the midterm",
  wrapsUp: (title: string) => `Starting wraps up your open session, ${title}.`,
};

export function ChatHome({
  firstName, courseName, courseCode, continueTitle, startWith, dueCount, dueHref, busy, closesCurrent,
  onContinue, onStart, onStartWith, onGoal, courseId, nodes, onStartGoal, onAsk, onType, children,
}: {
  firstName: string | null;
  courseName: string | null;
  courseCode: string | null;
  continueTitle: string | null;
  startWith: { id: string; name: string } | null;
  dueCount: number | null;
  dueHref: string | null;
  busy: boolean;
  closesCurrent: string | null;
  onContinue: () => void;
  onStart: () => void;
  onStartWith: (concept: { id: string; name: string }) => void;
  /** The goal editor; absent where there is none (the course page). */
  onGoal?: () => void;
  courseId: string | null;
  nodes: readonly GraphNode[];
  onStartGoal: (topic: string, goal: LoopGoal) => void;
  onAsk?: () => void;
  /** What the student typed: starts a session named for it. */
  onType: (text: string) => void;
  /** What sits under the box (the course page's sections). */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const prep = usePrepare(courseId, nodes);
  const askOn = useFlag("just_ask") === "on" && !!onAsk;
  const intents = intentsFor({ prepare: prep, ask: askOn, continueTitle, startWith, courseName, dueCount, dueHref });
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    heading.current?.focus({ preventScroll: true });
  }, []);
  const pick = (i: Intent) => {
    if (i.id === "prepare" && prep) onStartGoal(prep.plan.topic, prep.plan.goal);
    else if (i.id === "continue") onContinue();
    else if (i.id === "concept" && startWith) onStartWith(startWith);
    else if (i.id === "goal" && onGoal) onGoal();
    else if (i.id === "ask" && onAsk) onAsk();
    else if (i.id === "review" && dueHref) router.push(dueHref);
    else onStart();
  };
  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-col gap-3.5 px-8 pt-16 pb-8" data-testid="chat-home">
      <header className="flex flex-col items-center gap-2 text-center">
        <h1 ref={heading} tabIndex={-1} className="h-serif m-0 text-[42px] focus:outline-none leading-[1.15] font-semibold tracking-[-0.02em]">{CHAT_HOME_COPY.greeting(firstName)}</h1>
        <p className="body-serif m-0 max-w-[560px] text-base text-text-dim italic">{CHAT_HOME_COPY.line}</p>
      </header>
      <MessageBox placeholder={CHAT_HOME_COPY.placeholder} busy={busy} onSend={onType} chip={courseCode} testId="chat-home-box" />
      <Suggestions items={intents.filter((i) => (i.id !== "review" || !!dueHref) && (i.id !== "goal" || !!onGoal)).map((i) => ({ id: i.id, label: i.title, go: () => pick(i) }))} disabled={busy} center />
      {closesCurrent && <p className="m-0 text-center text-md text-text-muted">{CHAT_HOME_COPY.wrapsUp(closesCurrent)}</p>}
      {children}
    </div>
  );
}
