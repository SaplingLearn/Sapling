"use client";
/**
 * The Study guide box of the Study tools: the larger one, under Quiz and
 * Flashcards.
 *
 * Left: the guide's title, when it was made and where it stands, its tags and
 * "Open guide", pinned low. Right: a tinted panel the full height of the box
 * with the section the guide gives the most room, how many sections are read
 * and the guide's four counts. With no guide, the same box offers a new one.
 *
 * Presentational: ./tilesModel.ts picks the guide and words it. Three parts
 * draw only when there is something to draw: the status in the "Made" line
 * (an empty `statusLabel`), "Most room" (a guide with no section yet) and
 * the progress bar (`sectionsTotal` 0: how far the student has read is not
 * known, so no bar is drawn rather than an empty one).
 */
import React from "react";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import { TileAction, TileBox, TileHeader, TileLink, type Navigate } from "./tileParts";

export type GuideTileProps = {
  guide: {
    title: string; madeLabel: string; statusLabel: string; saved: boolean; tags: string[];
    sectionsDone: number; sectionsTotal: number; mostRoom: string | null;
    counts: { sections: number; blocks: number; practice: number; minutes: number };
  } | null;
  /** The guide in the reader; null with no guide. */
  openHref: string | null;
  newHref: string;
  allHref: string;
  /** The hub passes nav.leaveTo. */
  onNavigate: (href: string) => void;
};

type Guide = NonNullable<GuideTileProps["guide"]>;

/** The four counts, worded as a card of the Study Guides home words them. */
const FIGURES: { key: keyof Guide["counts"]; one: string; many: string }[] = [
  { key: "sections", one: "Section", many: "Sections" },
  { key: "blocks", one: "Block", many: "Blocks" },
  { key: "practice", one: "Practice", many: "Practice" },
  { key: "minutes", one: "Minute", many: "Minutes" },
];

/** "Made Jul 6 · Not finished · Not saved to Library", less the parts that are blank. */
const madeLine = (guide: Guide): string =>
  [guide.madeLabel, guide.statusLabel, guide.saved ? "Saved to Library" : "Not saved to Library"].filter(Boolean).join(" · ");

/** One segment per section, the read ones filled. */
function Progress({ done, total }: { done: number; total: number }) {
  const read = Math.max(0, Math.min(done, total));
  const text = `${read} of ${total} ${total === 1 ? "section" : "sections"}`;
  return (
    <div data-testid="guide-tile-progress">
      <div className="mb-1.5 flex justify-between gap-2 text-xs text-text-muted">
        <span>Progress</span>
        <span>{text}</span>
      </div>
      <div role="img" aria-label={`${text} done`} className="flex gap-1">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} data-done={i < read} className={cn("h-1.5 flex-1 rounded-full", i < read ? "bg-state-mastery" : "bg-state-neutral")} />
        ))}
      </div>
    </div>
  );
}

/** Four numbers over their labels, a hairline between each. */
function Figures({ counts }: { counts: Guide["counts"] }) {
  return (
    <dl className="m-0 flex gap-3 border-t border-border pt-3.5">
      {FIGURES.map((figure, i) => (
        // The label is the term, so it comes first for a reader; it is drawn under its number.
        <div key={figure.key} data-testid={`guide-tile-${figure.key}`} className={cn("flex min-w-0 flex-1 flex-col-reverse", i > 0 && "border-l border-border pl-3")}>
          <dt className="text-xs text-text-muted">{counts[figure.key] === 1 ? figure.one : figure.many}</dt>
          <dd className="h-sans m-0 text-2xl text-text tabular-nums">{counts[figure.key]}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The two sides share the width 1 to 1.25 (near the mock's 1 to 1.4), the
 * panel under the guide when narrow. Side by side once the Study tools column
 * (StudyTools' `@container/tools`, the box's enclosing container) is 32rem:
 * the box cannot query its own width, and a flex-wrap with fixed bases
 * stacked it at a 1280px window, where the column is ~560px.
 */
function GuideBody({ guide, openHref, onNavigate }: { guide: Guide; openHref: string | null; onNavigate: Navigate }) {
  return (
    <div className="grid flex-1 gap-x-6 gap-y-4.5 @lg/tools:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="flex min-w-0 flex-col gap-2.5">
        <h3 className="h-sans m-0 text-2xl tracking-[-0.01em] text-text wrap-anywhere">{guide.title}</h3>
        <p data-testid="guide-tile-made" className="m-0 text-sm text-text-muted">{madeLine(guide)}</p>
        {guide.tags.length > 0 && (
          <ul aria-label="Guide tags" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {guide.tags.map((tag, i) => <li key={`${i}-${tag}`}><Chip>{tag}</Chip></li>)}
          </ul>
        )}
        {openHref && (
          <div className="mt-auto pt-2">
            <TileAction link={{ label: "Open guide", href: openHref }} primary onNavigate={onNavigate} />
          </div>
        )}
      </div>
      <div data-testid="guide-tile-panel" className="flex min-w-0 flex-col justify-between gap-3.5 rounded-md bg-bg-subtle p-4">
        {/* Kept even when blank, so the counts stay at the foot of the panel. */}
        <div>
          {guide.mostRoom && (
            <>
              <div className="text-xs text-text-muted">Most room</div>
              <div className="text-lg leading-snug font-semibold text-text">{guide.mostRoom}</div>
            </>
          )}
        </div>
        {guide.sectionsTotal > 0 && <Progress done={guide.sectionsDone} total={guide.sectionsTotal} />}
        <Figures counts={guide.counts} />
      </div>
    </div>
  );
}

/** No guide for this course yet: the way to make one, in the same box. */
function GuideEmpty({ newHref, onNavigate }: { newHref: string; onNavigate: Navigate }) {
  return (
    <div data-testid="guide-tile-empty" className="flex flex-1 flex-col items-start justify-center gap-2 rounded-md bg-bg-subtle p-4">
      <h3 className="h-sans m-0 text-xl text-text">No study guide yet</h3>
      <p className="m-0 mb-1.5 text-md text-text-dim">Make one from your course material, for an exam, an assignment or the whole course.</p>
      <TileAction link={{ label: "New study guide", href: newHref }} primary onNavigate={onNavigate} />
    </div>
  );
}

export function GuideTile({ guide, openHref, newHref, allHref, onNavigate }: GuideTileProps) {
  const headingId = React.useId();
  return (
    <TileBox labelledBy={headingId} className="min-h-72.5 gap-3.5">
      <TileHeader tool="guide" title="Study guide" headingId={headingId}>
        {/* With no guide the body's own "New study guide" is the way in. */}
        {guide && <TileLink link={{ label: "New guide", href: newHref }} onNavigate={onNavigate} />}
        <TileLink link={{ label: "All guides", href: allHref }} onNavigate={onNavigate} />
      </TileHeader>
      {guide
        ? <GuideBody guide={guide} openHref={openHref} onNavigate={onNavigate} />
        : <GuideEmpty newHref={newHref} onNavigate={onNavigate} />}
    </TileBox>
  );
}
