"use client";
/**
 * The Study hub's green hero (design "Direction A"), split in two.
 *
 * Left, readiness for what the page is scoped to: the exam's name and date
 * (or the course's), "3 of 7 concepts ready", a segment per concept and the
 * legend that filters the concept list by state, then the pace that gets the
 * rest ready by the exam and what the exam-day forecast says would fade
 * (./heroModel.ts). With nothing linked to the exam the figure is the whole
 * course's and a note says so.
 *
 * Right, "Do this next": the clicked concept, else the head of the selected
 * exam's study queue, with ONE Start (a quiz on it; owner, 2026-12-11) and
 * text links to learn it with Clov (the Tutor's New plan on it) and to its
 * flashcards. With nothing to work on it says why instead.
 *
 * A change of exam does not replace the hero: the `data-flip` parts are
 * crossfaded in place by the hub's useFlip (a key carrying the text means
 * "crossfade when the text changes"). Every word on it is --sidenav-fg on the
 * olive (spec §13 A135): hierarchy is size and weight, never a paler tint.
 */
import React from "react";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { cn } from "@/lib/cn";
import type { PlannedConcept } from "@/lib/quiz/types";
import { focusHeading, focusReason, readyTitle, type ReadyCount } from "./heroModel";
import { HeroLegend, SegmentBar } from "./HeroKey";
import { PlayGlyph } from "./HubIcons";
import type { Concept, Status } from "./studyModel";
import { useFlip } from "./useFlip";
import type { ToolNav } from "./useToolNav";

const FADE = { "data-flip-how": "fade" } as const;
/** The white button on the olive (the design's `.btn-w`). */
const START = "inline-flex h-10 items-center gap-2 rounded-sm bg-white px-4 text-base font-semibold text-sap-700 no-underline hover:bg-sap-50 hover:text-sap-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidenav-fg";
/** A text link on the olive. */
const ON_GREEN_LINK = "text-sidenav-fg underline underline-offset-3 hover:text-sidenav-fg focus-visible:outline-2 focus-visible:outline-sidenav-fg";
const KICKER = "m-0 text-md font-semibold";
const TITLE = "m-0 font-serif text-2xl leading-tight font-medium text-sidenav-fg";

export interface StudyHeroProps {
  /** Changes with the selected exam: what the hero's parts are tweened on. */
  scopeKey: string;
  /** "Ready for <exam>" ("<exam> coverage" once it is past), or "<course> Mastery". */
  label: string;
  /** The exam's date; null for the whole course. */
  meta: string | null;
  /** Says the selected exam has nothing linked, when the figure is the course's for that reason. */
  note: string | null;
  /** The concepts the figure is over. */
  concepts: Concept[];
  /** What the selected exam covers is still being read: no figure yet, and no claim. */
  pending?: boolean;
  count: ReadyCount;
  /** The pace and forecast sentences, each null when there is nothing to say. */
  lines: string[];
  level: Status | null;
  onLevel: (level: Status | null) => void;
  /** The "Do this next" half. */
  children: React.ReactNode;
}

function Readiness({ label, meta, note, concepts, pending = false, count, lines, level, onLevel }: Omit<StudyHeroProps, "scopeKey" | "children">) {
  const title = readyTitle(count);
  const text = lines.join(" ");
  return (
    <div data-flip="band" className="relative flex min-w-0 flex-col gap-1.5 px-6 py-5">
      <p className={KICKER}>
        <span key={label} data-flip={`label:${label}`} {...FADE}>{label}</span>
        {meta && <> · <span key={meta} data-testid="readiness-meta" data-flip={`meta:${meta}`} {...FADE}>{meta}</span></>}
      </p>
      <h2 data-testid="readiness-pct" aria-busy={pending || undefined} className={TITLE}>
        {pending ? "–" : title ?? "No concepts yet"}
      </h2>
      {title && note && <p key={note} data-testid="readiness-unlinked-note" data-flip={`note:${note}`} {...FADE} className="m-0 text-sm">{note}</p>}
      {title && <SegmentBar concepts={concepts} />}
      {title && <HeroLegend concepts={concepts} level={level} onLevel={onLevel} />}
      {text && <p key={text} data-testid="readiness-pace" data-flip={`pace:${text}`} {...FADE} className="m-0 text-md leading-normal">{text}</p>}
    </div>
  );
}

export function StudyHero({ scopeKey, children, ...readiness }: StudyHeroProps) {
  const root = React.useRef<HTMLElement | null>(null);
  useFlip(root, scopeKey);
  return (
    <section ref={root} aria-label="Readiness and what is next"
      className="relative grid content-start rounded-lg bg-sidenav-bg text-sidenav-fg @3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <Readiness {...readiness} />
      {/* Not positioned: the block inside is placed against the section (useFlip). */}
      <div className="flex min-w-0 flex-col border-t border-sidenav-fg/30 @3xl/main:border-t-0 @3xl/main:border-l">
        {children}
      </div>
    </section>
  );
}

/** One link out of "Do this next", through the hub's fade. */
interface FocusLink {
  key: "quiz" | "cards" | "learn";
  label: string;
  href: string;
  testId: string;
}

/** Start first (a quiz, else flashcards), then the rest as text links. */
function focusLinks(concept: Concept, cardCount: number, quizShown: boolean, tutorShown: boolean, nav: ToolNav): { start: FocusLink; rest: FocusLink[] } {
  const quiz: FocusLink = { key: "quiz", label: "Start", href: nav.quizHref(concept.id), testId: "focus-quiz" };
  const learn: FocusLink = { key: "learn", label: "learn it with Clov", href: nav.learnHref(concept.id, concept.name), testId: "focus-learn" };
  const cards: FocusLink = { key: "cards", label: cardCount ? "flashcards" : "make flashcards", href: nav.cardsHref([concept.name]), testId: "focus-cards" };
  const rest = [...(tutorShown ? [learn] : [])];
  if (quizShown) return { start: quiz, rest: [...rest, cards] };
  return { start: { ...cards, label: "Start" }, rest };
}

export function DoThisNext({ concept, upNext, masteredExam, planned, cardCount, quizShown, tutorShown, nav }: {
  concept: Concept;
  /** It is the head of the study queue (rather than a concept the student clicked). */
  upNext: boolean;
  /** The selected exam, once all it covers is proficient: the queue is then the rest of the course's. */
  masteredExam: string | null;
  /** Learner-next's entry for it, when it has one (its reason). */
  planned: PlannedConcept | null;
  /** Flashcards the student already has on it. */
  cardCount: number;
  quizShown: boolean;
  tutorShown: boolean;
  nav: ToolNav;
}) {
  const { start, rest } = focusLinks(concept, cardCount, quizShown, tutorShown, nav);
  const what = start.key === "quiz" ? `a quiz on ${concept.name}` : `flashcards on ${concept.name}`;
  return (
    <div data-testid="focus-card" data-flip="focus" data-flip-how="fade" className="flex min-w-0 flex-col gap-1.5 px-6 py-5">
      {/* The line stays while a clicked concept is shown (only its second half
          is about the queue), so picking one does not change the block's height. */}
      {masteredExam && (
        <p key={`${masteredExam}:${upNext}`} data-testid="focus-fallback-note" data-flip={`focus-note:${masteredExam}:${upNext}`} {...FADE} className="m-0 text-sm">
          Everything on {masteredExam} is proficient.{upNext && " From the rest of the course:"}
        </p>
      )}
      <div key={`${concept.id}:${upNext}`} data-flip={`focus-body:${concept.id}:${upNext}`} {...FADE} className="flex min-w-0 flex-col gap-1.5">
        <span className={KICKER}>Do this next</span>
        <h2 className={cn(TITLE, "truncate")} title={concept.name}>{focusHeading(concept)}</h2>
        <p className="m-0 text-md leading-normal">{focusReason(concept, planned)}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-4">
          <HandoffLink variant="plain" href={start.href} testId={start.testId} aria-label={`Start ${what}`} className={START} onNavigate={nav.leaveTo}>
            <PlayGlyph size={16} />Start
          </HandoffLink>
          {rest.length > 0 && (
            <span className="text-md">
              Or{" "}
              {rest.map((link, i) => (
                <React.Fragment key={link.key}>
                  {i > 0 && " · "}
                  <HandoffLink variant="plain" href={link.href} testId={link.testId} className={ON_GREEN_LINK} onNavigate={nav.leaveTo}>{link.label}</HandoffLink>
                </React.Fragment>
              ))}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * "Do this next" with nothing to work on: every concept proficient (Start =
 * a mixed quiz on the scope), none yet (to the Library), or `pending` while
 * what the selected exam covers is still being read (blank, keeping its place).
 */
export function DoThisNextEmpty({ hasConcepts, pending = false, mixedQuizHref, libraryHref, nav }: {
  hasConcepts: boolean;
  pending?: boolean;
  /** A quiz over the scope; null while hide_quiz hides Quiz. */
  mixedQuizHref: string | null;
  /** The Library; null while hide_library hides it. */
  libraryHref: string | null;
  nav: Pick<ToolNav, "leaveTo">;
}) {
  if (pending) {
    return <div key="pending" data-testid="focus-pending" aria-busy="true" data-flip="focus-empty:pending" {...FADE} className="min-h-32 px-6 py-5" />;
  }
  const [title, body] = hasConcepts
    ? ["Every concept is proficient", "Keep them fresh with a mixed quiz before the exam."]
    : ["No concepts yet", "Upload course material in the Library to build this course's roadmap."];
  const href = hasConcepts ? mixedQuizHref : libraryHref;
  return (
    <div key={String(hasConcepts)} data-testid="focus-empty" data-flip={`focus-empty:${hasConcepts}`} {...FADE} className="flex min-w-0 flex-col gap-1.5 px-6 py-5">
      <span className={KICKER}>Do this next</span>
      <h2 className={TITLE}>{title}</h2>
      <p className="m-0 text-md leading-normal">{body}</p>
      {href && (
        <div className="mt-1.5">
          <HandoffLink variant="plain" href={href} testId={hasConcepts ? "focus-mixed-quiz" : "focus-library"} className={START} onNavigate={nav.leaveTo}>
            {hasConcepts ? <><PlayGlyph size={16} />Start a mixed quiz</> : "Open the Library"}
          </HandoffLink>
        </div>
      )}
    </div>
  );
}
