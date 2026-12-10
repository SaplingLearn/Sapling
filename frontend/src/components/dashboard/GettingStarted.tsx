"use client";

/**
 * The dashboard's "Getting started" card (flag `guided_onboarding`), shown in
 * place of today's plan while a new student finds their way around: the
 * steps in gettingStartedSteps.ts, each ticked from their own data (the
 * Calendar's, from having opened it here), the next one open with a "Start
 * here" mark and its one button, and a step celebrated the first time it is
 * seen done. Closed, or with every step done and closed, it gives the place
 * back to today's plan; Settings can bring it back (showGettingStartedAgain).
 *
 * The reads it adds (documents, quiz attempts in both quizzes) run only
 * while the card can show, and share the read cache with the pages that own them.
 */
import React, { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui";
import { Icon } from "../Icon";
import { cn } from "@/lib/cn";
import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { useIsNavHidden } from "@/lib/useNavHidden";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { forgetTours, queueTour, queueWelcome, type TourId } from "../tour/tourStore";
import {
  EMPTY_MEMORY, cardShows, gettingStartedSteps, isNewStudent, memoryKey, nextStep, parseMemory,
  type CardMemory, type Step, type StepFacts, type StepId,
} from "./gettingStartedSteps";

/** The tour each page-opening step starts on its page (components/tour/tours.ts). */
const PAGE_TOURS: Partial<Record<StepId, TourId>> = {
  file: "file",
  tutor: "tutor",
  study: "study",
  deadlines: "deadlines",
};

/** Enough attempts to know whether one was completed. */
const QUIZ_PAGE = 20;

/*
 * The card's memory lives in localStorage (per student, cleared with the
 * rest of their keys at sign-out: lib/userScopedStorage.ts), read through
 * useSyncExternalStore so a write here, or in another tab, re-renders it.
 */
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readRaw(userId: string): string | null {
  try {
    return window.localStorage.getItem(memoryKey(userId));
  } catch {
    return null;
  }
}

function saveMemory(userId: string, memory: CardMemory) {
  try {
    window.localStorage.setItem(memoryKey(userId), JSON.stringify(memory));
  } catch {
    // Storage full or blocked: nothing is remembered, and the card doesn't start.
  }
  for (const listener of listeners) listener();
}

/**
 * Settings' "Show again": the card back as it first showed (open, nothing
 * celebrated, the Calendar not yet seen) and the tours' memory with it, so
 * the dashboard points at the next step again. Started, so it also comes
 * back for a student who is no longer new. This student, this device.
 */
export function showGettingStartedAgain(userId: string) {
  saveMemory(userId, { ...EMPTY_MEMORY, started: true });
  forgetTours(userId);
}

/**
 * Finished quizzes, old and v2 (null until known). The v2 list holds only
 * finished sessions. A failed v2 read counts as none, so it never holds the
 * card back on its own.
 */
function finishedQuizzes(
  attempts: { attempts: { status: string }[] } | undefined,
  v2: { sessions: unknown[] } | undefined,
  v2Error: unknown,
): number | null {
  if (!attempts || (!v2 && !v2Error)) return null;
  return attempts.attempts.filter(a => a.status === "completed").length + (v2 ? v2.sessions.length : 0);
}

function useCardMemory(userId: string | null | undefined): CardMemory | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => (userId ? readRaw(userId) : null),
    () => null,
  );
  return useMemo(() => (userId ? parseMemory(raw) : null), [userId, raw]);
}

export interface GettingStartedState {
  steps: Step[];
  /** Done steps seen done for the first time on this visit. */
  fresh: readonly StepId[];
  close: () => void;
  /** The Calendar is being opened from its step: remembered as that step done. */
  seeCalendar: () => void;
}

/**
 * The card's state, or null when it doesn't show: flag off, closed, not a
 * new student, or not known yet. `courses` and `sessions` are the dashboard's
 * own reads, already loaded when the column renders.
 */
export function useGettingStarted({ courses, sessions }: {
  courses: number;
  sessions: number;
}): GettingStartedState | null {
  const { userId } = useUser();
  const guided = useFlag("guided_onboarding") === "on";
  const isHidden = useIsNavHidden();
  const memory = useCardMemory(userId);

  const u = guided && userId && memory && !memory.closed ? userId : null;
  const libraryHidden = isHidden("/library");
  const quizHidden = isHidden("/quiz");
  const docs = useRead(u && !libraryHidden ? reads.documents(u) : null);
  const attempts = useRead(u && !quizHidden ? reads.quizAttempts(u, QUIZ_PAGE) : null);
  // The quiz at /quiz is quiz v2, which keeps its own finished sessions: a
  // student who has only taken it has no attempt in the old quiz's list.
  const v2 = useRead(u && !quizHidden ? reads.quizV2History(u) : null);
  const calendarSeen = memory?.calendarSeen ?? false;

  const facts = useMemo<StepFacts>(() => ({
    courses,
    documents: docs.data ? docs.data.documents.length : null,
    sessions,
    // With Quiz hidden there is no quiz to have taken: it doesn't hold the card back.
    quizzes: quizHidden ? 0 : finishedQuizzes(attempts.data, v2.data, v2.error),
    calendarSeen,
  }), [courses, docs.data, sessions, quizHidden, attempts.data, v2.data, v2.error, calendarSeen]);
  const steps = useMemo(() => gettingStartedSteps(facts, isHidden), [facts, isHidden]);

  // Starts once for a new student, then stays until it is closed.
  const newStudent = isNewStudent(facts);
  useEffect(() => {
    if (u && memory && !memory.started && newStudent === true) saveMemory(u, { ...memory, started: true });
  }, [u, memory, newStudent]);

  const shows = !!u && !!memory && cardShows(memory, steps);

  // Each step is celebrated the first time the card shows it done: against
  // what had been celebrated when the card first showed on this visit, so the
  // line stays up for the visit after it is remembered.
  const [celebratedBefore, setCelebratedBefore] = useState<readonly StepId[] | null>(null);
  if (shows && memory && celebratedBefore === null) setCelebratedBefore(memory.celebrated);
  // The Calendar's step is ticked by leaving for the Calendar: celebrated when
  // the student is back, not on the page being left (it would be remembered
  // as said there, unseen).
  const [leftForCalendar, setLeftForCalendar] = useState(false);
  const fresh = useMemo(
    () => (celebratedBefore
      ? steps
        .filter(s => s.done && !celebratedBefore.includes(s.id) && !(leftForCalendar && s.id === "deadlines"))
        .map(s => s.id)
      : []),
    [steps, celebratedBefore, leftForCalendar],
  );
  useEffect(() => {
    if (!shows || !u || !memory) return;
    const newly = fresh.filter(id => !memory.celebrated.includes(id));
    if (newly.length > 0) saveMemory(u, { ...memory, celebrated: [...memory.celebrated, ...newly] });
  }, [shows, u, memory, fresh]);

  const close = useCallback(() => {
    if (userId && memory) saveMemory(userId, { ...memory, closed: true });
  }, [userId, memory]);
  const seeCalendar = useCallback(() => {
    if (!userId || !memory) return;
    setLeftForCalendar(true);
    saveMemory(userId, { ...memory, calendarSeen: true });
  }, [userId, memory]);

  return shows ? { steps, fresh, close, seeCalendar } : null;
}

function StepMark({ step, next, fresh }: { step: Step; next: boolean; fresh: boolean }) {
  if (step.done) {
    return (
      <span
        aria-hidden
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full bg-state-mastery text-accent-fg",
          fresh && "motion-safe:[animation:popover-in_var(--dur-slow)_var(--ease-out)_both]",
        )}
      >
        <Icon name="check" size={12} />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full border border-solid",
        next ? "border-accent-border bg-accent-soft text-accent" : "border-border-strong text-text-muted",
      )}
    >
      <Icon name={step.icon} size={12} />
    </span>
  );
}

function StepRow({ step, next, fresh, onAct }: {
  step: Step;
  next: boolean;
  fresh: boolean;
  onAct: (step: Step) => void;
}) {
  const testId = `dashboard-getting-started-step-${step.id}`;
  if (next) {
    return (
      <li
        className="flex gap-3 rounded-md border border-solid border-accent-border bg-accent-soft p-3"
        data-testid={testId}
        data-state="next"
      >
        <StepMark step={step} next fresh={false} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-md font-semibold text-text">{step.title}</span>
            <span
              className="rounded-full bg-brand-forest px-2 py-0.5 text-xs font-semibold text-accent-fg"
              data-testid="dashboard-getting-started-start-here"
            >
              Start here
            </span>
          </div>
          <p className="m-0 text-sm leading-normal text-text-dim">{step.body}</p>
          <div>
            <Button
              variant="primary"
              size="sm"
              onClick={() => onAct(step)}
              data-testid="dashboard-getting-started-go"
            >
              {step.cta}
            </Button>
          </div>
        </div>
      </li>
    );
  }
  if (step.done) {
    return (
      <li className="flex items-start gap-3 px-1 py-1.5" data-testid={testId} data-state="done">
        <StepMark step={step} next={false} fresh={fresh} />
        <div className="min-w-0 flex-1">
          <span className="block text-md text-text-muted">
            <span className="sr-only">Done: </span>
            {step.title}
          </span>
          {fresh && <span className="fade-in block text-xs leading-normal text-accent">{step.doneLine}</span>}
        </div>
      </li>
    );
  }
  return (
    <li data-testid={testId} data-state="todo">
      <button
        type="button"
        onClick={() => onAct(step)}
        className="flex w-full items-center gap-3 rounded-md px-1 py-1.5 text-left text-md text-text hover:bg-bg-subtle"
      >
        <StepMark step={step} next={false} fresh={false} />
        <span className="min-w-0 flex-1">{step.title}</span>
        <Icon name="chev" size={12} />
      </button>
    </li>
  );
}

export function GettingStartedCard({ state, stage, navigate, openCourses }: {
  state: GettingStartedState;
  /** On the graph stage: the floating card's shadow. */
  stage: boolean;
  navigate: (href: string) => void;
  openCourses: () => void;
}) {
  const { steps, fresh, close, seeCalendar } = state;
  const { userId } = useUser();
  const headingId = useId();
  const next = nextStep(steps);
  const doneCount = steps.filter(s => s.done).length;
  // The first time the card shows with a step to take, one pointer rings
  // that step's button (components/tour: the `start` tour).
  const hasNext = !!next;
  useEffect(() => {
    if (userId && hasNext) queueWelcome(userId);
  }, [userId, hasNext]);
  // A step that opens a page queues that page's tour, so the student is
  // shown where to start the moment it opens.
  const coursesDone = steps.find(s => s.id === "courses")?.done ?? true;
  const act = (step: Step) => {
    // A file needs a course to go in (the Library's Upload waits for one):
    // with none yet, adding courses comes first.
    if (!step.href || (step.id === "file" && !coursesDone)) {
      openCourses();
      return;
    }
    const tour = PAGE_TOURS[step.id];
    if (userId && tour) queueTour(userId, tour);
    // The Calendar's step is a look: opening it from here is the step done.
    if (step.id === "deadlines") seeCalendar();
    navigate(step.href);
  };
  // A step just done is said once, for a screen reader too.
  const said = steps.find(s => s.done && fresh.includes(s.id))?.doneLine ?? "";

  return (
    <section
      className={cn("card px-4.5 pt-4 pb-4", stage && "shadow-md")}
      aria-labelledby={headingId}
      data-testid="dashboard-getting-started"
      data-complete={next ? undefined : "true"}
    >
      <div className="flex items-center gap-2">
        <h2 id={headingId} className="m-0 text-md font-semibold text-text">
          {next ? "Getting started" : "You're all set"}
        </h2>
        <span className="ml-auto text-sm text-text-muted" data-testid="dashboard-getting-started-progress">
          {doneCount} of {steps.length} done
        </span>
        <button
          type="button"
          onClick={close}
          aria-label="Close getting started"
          className="grid size-7 place-items-center rounded-full text-text-muted hover:bg-bg-subtle hover:text-text"
          data-testid="dashboard-getting-started-close"
        >
          <Icon name="x" size={12} />
        </button>
      </div>
      <div
        role="progressbar"
        aria-label="Getting started"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
        className="mt-2 mb-3 h-1 overflow-hidden rounded-full bg-bg-soft"
      >
        <div
          className="h-full rounded-full bg-state-mastery [transition:width_var(--dur-slow)_var(--ease-out)]"
          style={{ width: `${(doneCount / steps.length) * 100}%` }}
        />
      </div>
      {next ? (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {steps.map(step => (
            <StepRow
              key={step.id}
              step={step}
              next={step.id === next.id}
              fresh={fresh.includes(step.id)}
              onAct={act}
            />
          ))}
        </ol>
      ) : null}
      {next && userId && (
        // The whole welcome, for a student who wants the walk-through: it runs at once, here.
        <button
          type="button"
          onClick={() => queueTour(userId, "welcome")}
          className="mt-2 px-1 text-sm text-text-muted underline-offset-2 hover:text-text hover:underline"
          data-testid="dashboard-getting-started-tour"
        >
          Show me around
        </button>
      )}
      {next ? null : (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-sm leading-normal text-text-dim">
            You&apos;ve tried every part of Sapling. Today&apos;s plan takes it from here.
          </p>
          <Button size="sm" onClick={close} data-testid="dashboard-getting-started-finish">
            Show today&apos;s plan
          </Button>
        </div>
      )}
      <p className="sr-only" role="status" aria-atomic="true">{said}</p>
    </section>
  );
}
