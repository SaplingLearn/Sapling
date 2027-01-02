"use client";
/**
 * The Flashcards page's green block, split as the Study guides page's is
 * (studyGuide/home/GuidesNext.tsx): on the left what to do next, "Review
 * cards" with cards due (in the server's order) or "Practice cards" (the
 * course's whole deck) with none, and the way to a new set; on the right the
 * concepts it is about, each with its mastery.
 */
import React from "react";
import { plural } from "@/lib/plural";
import { roadmapStatusLine } from "../../study/RoadmapParts";
import { NextAction } from "../../study/shell";
import type { Concept } from "../../study/studyModel";
import { MiniRing } from "../../studyGuide/home/GuidesNext";
import { countsFor, normName, type HomeModel } from "./flashcardsModel";
import { dueSentence, dueSummary, dueTitle, reviewedFootnote, reviewedWeek } from "./listModel";

/** How many concepts the right half names. */
const SHOWN = 3;

interface Row {
  name: string;
  /** Mastery 0..100. */
  m: number;
  note: string;
}

/** The due cards' concepts in review order; with none due, the course's least
 *  ready ones (started ones first, as the guides' block has them). */
function rowsFor(model: HomeModel, concepts: Concept[], dueNames: string[]): Row[] {
  if (dueNames.length) {
    const mastery = new Map(concepts.map(c => [normName(c.name), c.m]));
    return dueNames.map(name => ({ name, m: mastery.get(normName(name)) ?? 0, note: `${countsFor(model.index, name).due} due` }));
  }
  const need = (c: Concept) => (c.st === "new" ? 100 : c.m);
  return concepts
    .filter(c => c.st !== "mastered")
    .sort((a, b) => need(a) - need(b))
    .map(c => ({ name: c.name, m: c.m, note: roadmapStatusLine(c) }));
}

function StartsWith({ label, rows }: { label: string; rows: Row[] }) {
  const id = React.useId();
  const more = rows.length - SHOWN;
  return (
    <>
      <p id={id} className="m-0 text-sm">{label}</p>
      <ul aria-labelledby={id} className="m-0 flex list-none flex-col gap-1.5 p-0">
        {rows.slice(0, SHOWN).map(row => (
          <li key={row.name} className="flex h-8.5 min-w-0 items-center gap-2.5 rounded-md bg-sidenav-wash px-2.5">
            <MiniRing m={row.m} />
            <span className="min-w-0 flex-1 truncate text-md font-semibold" title={row.name}>{row.name}</span>
            <span className="shrink-0 text-sm">{row.note}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <p data-testid="flashcards-due-rest" className="m-0 text-sm">and {plural(more, "more concept")}</p>}
    </>
  );
}

export function FlashcardsNext({ model, concepts, today, from, busy, onReview, onPractice, onNew }: {
  model: HomeModel;
  concepts: Concept[];
  today: Date;
  /** What the due cards are part of ("All of CS 111"). */
  from: string;
  busy: boolean;
  onReview: () => void;
  /** Plays the course's whole deck; null when there is none. */
  onPractice: (() => void) | null;
  /** Opens the New flashcard set dialog; null when there is nothing to make one of. */
  onNew: (() => void) | null;
}) {
  const due = dueSummary(model);
  const rows = rowsFor(model, concepts, due.concepts);
  const primary = due.count
    ? { label: "Review cards", onClick: onReview, disabled: busy, testId: "flashcards-review-due" }
    : { label: "Practice cards", onClick: onPractice ?? undefined, disabled: busy || !onPractice, testId: "flashcards-practice-all" };
  return (
    <NextAction
      tool="cards"
      label="Cards due"
      testId="flashcards-due"
      kicker="Due now · reschedules cards, does not move mastery"
      title={dueTitle(due)}
      body={dueSentence({ due, showDue: model.index.showDue, cards: model.courseCards.length, from })}
      chips={<p className="m-0 text-sm" data-testid="flashcards-reviewed">{reviewedFootnote(reviewedWeek(model.courseCards, today))}</p>}
      primary={primary}
      secondary={{ label: "New flashcard set", onClick: onNew ?? undefined, disabled: !onNew, testId: "flashcards-make-cards" }}
      aside={rows.length ? <StartsWith label={due.count ? "Concepts with cards due" : "Your least ready concepts"} rows={rows} /> : undefined}
    />
  );
}
