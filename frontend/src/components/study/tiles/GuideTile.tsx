"use client";
/**
 * The Study guide box of the Study tools, under Quiz, Flashcards and Review:
 * somewhere to carry on reading (owner, 2026-12-10).
 *
 * The guide's title and one plain line about it (what it is for, when it was
 * made, how long it reads; no chips), a bar with a segment per section, the
 * read ones filled, the section to read next, and one button that goes on
 * ("Start reading", "Continue", "Read again"). With no guide, the same box
 * offers a new one.
 *
 * Presentational: ./tilesModel.ts picks the guide and words it.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { TileAction, TileBox, TileHeader, TileLink, type Navigate } from "./tileParts";

export type GuideTileProps = {
  guide: {
    title: string; madeLabel: string;
    /** "Not finished" while the guide is written, "Could not finish"; else "". */
    statusLabel: string;
    /** What it is for ("Midterm 2", "Exam prep"). */
    tags: string[];
    sectionsDone: number; sectionsTotal: number;
    /** The first section not read yet; null when every one is. */
    next: string | null;
    minutes: number;
    /** "Start reading", "Continue" or "Read again". */
    action: string;
  } | null;
  /** The guide in the reader; null with no guide. */
  openHref: string | null;
  newHref: string;
  allHref: string;
  /** The hub passes nav.leaveTo. */
  onNavigate: (href: string) => void;
};

type Guide = NonNullable<GuideTileProps["guide"]>;

/** "Midterm 2 · Exam prep · Made Jul 6 · 14 min read · Not finished", less the blank parts. */
const aboutLine = (guide: Guide): string =>
  [...guide.tags, guide.madeLabel, guide.minutes > 0 ? `${guide.minutes} min read` : "", guide.statusLabel].filter(Boolean).join(" · ");

/** One segment per section, the read ones filled. */
function Progress({ done, total }: { done: number; total: number }) {
  const read = Math.max(0, Math.min(done, total));
  const text = `${read} of ${total} ${total === 1 ? "section" : "sections"} read`;
  return (
    <div data-testid="guide-tile-progress" className="flex flex-col gap-1.5">
      <div role="img" aria-label={text} className="flex gap-1">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} data-done={i < read} className={cn("h-2 flex-1 rounded-full", i < read ? "bg-state-mastery" : "bg-state-neutral")} />
        ))}
      </div>
      <span aria-hidden="true" className="text-sm text-text-muted">{text}</span>
    </div>
  );
}

/** The section to read next, or that the guide is read through. */
function Next({ guide }: { guide: Guide }) {
  if (guide.sectionsTotal === 0) return null;
  return (
    <div data-testid="guide-tile-next" className="flex flex-col gap-0.5 border-t border-border pt-3">
      <span className="text-xs text-text-muted">{guide.next ? "Up next" : "Read through"}</span>
      <span className="truncate text-lg leading-snug font-semibold text-text" title={guide.next ?? undefined}>
        {guide.next ?? "Every section is read"}
      </span>
    </div>
  );
}

function GuideBody({ guide, openHref, onNavigate }: { guide: Guide; openHref: string | null; onNavigate: Navigate }) {
  return (
    <div className="flex flex-1 flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <h3 className="h-sans m-0 text-2xl tracking-[-0.01em] text-text wrap-anywhere">{guide.title}</h3>
        <p data-testid="guide-tile-about" className="m-0 text-sm text-text-muted">{aboutLine(guide)}</p>
      </div>
      {guide.sectionsTotal > 0 && <Progress done={guide.sectionsDone} total={guide.sectionsTotal} />}
      <Next guide={guide} />
      {openHref && (
        <div className="mt-auto pt-1.5">
          <TileAction link={{ label: guide.action, href: openHref }} primary onNavigate={onNavigate} />
        </div>
      )}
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
    <TileBox labelledBy={headingId} className="gap-3.5">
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
