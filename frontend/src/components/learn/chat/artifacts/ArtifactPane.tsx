"use client";
// The artifacts pane (`tutor_chat`): it docks beside the conversation with a
// straight edge and pushes it over, or goes full screen. It lists what the
// session and the course already hold (each kind only when there is one) and
// opens one in place. "Make something" adds to what exists: flashcards through
// the Flashcards generator, a guide or a quiz where they live.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { generateFlashcards, rateFlashcard } from "@/lib/api";
import { CrisisSupportCard } from "@/components/safety/CrisisSupportCard";
import type { CrisisSupport } from "@/lib/crisisSupport";
import { EmptyState, SegmentedControl } from "@/components/ui";
import { Icon } from "../../../Icon";
import { Block, Body, Glyph } from "./Block";
import { KIND, artifactMeta, artifactPreview, sortArtifacts, type Artifact } from "./model";
import { ArtifactView, type ArtifactLinks } from "./ArtifactView";

export const PANE_COPY = {
  heading: "Artifacts",
  empty: "Nothing here yet",
  emptyBody: "The plan, flashcards, notes and study guides for this course show up here. Make one below.",
  make: "Make something",
  makeLine: "Flashcards are made here from this course. Study guides and quizzes open where they live.",
  cardsMade: (n: number, topic: string) => `Added ${n} ${n === 1 ? "card" : "cards"} to ${topic}.`,
  cardsNone: "No cards came back for that topic. Try a narrower one.",
  cardsFailed: "Couldn't make cards just now. Try again.",
  withheld: (n: number) => `${n} held back because ${n === 1 ? "it gives" : "they give"} away a check you haven't answered.`,
};

/** "Make something": flashcards here (topic and count, the generator's own
 *  inputs), the other kinds where they are made. */
function MakeSomething({ userId, courseId, topics, links, onMade }: {
  userId: string;
  courseId: string | null;
  topics: string[];
  links: ArtifactLinks;
  onMade: (note: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState(topics[0] ?? "");
  const [count, setCount] = useState<5 | 10>(5);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [crisis, setCrisis] = useState<CrisisSupport | null>(null);
  const make = () => {
    if (!topic.trim() || busy) return;
    setBusy(true); setNote(null);
    generateFlashcards(userId, topic.trim(), count, undefined, courseId ?? undefined)
      .then((r) => {
        if (r.crisis_support) { setCrisis(r.crisis_support); return; }
        const n = r.flashcards?.length ?? 0;
        const line = n ? PANE_COPY.cardsMade(n, topic.trim()) : PANE_COPY.cardsNone;
        const held = r.withheld ? ` ${PANE_COPY.withheld(r.withheld)}` : "";
        setNote(line + held);
        if (n) { onMade(line); setOpen(false); }
      }, () => setNote(PANE_COPY.cardsFailed))
      .finally(() => setBusy(false));
  };
  if (crisis) return <CrisisSupportCard support={crisis} onDismiss={() => setCrisis(null)} />;
  return (
    <Block tone="accent" glyph="M12 5v14M5 12h14" label={PANE_COPY.make} testId="artifact-make">
      <Body>
        <span className="text-md text-text-dim">{PANE_COPY.makeLine}</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={cn("rounded-full border px-3.5 py-1.5 text-sm font-medium", open ? "border-accent bg-accent text-accent-fg" : "border-border bg-bg-subtle text-text-dim hover:text-text")}
            aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="artifact-make-cards">Flashcards</button>
          {links.newGuide && <a className="rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 text-sm font-medium text-text-dim hover:text-text" href={links.newGuide}>Study guide</a>}
          {links.quiz && <a className="rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 text-sm font-medium text-text-dim hover:text-text" href={links.quiz}>Practice quiz</a>}
          <a className="rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 text-sm font-medium text-text-dim hover:text-text" href="/notetaker">Notes</a>
        </div>
        {open && (
          <div className="flex flex-col gap-3 border-t border-border pt-3.5">
            <strong className="text-md">Topic</strong>
            {topics.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {topics.map((t) => (
                  <button key={t} type="button" aria-pressed={topic === t} onClick={() => setTopic(t)} data-testid={`artifact-make-topic-${t}`}
                    className={cn("rounded-full border px-3.5 py-1.5 text-sm font-medium", topic === t ? "border-accent bg-accent text-accent-fg" : "border-border bg-bg-subtle text-text-dim")}>{t}</button>
                ))}
              </div>
            )}
            <input aria-label="Topic" className="h-9 rounded-md border border-border bg-bg-input px-3 text-base" value={topic} onChange={(e) => setTopic(e.target.value)} data-testid="artifact-make-topic" />
            <strong className="text-md">How many</strong>
            <SegmentedControl ariaLabel="How many cards" options={[{ value: 5, label: "5 cards" }, { value: 10, label: "10 cards" }]} value={count} onChange={(v) => setCount(v as 5 | 10)} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn--primary" aria-disabled={busy || !topic.trim()} onClick={make} data-testid="artifact-make-cards-go">{busy ? "Making cards…" : "Make cards"}</button>
              <button type="button" className="btn" onClick={() => setOpen(false)} data-testid="artifact-make-cancel">Cancel</button>
            </div>
          </div>
        )}
        {note && <span role="status" className="text-md text-text-dim">{note}</span>}
      </Body>
    </Block>
  );
}

export function ArtifactTile({ a, onOpen }: { a: Artifact; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} data-testid={`artifact-row-${a.id}`}
      className="flex flex-col gap-1 rounded-lg border border-border bg-bg-panel p-2 pb-3 text-left font-sans transition-colors hover:border-accent">
      <span className="line-clamp-4 h-[88px] overflow-hidden rounded-md border border-border bg-bg-subtle px-3 py-2.5 text-xs leading-[1.45] text-text-dim">{artifactPreview(a)}</span>
      <span className="px-1 text-base font-semibold">{a.title}</span>
      <span className="px-1 text-sm text-text-muted">{KIND[a.kind].label} · {artifactMeta(a)}</span>
    </button>
  );
}

export function ArtifactPane({ artifacts, label, openId, setOpenId, wide, setWide, canDock = true, onClose, closeTestId = "artifact-pane-close", userId, courseId, topics, links, map, word, onConcept, onStartMaterial, onMade, failed = [] }: {
  artifacts: Artifact[];
  /** Over the list: "This session", or the course's code. */
  label: string;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  wide: boolean;
  setWide: (wide: boolean) => void;
  /** False where there is nothing to dock beside (the course page): always full screen. */
  canDock?: boolean;
  onClose: () => void;
  /** The session's pane closes as the panel's Hide (`tutor-panel-hide`), so focus hands back the same way. */
  closeTestId?: string;
  userId: string;
  courseId: string | null;
  topics: string[];
  links: ArtifactLinks;
  map?: React.ReactNode;
  word: (score: number | null) => string;
  onConcept?: (id: string) => void;
  onStartMaterial?: (title: string) => void;
  onMade: (note: string) => void;
  failed?: string[];
}) {
  const list = sortArtifacts(artifacts);
  const open = list.find((a) => a.id === openId) ?? null;
  const title = open ? open.title : PANE_COPY.heading;
  return (
    <aside aria-label={PANE_COPY.heading} data-testid="artifact-pane" data-wide={wide ? "true" : "false"}
      className={cn("flex min-h-0 flex-col border-border bg-bg-subtle", wide ? "h-full w-full flex-1" : "w-[440px] flex-none border-l" /* ARTIFACT_PANE_W */)}>
      <div className={cn("flex min-h-[119px] flex-none items-start gap-1.5 border-b border-border pt-[22px] pb-4", wide ? "px-[max(32px,calc((100%-820px)/2))]" : "px-[18px]")}>
        <div className="min-w-0 flex-1">
          {open ? (
            <button type="button" className="inline-flex items-center gap-1 text-md text-text-muted hover:text-text" onClick={() => setOpenId(null)} data-testid="artifact-pane-back">
              <Glyph d="m15 6-6 6 6 6" size={12} /> All artifacts
            </button>
          ) : <span className="label-micro">{label}</span>}
          <h2 className="mt-1.5 font-display text-[19px] leading-tight font-medium">{title}</h2>
          {open && <span className="mt-0.5 block text-md text-text-muted">{KIND[open.kind].line}</span>}
        </div>
        {open && canDock && (
          <button type="button" className="grid size-[30px] place-items-center rounded-sm text-text-dim hover:bg-bg-soft hover:text-text" onClick={() => setWide(!wide)}
            aria-label={wide ? "Exit full screen" : "Full screen"} title={wide ? "Exit full screen" : "Full screen"} data-testid="artifact-pane-wide">
            <Glyph d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" size={14} />
          </button>
        )}
        <button type="button" className="grid size-[30px] place-items-center rounded-sm text-text-dim hover:bg-bg-soft hover:text-text" onClick={onClose}
          aria-label="Close artifacts" title="Close" data-testid={closeTestId}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className={cn("min-h-0 flex-1 overflow-y-auto pt-2.5 pb-6", wide ? "px-[max(32px,calc((100%-820px)/2))]" : "px-[18px]")}>
        <div className="flex flex-col gap-3.5">
          {open ? (
            <ArtifactView a={open} links={links} map={map} word={word} onConcept={onConcept} onStartMaterial={onStartMaterial}
              onRate={(id, n) => rateFlashcard(userId, id, n)} />
          ) : (
            <>
              <MakeSomething userId={userId} courseId={courseId} topics={topics} links={links} onMade={onMade} />
              {list.length > 0 ? (
                <div className={cn("grid gap-2.5", wide ? "grid-cols-3" : "grid-cols-2")} data-testid="artifact-list">
                  {list.map((a) => <ArtifactTile key={a.id} a={a} onOpen={() => setOpenId(a.id)} />)}
                </div>
              ) : <EmptyState title={PANE_COPY.empty} body={PANE_COPY.emptyBody} />}
              {failed.length > 0 && <span role="status" className="text-md text-text-muted">Couldn&apos;t load your {failed.join(", ")}.</span>}
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
