"use client";
/**
 * The Study hub's Flashcard options (design "More options" 4b), opened by the
 * Flashcards bar's More options. The bar sets the everyday settings (the
 * order, the new cards per concept); this dialog sets what the cards cover:
 * describe it and "Sort it" ticks the concepts, or tick them by unit, or load
 * a saved set, and save the pick as a set. "Start flashcards" keeps the pick
 * and leaves for the Flashcards page's starting link (cardsModel.ts
 * `cardsStartFor`); "Save for next time" only keeps it.
 *
 * It reuses the Flashcards page's builder parts: the draft and its reducer
 * (flashcards/home/flashcardsModel.ts), the reads (useFlashcardsData.ts: the
 * term's cards, the course's roadmap, its exams and saved sets), the set
 * writes (useSetActions.ts: load, save, update, save as new, with their
 * toasts) and the describe request (useDescribeSet.ts, whose crisis card is
 * mounted here). The rules the page keeps hold here too:
 *   - nothing is offered over a card list that could not be read (it would
 *     call every concept "no cards yet" and Start would generate over them);
 *   - a set holds at most 100 concepts: a bigger pick starts, but cannot be
 *     saved;
 *   - a course switch starts over (the content is keyed by the course).
 * It has no "only what's due" (owner 2026-12-11): every Start from the hub
 * reviews all the cards of the pick.
 */
import React from "react";

import { Button } from "@/components/ui/Button";
import { Footer } from "./cardsDialogParts";
import { SetupHeader } from "./SetupDialogFrame";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { useActiveSemester } from "@/lib/useActiveSemester";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { StudyModal } from "../StudyModal";
import {
  useCards,
  useCourseConcepts,
  useCourseExams,
  useFlashcardSets,
} from "../../flashcards/home/useFlashcardsData";
import { CardsSetupForm, type CardsReads } from "./CardsSetupForm";
import type { CardsSettings } from "./cardsModel";
import type { ToolContext, ToolSetupDialogProps } from "./types";

export function CardsSetupDialog({ open, onClose, ctx, settings, onSave }: ToolSetupDialogProps<CardsSettings>) {
  return (
    <StudyModal open={open} onClose={onClose} label="Flashcard options" width={600} maxHeight={720} top={48} gap={0}>
      {/* The modal's card pads itself; the board's header, body and footer
          run edge to edge, so this frame takes the padding back. */}
      <div className="-mx-6 -my-5.5 flex min-h-0 flex-1 flex-col" data-testid="study-setup-cards">
        <CardsSetupContent key={`${ctx.userId}|${ctx.courseId}`} ctx={ctx} settings={settings} onClose={onClose} onSave={onSave} />
      </div>
    </StudyModal>
  );
}

function CardsSetupContent({ ctx, settings, onClose, onSave }: Omit<ToolSetupDialogProps<CardsSettings>, "open">) {
  const [semester, , semesterReady] = useActiveSemester();
  const [today] = React.useState(() => new Date());
  const cards = useCards(ctx.userId, semester, semesterReady);
  const map = useCourseConcepts(ctx.userId, ctx.courseId, semester, semesterReady, today);
  const exams = useCourseExams(ctx.userId, ctx.courseId);
  const sets = useFlashcardSets(ctx.userId, ctx.courseId);
  const courses = useRead(ctx.userId ? reads.courses(ctx.userId) : null);
  const courseName = courses.data?.courses?.find(c => c.course_id === ctx.courseId)?.course_name ?? null;
  const ready = cards.loaded && !cards.failed && map.ready && sets.settled;
  const data: CardsReads = { cards, map, exams, sets, courseName, today };

  return (
    <>
      <Header ctx={ctx} onClose={onClose} />
      {ready
        ? <CardsSetupForm ctx={ctx} settings={settings} data={data} onClose={onClose} onSave={onSave} />
        : (
          <>
            <div className="min-h-0 flex-1 overflow-auto px-5.5 py-5">
              {cards.failed ? <LoadFailed onRetry={() => { void cards.reload(); }} /> : <Loading />}
            </div>
            <Footer line={cards.failed ? "Your cards could not be read, so nothing can start yet." : ""} problem={cards.failed} onCancel={onClose} />
          </>
        )}
    </>
  );
}

// ── the frame ────────────────────────────────────────────────────────────────

/** Where the pick starts from: the hub's exam, else the whole course. */
export function startsFrom(ctx: Pick<ToolContext, "exam" | "courseLabel">): string {
  const from = ctx.exam?.title || (ctx.courseLabel ? `all of ${ctx.courseLabel}` : "the whole course");
  return `Starts from ${from}, as picked on the Study page`;
}

function Header({ ctx, onClose }: { ctx: ToolContext; onClose: () => void }) {
  return <SetupHeader title="Flashcard options" from={startsFrom(ctx)} fromTestId="study-setup-cards-from" onClose={onClose} />;
}

function Loading() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading your flashcards" data-testid="study-setup-cards-loading">
      <B className="h-10 w-full rounded-sm" />
      {[0, 1, 2, 3, 4].map(i => <B key={i} className="h-9.5 w-full rounded-md" />)}
    </div>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 py-6">
      <p className="m-0 text-lg font-semibold">Couldn&apos;t load your flashcards</p>
      <p className="m-0 text-md text-text-dim">Check your connection and try again.</p>
      <Button variant="primary" onClick={onRetry}>Try again</Button>
    </div>
  );
}
