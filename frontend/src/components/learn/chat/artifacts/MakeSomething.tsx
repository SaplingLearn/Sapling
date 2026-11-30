"use client";
// "Make something" in the artifacts pane: flashcards through the Flashcards
// generator (they join the student's own set), and the four lesson artifacts
// through /api/learn/artifacts (§13 A154); a study guide, a quiz and notes
// open where they are made. Every kind takes a topic: the plan's concepts are
// offered, and anything can be typed.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { generateFlashcards } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { CrisisSupportCard } from "@/components/safety/CrisisSupportCard";
import type { CrisisSupport } from "@/lib/crisisSupport";
import { SegmentedControl } from "@/components/ui";
import { Block, Body } from "./Block";
import { makeArtifact, type LessonKind } from "./api";
import type { ArtifactLinks } from "./ArtifactView";

export const MAKE_COPY = {
  make: "Make something",
  line: "Made from this course's material. Study guides and quizzes open where they live.",
  topic: "Topic",
  count: "How many",
  cancel: "Cancel",
  cardsMade: (n: number, topic: string) => `Added ${n} ${n === 1 ? "card" : "cards"} to ${topic}.`,
  cardsNone: "No cards came back for that topic. Try a narrower one.",
  failed: "Couldn't make that just now. Try again.",
  withheld: (n: number) => `${n} held back because ${n === 1 ? "it gives" : "they give"} away a check you haven't answered.`,
  made: (label: string) => `Made your ${label.toLowerCase()}.`,
};

type Mode = "cards" | LessonKind;
const LABEL: Record<Mode, string> = {
  cards: "Flashcards", example: "Worked example", trace: "Step-through", diagram: "Diagram", sheet: "Cheat sheet",
};
const GO: Record<Mode, string> = {
  cards: "Make cards", example: "Make the example", trace: "Make the step-through", diagram: "Make the diagram", sheet: "Make the cheat sheet",
};
const MODES: Mode[] = ["cards", "example", "trace", "diagram", "sheet"];

const PILL = "rounded-full border px-3.5 py-1.5 text-sm font-medium";
const PILL_OFF = "border-border bg-bg-subtle text-text-dim hover:text-text";
const PILL_ON = "border-accent bg-accent text-accent-fg";

export function MakeSomething({ userId, courseId, sessionId = null, topics, links, onMade }: {
  userId: string;
  courseId: string | null;
  sessionId?: string | null;
  topics: string[];
  links: ArtifactLinks;
  /** Something was made: a line to show, and the artifact to open (lesson kinds). */
  onMade: (note: string, openId?: string) => void;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [topic, setTopic] = useState(topics[0] ?? "");
  const [count, setCount] = useState<5 | 10>(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [crisis, setCrisis] = useState<CrisisSupport | null>(null);
  const t = topic.trim();

  const makeCards = () => generateFlashcards(userId, t, count, undefined, courseId ?? undefined).then((r) => {
    if (r.crisis_support) { setCrisis(r.crisis_support); return; }
    const n = r.flashcards?.length ?? 0;
    const line = n ? MAKE_COPY.cardsMade(n, t) : MAKE_COPY.cardsNone;
    setNote(line + (r.withheld ? ` ${MAKE_COPY.withheld(r.withheld)}` : ""));
    if (n) { onMade(line); setMode(null); }
  });
  const makeLesson = (kind: LessonKind) => makeArtifact(userId, courseId!, kind, t, sessionId).then((r) => {
    if (r.crisis_support) { setCrisis(r.crisis_support); return; }
    if (!r.artifact) { setNote(MAKE_COPY.failed); return; }
    onMade(MAKE_COPY.made(LABEL[kind]), `made:${r.artifact.id}`);
    setMode(null);
  });
  const go = () => {
    if (!mode || !t || busy || (mode !== "cards" && !courseId)) return;
    setBusy(true); setNote(null);
    (mode === "cards" ? makeCards() : makeLesson(mode))
      .catch((err: unknown) => setNote(humanizeError(err, MAKE_COPY.failed)))
      .finally(() => setBusy(false));
  };

  if (crisis) return <CrisisSupportCard support={crisis} onDismiss={() => setCrisis(null)} />;
  return (
    <Block tone="accent" glyph="M12 5v14M5 12h14" label={MAKE_COPY.make} testId="artifact-make">
      <Body>
        <span className="text-md text-text-dim">{MAKE_COPY.line}</span>
        <div className="flex flex-wrap gap-1.5">
          {MODES.filter((m) => m === "cards" || courseId).map((m) => (
            <button key={m} type="button" className={cn(PILL, mode === m ? PILL_ON : PILL_OFF)} aria-pressed={mode === m}
              onClick={() => setMode((cur) => (cur === m ? null : m))} data-testid={`artifact-make-${m}`}>{LABEL[m]}</button>
          ))}
          {links.newGuide && <a className={cn(PILL, PILL_OFF)} href={links.newGuide}>Study guide</a>}
          {links.quiz && <a className={cn(PILL, PILL_OFF)} href={links.quiz}>Practice quiz</a>}
          <a className={cn(PILL, PILL_OFF)} href="/notetaker">Notes</a>
        </div>
        {mode && (
          <div className="flex flex-col gap-3 border-t border-border pt-3.5">
            <strong className="text-md">{MAKE_COPY.topic}</strong>
            {topics.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {topics.map((x) => (
                  <button key={x} type="button" aria-pressed={topic === x} onClick={() => setTopic(x)} data-testid={`artifact-make-topic-${x}`}
                    className={cn(PILL, topic === x ? PILL_ON : "border-border bg-bg-subtle text-text-dim")}>{x}</button>
                ))}
              </div>
            )}
            <input aria-label={MAKE_COPY.topic} className="h-9 rounded-md border border-border bg-bg-input px-3 text-base" value={topic}
              onChange={(e) => setTopic(e.target.value)} data-testid="artifact-make-topic" maxLength={300} />
            {mode === "cards" && (
              <>
                <strong className="text-md">{MAKE_COPY.count}</strong>
                <SegmentedControl ariaLabel="How many cards" options={[{ value: 5, label: "5 cards" }, { value: 10, label: "10 cards" }]}
                  value={count} onChange={(v) => setCount(v as 5 | 10)} />
              </>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn--primary" aria-disabled={busy || !t} onClick={go} data-testid={`artifact-make-${mode}-go`}>
                {busy ? "Making…" : GO[mode]}
              </button>
              <button type="button" className="btn" onClick={() => setMode(null)} data-testid="artifact-make-cancel">{MAKE_COPY.cancel}</button>
            </div>
          </div>
        )}
        {note && <span role="status" className="text-md text-text-dim">{note}</span>}
      </Body>
    </Block>
  );
}
