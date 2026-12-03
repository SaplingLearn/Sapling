"use client";
// "Make something" in the session's artifacts pane (Chat.dc.html): a pill per
// kind. A kind made here opens its set-up (Artifacts.dc.html "Set-up"): what
// Clov picked, the student's to change, then Make it. Flashcards go through
// the Flashcards generator (they join the student's own set), the four lesson
// kinds through /api/learn/artifacts (§13 A154). Notes, a practice set and a
// study guide are made where they live, so their pills go there; the mistake
// log is opened, never made.
import React, { useState } from "react";
import { generateFlashcards } from "@/lib/api";
import { cn } from "@/lib/cn";
import { humanizeError } from "@/lib/errorMessage";
import { CrisisSupportCard } from "@/components/safety/CrisisSupportCard";
import type { CrisisSupport } from "@/lib/crisisSupport";
import { Actions, Block, Body, Callout } from "./Block";
import { makeArtifact, type LessonKind } from "./api";
import type { ArtifactLinks } from "./ArtifactView";
import { PILL } from "./ArtifactTile";
import { KIND, type Artifact } from "./model";
import { Thumb } from "./Thumb";

export type Mode = "flashcards" | LessonKind;
const MODES: readonly Mode[] = ["flashcards", "example", "trace", "diagram", "sheet"];
const isMode = (s: string): s is Mode => (MODES as readonly string[]).includes(s);

/** The pane's id for a kind's set-up; `setupOf` reads it back. */
export const setupId = (m: Mode) => `setup:${m}`;
export const setupOf = (id: string | null): Mode | null => {
  const m = id?.startsWith("setup:") ? id.slice(6) : null;
  return m && isMode(m) ? m : null;
};
export const setupTitle = (m: Mode) => `New ${KIND[m].label.toLowerCase()}`;

export const MAKE_COPY = {
  make: "Make something",
  line: "Clov fills it in, you adjust",
  held: "Answer the open question first. Its hints are on the card.",
  covers: "What it covers",
  count: "How many",
  cancel: "Cancel",
  go: "Make it",
  busy: "Making…",
  picks: "These are Clov’s picks",
  changed: (n: number) => `${n} ${n === 1 ? "change" : "changes"} from Clov’s picks`,
  reset: "Reset to Clov’s picks",
  lead: (topic: string) => `You’re on ${topic}, so I’ve set this up around that. Change anything before I make it.`,
  leadNone: "Pick what it covers, then I’ll make it.",
  coverWhy: (topic: string) => `Clov’s pick: ${topic}, because it’s what you’re on.`,
  countWhy: "Clov’s pick: 5, enough for one pass through.",
  secondCopy: "Not a second copy",
  existing: (topic: string, n: number) => `You already have “${topic}” in Flashcards: ${n} ${n === 1 ? "card" : "cards"}. I’ll add to that set and skip any card you already have.`,
  openSet: "Open the set",
  cardsNone: "No cards came back for that topic. Try a narrower one.",
  failed: "Couldn't make that just now. Try again.",
  withheld: (n: number) => `${n} held back because ${n === 1 ? "it gives" : "they give"} away a check you haven't answered.`,
  made: (label: string) => `Made your ${label.toLowerCase()}.`,
  cardsMade: (n: number, topic: string) => `Added ${n} ${n === 1 ? "card" : "cards"} to ${topic}.`,
};

/** The pills, in the design's order. A pill whose kind can't be made here is absent. */
export function MakeSomething({ courseId, links, hasMistakes, topics, held = false, onSetup, onOpen }: {
  courseId: string | null;
  /** A graded question is open: nothing is made until it is answered (the
   *  card's own hints say what each one costs; a made lesson would not). */
  held?: boolean;
  links: ArtifactLinks;
  hasMistakes: boolean;
  topics: string[];
  onSetup: (m: Mode) => void;
  onOpen: (id: string) => void;
}) {
  const made = (m: Mode) => topics.length > 0 && (m === "flashcards" || !!courseId);
  const pill = (m: Mode) => made(m) && (
    <button key={m} type="button" className={cn(PILL, "disabled:cursor-not-allowed disabled:opacity-50")} disabled={held}
      title={held ? MAKE_COPY.held : KIND[m].line} onClick={() => onSetup(m)} data-testid={`artifact-make-${m === "flashcards" ? "cards" : m}`}>{KIND[m].label}</button>
  );
  return (
    <div className="flex flex-col gap-2.5 rounded-[14px] border border-border bg-bg-panel px-4 py-[15px] shadow-sm" data-testid="artifact-make">
      <div className="flex items-center justify-between gap-2">
        <span className="label-micro">{MAKE_COPY.make}</span>
        <span className="text-sm text-text-muted" role={held ? "status" : undefined} data-testid={held ? "artifact-make-held" : undefined}>{held ? MAKE_COPY.held : MAKE_COPY.line}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <a className={PILL} href="/notetaker" title={KIND.notes.line}>Notes</a>
        {pill("flashcards")}
        {links.quiz && <a className={PILL} href={links.quiz} title={KIND.practice.line}>{KIND.practice.label}</a>}
        {pill("example")}{pill("trace")}{pill("diagram")}{pill("sheet")}
        {hasMistakes && <button type="button" className={PILL} title={KIND.mistakes.line} onClick={() => onOpen("mistakes")} data-testid="artifact-make-mistakes">{KIND.mistakes.label}</button>}
        {links.newGuide && <a className={PILL} href={links.newGuide} title={KIND.guide.line}>{KIND.guide.label}</a>}
      </div>
    </div>
  );
}

/** What a set-up previews before anything is made: the kind's own artifact, or an empty one on the topic. */
function preview(mode: Mode, topic: string, have: readonly Artifact[]): Artifact {
  const mine = have.find((a) => a.kind === mode);
  if (mine) return mine;
  const head = { id: "preview", title: topic };
  switch (mode) {
    case "flashcards": return { kind: "flashcards", ...head, topic, cards: [{ id: "q", front: topic, back: "", topic }] };
    case "example": return { kind: "example", ...head, problem: topic, steps: [] };
    case "trace": return { kind: "trace", ...head, code: "", steps: [] };
    case "diagram": return { kind: "diagram", ...head, columns: [], rows: [], tracks: [] };
    case "sheet": return { kind: "sheet", ...head, takeaways: [], columns: [], rows: [], traps: [] };
  }
}

function Group({ label, why, children }: { label: string; why: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <strong>{label}</strong>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
      <span className="text-md text-text-muted">{why}</span>
    </div>
  );
}

/** A kind's set-up: Clov's picks (the topic it is on; five cards), the student's to change. */
export function SetupView({ mode, userId, courseId, sessionId, topics, have, held = false, onMade, onCancel, onOpen }: {
  mode: Mode;
  /** A graded question opened while this was on screen: Make it waits. */
  held?: boolean;
  userId: string;
  courseId: string | null;
  sessionId: string | null;
  topics: string[];
  /** What the course already holds (an existing deck on the topic is added to, not copied). */
  have: readonly Artifact[];
  onMade: (note: string, openId?: string) => void;
  onCancel: () => void;
  onOpen: (id: string) => void;
}) {
  const pick = topics[0] ?? "";
  const [topic, setTopic] = useState(pick);
  const [count, setCount] = useState<5 | 10>(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [crisis, setCrisis] = useState<CrisisSupport | null>(null);
  const changed = (topic !== pick ? 1 : 0) + (mode === "flashcards" && count !== 5 ? 1 : 0);
  const deck = mode === "flashcards" ? have.find((a) => a.kind === "flashcards" && a.topic === topic) : undefined;

  const makeCards = () => generateFlashcards(userId, topic, count, undefined, courseId ?? undefined).then((r) => {
    if (r.crisis_support) { setCrisis(r.crisis_support); return; }
    const n = r.flashcards?.length ?? 0;
    const line = n ? MAKE_COPY.cardsMade(n, topic) : MAKE_COPY.cardsNone;
    setNote(line + (r.withheld ? ` ${MAKE_COPY.withheld(r.withheld)}` : ""));
    if (n) onMade(line, `cards:${topic}`);
  });
  const makeLesson = (kind: LessonKind) => makeArtifact(userId, courseId!, kind, topic, sessionId).then((r) => {
    if (r.crisis_support) { setCrisis(r.crisis_support); return; }
    if (!r.artifact) { setNote(MAKE_COPY.failed); return; }
    onMade(MAKE_COPY.made(KIND[kind].label), `made:${r.artifact.id}`);
  });
  const go = () => {
    if (!topic || busy || held || (mode !== "flashcards" && !courseId)) return;
    setBusy(true); setNote(null);
    (mode === "flashcards" ? makeCards() : makeLesson(mode))
      .catch((err: unknown) => setNote(humanizeError(err, MAKE_COPY.failed)))
      .finally(() => setBusy(false));
  };

  if (crisis) return <CrisisSupportCard support={crisis} onDismiss={() => setCrisis(null)} />;
  return (
    <Block tone="accent" icon="art-sliders" label="Set-up" title="Clov filled this in" testId="artifact-setup"
      footer={<>
        <span role="status">{held ? MAKE_COPY.held : note ?? (changed ? MAKE_COPY.changed(changed) : MAKE_COPY.picks)}</span>
        {changed > 0 && <button type="button" className="btn btn--sm btn--ghost whitespace-nowrap" onClick={() => { setTopic(pick); setCount(5); }} data-testid="artifact-make-reset">{MAKE_COPY.reset}</button>}
      </>}>
      <Body>
        <div className="flex items-start gap-3.5">
          <Thumb a={preview(mode, topic, have)} className="h-[88px] w-[132px] flex-none px-2.5 py-2" />
          <span className="mt-1 text-md leading-normal text-text-dim">{pick ? MAKE_COPY.lead(pick) : MAKE_COPY.leadNone}</span>
        </div>
        {deck?.kind === "flashcards" && (
          <Callout label={MAKE_COPY.secondCopy}>
            <p className="m-0">{MAKE_COPY.existing(topic, deck.cards.length)}</p>
            <Actions className="mt-1.5"><button type="button" className="btn btn--sm" onClick={() => onOpen(deck.id)} data-testid="artifact-make-open-set">{MAKE_COPY.openSet}</button></Actions>
          </Callout>
        )}
        <Group label={MAKE_COPY.covers} why={MAKE_COPY.coverWhy(pick)}>
          {topics.map((x) => (
            <button key={x} type="button" className={PILL} aria-pressed={topic === x} onClick={() => setTopic(x)} data-testid={`artifact-make-topic-${x}`}>{x}</button>
          ))}
        </Group>
        {mode === "flashcards" && (
          <Group label={MAKE_COPY.count} why={MAKE_COPY.countWhy}>
            {([5, 10] as const).map((n) => (
              <button key={n} type="button" className={PILL} aria-pressed={count === n} onClick={() => setCount(n)} data-testid={`artifact-make-count-${n}`}>{n} cards</button>
            ))}
          </Group>
        )}
        <Actions>
          <button type="button" className="btn btn--primary whitespace-nowrap" aria-disabled={busy || held || !topic} onClick={go} data-testid={`artifact-make-${mode === "flashcards" ? "cards" : mode}-go`}>
            {busy ? MAKE_COPY.busy : MAKE_COPY.go}
          </button>
          <button type="button" className="btn" onClick={onCancel} data-testid="artifact-make-cancel">{MAKE_COPY.cancel}</button>
        </Actions>
      </Body>
    </Block>
  );
}
