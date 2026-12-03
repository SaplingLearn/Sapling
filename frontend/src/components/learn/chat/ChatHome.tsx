"use client";
// New session in the chat-first Tutor (Chat.dc.html's first screen): the
// greeting, one message box with the course it starts in, the starts under it
// as pills, and the recent artifacts card. What is typed names the session and
// the check-in picks its concepts, as a whole-course start does (prose never
// sets a goal's concepts).
import React, { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";
import type { LoopGoal } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { SidebarGlyph } from "../tutor/TutorIcons";
import { intentsFor, usePrepare, type Intent } from "./intents";
import { MessageBox, Suggestions, type BoxCourse } from "./MessageBox";
import { cn } from "@/lib/cn";
import { TUTOR_GUTTER } from "../tutor/gutter";

export const CHAT_HOME_COPY = {
  greeting: (name: string | null, hour: number) => {
    const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    return name ? `${part}, ${name}` : part;
  },
  line: "Tell Clov what’s coming up, or what you’re stuck on. It asks a couple of quick questions, then you work through it together.",
  placeholder: "What are we working on? e.g. recursion and the linked list stuff for the midterm",
  showSessions: "Show sessions",
};

/** The design's back link (`.x-back`): Show sessions while the sidebar is hidden. */
export function ShowSessions({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" data-testid="tutor-sidebar-show" aria-label="Show tutor sidebar" onClick={onClick}
      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent px-0 pt-0 pb-1 font-sans text-md text-text-muted hover:text-text">
      <SidebarGlyph size={12} /> {CHAT_HOME_COPY.showSessions}
    </button>
  );
}

export function ChatHome({
  firstName, course, startWith, dueCount, dueHref, busy, onStartWith, courseId, nodes, onStartGoal, onAsk, onType, onShowSide, waiting = false, children,
}: {
  firstName: string | null;
  /** The course the box starts in (its picker). */
  course: BoxCourse | null;
  startWith: { id: string; name: string } | null;
  dueCount: number | null;
  dueHref: string | null;
  busy: boolean;
  onStartWith: (concept: { id: string; name: string }) => void;
  courseId: string | null;
  nodes: readonly GraphNode[];
  onStartGoal: (topic: string, goal: LoopGoal) => void;
  onAsk?: () => void;
  /** What the student typed: starts a session named for it. */
  onType: (text: string) => void;
  /** Present while the sidebar is hidden. */
  onShowSide?: (() => void) | null;
  /** The home is laid out but not shown yet: what sits under the box is still
   *  loading and its height is not known, so showing the block now would move it. */
  waiting?: boolean;
  /** What sits under the box (the recent artifacts). */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const prep = usePrepare(courseId, nodes);
  const [hour] = useState(() => new Date().getHours());
  const intents = intentsFor({ prepare: prep, ask: !!onAsk, startWith, dueCount, dueHref });
  const m = useMotionPresets();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (waiting) return; // a hidden heading cannot take focus
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    heading.current?.focus({ preventScroll: true });
  }, [waiting]);
  const pick = (i: Intent) => {
    if (i.id === "prepare" && prep) onStartGoal(prep.plan.topic, prep.plan.goal);
    else if (i.id === "concept" && startWith) onStartWith(startWith);
    else if (i.id === "ask" && onAsk) onAsk();
    else if (i.id === "review" && dueHref) router.push(dueHref);
  };
  return (
    // The greeting, the box and what sits under it are one block, centred in
    // the page's height (owner, 2026-12-01); taller than the page, it scrolls.
    // The block glides to its new place when what sits under the box changes
    // height (a course with no artifacts, owner 2026-12-03): position only, so
    // nothing in it is stretched, and not at all under reduced motion.
    <motion.div layoutScroll className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="chat-home" aria-busy={waiting || undefined}>
      <motion.div layout="position" transition={m.transition.base} className={cn("my-auto flex flex-col py-10", waiting && "invisible")}>
      <header className={cn("flex shrink-0 justify-center pb-1.5 text-center", TUTOR_GUTTER)}>
        <div className="flex w-full min-w-0 flex-col items-center">
          {onShowSide && <ShowSessions onClick={onShowSide} />}
          {/* truncate clips at the padding box, and this serif's descenders
              fall below a 1.15 line: the padding gives them room, the
              negative margin keeps the layout where it was. */}
          <h1 ref={heading} tabIndex={-1} className="h-serif mx-0 -my-[0.2em] max-w-full truncate py-[0.2em] text-6xl leading-[1.15] tracking-[-0.02em] focus:outline-none max-md:text-4xl">
            {CHAT_HOME_COPY.greeting(firstName, hour)}
          </h1>
          <p className="body-serif mt-2 mb-0 max-w-[560px] text-base leading-[1.55] text-text-dim italic">{CHAT_HOME_COPY.line}</p>
        </div>
      </header>
      <div className={cn("pt-3.5", TUTOR_GUTTER)}>
        <div className="mx-auto flex max-w-[860px] flex-col gap-3.5">
          <div className="flex flex-col gap-2">
            <MessageBox placeholder={CHAT_HOME_COPY.placeholder} busy={busy} onSend={onType} course={course} testId="chat-home-box" />
            <Suggestions items={intents.map((i) => ({ id: i.id, label: i.title, go: () => pick(i) }))} disabled={busy} center />
          </div>
          {children}
        </div>
      </div>
      </motion.div>
    </motion.div>
  );
}
