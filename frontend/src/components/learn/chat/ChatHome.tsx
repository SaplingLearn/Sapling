"use client";
// The Tutor home (Chat.dc.html's first screen): the greeting, one message box
// with the course it starts in, the starts under it as pills, and the recent
// artifacts card. What is typed starts a chat on it (its first message); a
// pill opens New plan with its exam or concept picked
// (docs/design/tutor-plans-hierarchy.md "Where each start goes").
import React, { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";
import type { GraphNode } from "@/lib/data";
import type { PlanPick } from "../plans/newPlan/model";
import { intentsFor, usePrepare, type Intent } from "./intents";
import { MessageBox, Suggestions, type BoxCourse } from "./MessageBox";
import type { AttachedFile, AttachSource } from "@/components/chat/AttachPicker";
import { cn } from "@/lib/cn";
import { greeting } from "@/lib/greeting";
import { TUTOR_GUTTER } from "../tutor/gutter";

export const CHAT_HOME_COPY = {
  line: "Ask anything about your courses, or make a plan to study for something.",
  placeholder: "Ask anything, or tell me what’s coming up",
};

/** The greeting reads the clock once per render; nothing to subscribe to. */
const noClock = () => () => {};

export function ChatHome({
  firstName, course, startWith, busy, courseId, nodes, onPick, onType, attach, screenshotUser,
  waiting = false, children,
}: {
  firstName: string | null;
  /** The course the box starts in (its picker). */
  course: BoxCourse | null;
  /** The concept "Learn <concept>" offers (the weakest one not yet mastered). */
  startWith: { id: string; name: string } | null;
  busy: boolean;
  courseId: string | null;
  nodes: readonly GraphNode[];
  /** A pill: New plan with its exam or concept picked. */
  onPick: (pick: PlanPick) => void;
  /** What the student typed: starts a chat, the text its first message (with the files picked for it). */
  onType: (text: string, files?: readonly AttachedFile[], imageIds?: readonly string[]) => void;
  /** Whose screenshots the box can carry (components/chat/Screenshots.tsx). */
  screenshotUser?: string | null;
  /** The box's "+": the Library files the chat can start with. */
  attach?: AttachSource | null;
  /** The home is laid out but not shown yet: what sits under the box is still
   *  loading and its height is not known, so showing the block now would move it. */
  waiting?: boolean;
  /** What sits under the box (the recent artifacts). */
  children?: React.ReactNode;
}) {
  const prep = usePrepare(courseId, nodes);
  // The browser's clock: a server render's hour is UTC's, so the server (and
  // hydration) draws a blank line and the browser fills it in (lib/greeting.ts).
  const hello = useSyncExternalStore(noClock, () => greeting(new Date(), firstName), () => null);
  const intents = intentsFor({ prepare: prep, startWith });
  const m = useMotionPresets();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (waiting) return; // a hidden heading cannot take focus
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    heading.current?.focus({ preventScroll: true });
  }, [waiting]);
  const pick = (i: Intent) => {
    if (i.id === "prepare" && prep) onPick({ target: prep.id });
    else if (i.id === "concept" && startWith) onPick({ concept: startWith.id });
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
          {/* truncate clips at the padding box, and this serif's descenders
              fall below a 1.15 line: the padding gives them room, the
              negative margin keeps the layout where it was. */}
          <h1 ref={heading} tabIndex={-1} className="h-serif mx-0 -my-[0.2em] max-w-full truncate py-[0.2em] text-6xl leading-[1.15] tracking-[-0.02em] focus:outline-none max-md:text-4xl">
            {hello ?? "\u00a0"}
          </h1>
          <p className="body-serif mt-2 mb-0 max-w-140 text-base leading-[1.55] text-text-dim italic">{CHAT_HOME_COPY.line}</p>
        </div>
      </header>
      <div className={cn("pt-3.5", TUTOR_GUTTER)}>
        <div className="mx-auto flex max-w-215 flex-col gap-3.5">
          <div className="flex flex-col gap-2">
            <MessageBox placeholder={CHAT_HOME_COPY.placeholder} busy={busy} onSend={onType} course={course} attach={attach}
              screenshotUser={screenshotUser} testId="chat-home-box" />
            <Suggestions items={intents.map((i) => ({ id: i.id, label: i.title, go: () => pick(i) }))} disabled={busy} center />
          </div>
          {children}
        </div>
      </div>
      </motion.div>
    </motion.div>
  );
}
