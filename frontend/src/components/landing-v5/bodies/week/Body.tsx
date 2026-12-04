'use client';

/**
 * The 'week' body below the hero (bodies/registry.ts: Week). Sequence by
 * time: after the act, one student's week in MA 242 with Sapling, a day per
 * row, each day one real app component on the sample semester.
 *
 * DESIGN PLAN
 *
 * Concept: a planner, not a feature list. Granola's before/during/after and
 * Claude's working day, told as five days of the week before an exam. The
 * week runs under a sticky ruler whose one mark follows the day in view; it
 * opens on the stake (Monday's calendar, with Exam 2 next Tuesday on it) and
 * ends on the result: the graph, where the week left the student. The day
 * names are the wayfinding. No cards, no tiles: the frames are the app's own
 * surfaces, cropped at their own density.
 *
 *   [Constellation, the kit's pinned act]  "See what you know."
 *   Mon    '    Wed    Thu    '    Sat    Sun     sticky ruler, one mark;
 *   ▀▀▀▀▀▀────────────────────────────────────    a tick for an untold day
 *   Monday            ┌───────────────────────────┐
 *   Exam 2 is next    │ calendar Agenda: Exam 2   │  the stake, on the
 *   Tuesday.          │ in 8 days, soonest first  │  calendar that marks it
 *                     └───────────────────────────┘
 *   ┌───────────────────────────┐  Wednesday
 *   │ ChatPanel, a recorded     │  It asks before it tells.
 *   │ session, replayed         │
 *   └───────────────────────────┘
 *   Thursday          ┌───────────────────────────┐
 *   Answer, and the   │ quiz: an answer moves     │
 *   map moves.        │ Eigenvalues' mastery      │
 *                     └───────────────────────────┘
 *   ┌───────────────────────────┐  Saturday
 *   │ study guide, opened at    │  Three days out, a study
 *   │ "Exam 2 in 3 days"        │  guide.
 *   └───────────────────────────┘
 *   Sunday
 *   Where the week left you.
 *   (o) Eigenvalues: struggling to learning, 31% to 56%, …
 *   ┌─────────────────────────────────────────────┐
 *   │ KnowledgeGraph, eases into MA 242, with the  │  the full measure,
 *   │ week on Eigenvalues (the thread store)       │  the zigzag's one break
 *   └─────────────────────────────────────────────┘
 *   [Answers]  [Ending]
 *
 * Grid: the ruler's seven columns carry every day (./Day): copy three, frame
 * four, mirrored on alternate days, so every edge in the week sits on a
 * ruler line; beside a frame the copy sticks under the ruler. Type: the
 * kit's steps only. D3 for every day's statement, the label style for the
 * day names; D1 is left to the act's title card and the ending.
 *
 * Motion: the days have no copy entrance: the ruler's mark sliding to the
 * day in view is the time axis's one motion signature. Then one explanatory
 * motion, only where the product has one: Wednesday's replay, Thursday's
 * mastery change, Sunday's zoom into MA 242 and its growth mark. Monday and
 * Saturday hold still: the content is the richness. Reduced motion: the mark
 * jumps, the frames render their end states, and the act is one screen.
 *
 * Sunday pays off for every visitor: their own quiz answers, or, if they
 * gave none, a recorded week, labelled as one (lib/landing/bodies/week/
 * outcome, ./Sunday). Saturday's guide is written from Thursday's result.
 *
 * Mobile: the ruler keeps its seven columns and sticks; every day stacks
 * name, statement, sentence, then the frame at full width.
 */
import type { CSSProperties } from 'react';
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { thursdayMastery } from '@/lib/landing/bodies/week/outcome';
import { useThreadMastery } from '@/lib/landing/thread';
import { Answers, Constellation, Ending, QuizFrame, TutorFrame, type BodyProps } from '../../kit';
import { CalendarFrame } from './CalendarFrame';
import { Day } from './Day';
import { GuideFrame } from './GuideFrame';
import { SundayGraph, WeekOutcome } from './Sunday';
import { Week } from './WeekRule';

/** Reserves at each frame's finished height (measured on the dev server at
 *  320 to 1920 px), so a frame that mounts near a ruler jump's landing never
 *  moves the page (Safari has no scroll anchoring). The tutor's grows as its
 *  column narrows from 1180 px to 1024 px, where its bubbles rewrap. */
const TUTOR_RESERVE =
  'min-h-[604px] max-sm:min-h-[810px] lg:min-h-[clamp(625px,_calc(1117px_-_41.67vw),_690px)]';
const QUIZ_RESERVE = 'min-h-[676px] max-sm:min-h-[786px] lg:min-h-[719px]';

/** The quiz draws Eigenvalues' mark in its course's colour; the graph and
 *  the guide draw it in the mastery palette. Until the kit's quiz does too,
 *  its marks (ConceptNode: the body, the path with its centre, and the
 *  growth mark's dashed ring) take the palette's colour for the tier
 *  Thursday stands at, solid, as the graph draws it. */
const QUIZ_IN_PALETTE =
  '[&_path[data-cx]]:[fill:var(--week-quiz-tier)] [&_path[data-cx]]:opacity-100 [&_path[stroke-dasharray]]:[stroke:var(--week-quiz-tier)]';

function Thursday() {
  const tier = tierFor(thursdayMastery(useThreadMastery()));
  return (
    <div style={{ '--week-quiz-tier': MASTERY_PALETTE[tier] } as CSSProperties} className={QUIZ_IN_PALETTE}>
      <QuizFrame reserve={QUIZ_RESERVE} />
    </div>
  );
}

export function Body({ onBeta, ctaLabel }: BodyProps) {
  return (
    <>
      {/* Under reduced motion the act is one screen, but the kit's md:h-[270vh]
          outranks its own motion-reduce:h-auto; a child selector restores it. */}
      <div className="motion-reduce:[&>section]:h-auto">
        <Constellation skipTo="week-monday" />
      </div>
      <Week>
        <Day
          id="week-monday"
          day="Monday"
          statement="Exam 2 is next Tuesday."
          sentence="Upload your syllabus, and every date in it lands on one calendar, soonest first, with the exams marked."
          side="right"
        >
          <CalendarFrame />
        </Day>
        <Day
          id="week-wednesday"
          day="Wednesday"
          statement="It asks before it tells."
          sentence="A recorded session: stuck after the lecture, you work it through with a tutor that reads your own materials."
          side="left"
        >
          <TutorFrame reserve={TUTOR_RESERVE} />
        </Day>
        <Day
          id="week-thursday"
          day="Thursday"
          statement="Answer, and the map moves."
          sentence="Get it right and Eigenvalues climbs; miss it and the next question meets you where you are."
          side="right"
        >
          <Thursday />
        </Day>
        <Day
          id="week-saturday"
          day="Saturday"
          statement="Three days out, a study guide."
          sentence="Written from your lectures and your quiz history, with the most room where you are weakest."
          side="left"
        >
          <GuideFrame />
        </Day>
        <Day id="week-sunday" day="Sunday" statement="Where the week left you." sentence={<WeekOutcome />} side="below">
          <SundayGraph />
        </Day>
      </Week>
      <Answers />
      <Ending onBeta={onBeta} ctaLabel={ctaLabel} />
    </>
  );
}
