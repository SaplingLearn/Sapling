"use client";
/**
 * The Study hub's Flashcards setup (design board "ModalCards"), opened by the
 * bar's Change: describe a set or tick concepts by unit, pick a saved set,
 * choose how the session runs, and save the pick as a set. "Start flashcards"
 * keeps the settings and leaves for the Flashcards page's starting link
 * (cardsModel.ts `cardsStartFor`); "Save for next time" only keeps them.
 *
 * It is the Flashcards page's builder in the hub's frame and reuses its parts:
 * the draft and its reducer (flashcards/home/flashcardsModel.ts), the reads
 * (useFlashcardsData.ts: the term's cards, the course's roadmap, its exams and
 * saved sets), the set writes (useSetActions.ts: load, save, update, save as
 * new, with their toasts) and the describe request (useDescribeSet.ts, whose
 * crisis card is mounted here). The rules the page keeps hold here too:
 *   - "Only what's due" is offered only when due dates are tracked, and it
 *     never generates;
 *   - nothing is offered over a card list that could not be read (it would
 *     call every concept "no cards yet" and Start would generate over them);
 *   - a set holds at most 100 concepts: a bigger pick starts, but cannot be
 *     saved;
 *   - a course switch starts over (the content is keyed by the course).
 */
import React from "react";
import { Button } from "@/components/ui/Button";
import { Footer } from "./cardsDialogParts";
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
import type { ToolSetupDialogProps } from "./types";

export function CardsSetupDialog({ open, onClose, ctx, settings, onSave }: ToolSetupDialogProps<CardsSettings>) {
  return (
    <StudyModal open={open} onClose={onClose} label="Practice flashcards" width={1040} maxHeight={852} top={24} gap={0}>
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
      <Header courseLabel={ctx.courseLabel} courseName={courseName} onClose={onClose} />
      {ready
        ? <CardsSetupForm ctx={ctx} settings={settings} data={data} onClose={onClose} onSave={onSave} />
        : (
          <>
            <div className="min-h-0 flex-1 overflow-auto px-5.5 py-5">
              {cards.failed ? <LoadFailed onRetry={() => { void cards.reload(); }} /> : <Loading />}
            </div>
            <Footer line={cards.failed ? "Your cards could not be read, so nothing can start yet." : ""} onCancel={onClose} />
          </>
        )}
    </>
  );
}

// ── the frame ────────────────────────────────────────────────────────────────

function Header({ courseLabel, courseName, onClose }: { courseLabel: string; courseName: string | null; onClose: () => void }) {
  const course = [courseLabel, courseName && courseName !== courseLabel ? courseName : null].filter(Boolean).join(" · ");
  return (
    <header className="flex items-center gap-3.5 border-b border-border px-5.5 py-4.5">
      <span className="grid size-11 shrink-0 place-items-center rounded-md bg-info-soft text-c-sky" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="7" width="13" height="13" rx="2" /><path d="M8 4h10a2 2 0 0 1 2 2v10" />
        </svg>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="m-0 font-serif text-2xl leading-tight font-medium">Practice flashcards</h2>
        {course && <span className="truncate text-md text-text-dim">{course}</span>}
      </div>
      <button type="button" aria-label="Close" onClick={onClose}
        className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-muted hover:bg-bg-soft">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </header>
  );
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
