"use client";

/**
 * The end of a quiz (Phase 3 step 14; spec §9.5).
 *
 * A plain stack, laid out like the Flashcards "Deck complete" screen: the
 * result, the two counts the result does not carry, the mastery rows, the
 * next step the server suggests, and the two actions. It brings no page
 * padding, width or title of its own: the session frame supplies the
 * column and the TopBar names the quiz.
 *
 * **Each fact is said once.** The result is one sentence over the squares
 * ("9 correct · 1 partly · 2 missed"), counted from the same main-round
 * answers the squares draw. There is no second score beside it.
 *
 * **It reports, it does not congratulate.** A summary that says "Great
 * job!" after 34 of 50 is talking past the student. The numbers are the
 * praise when they are good, and when they are not, the next step is more
 * use than a compliment.
 *
 * **Every number is the main round's** (`summary.ts`). Counting the retry
 * would have the quiz mark its own homework; the retries get their own
 * amber squares and a clause in the sentence instead, because "2 missed, 2
 * fixed on retry" is worth saying and is not the same claim as getting them
 * right first time.
 */

import { motion } from "framer-motion";
import React from "react";

import { MiniStat } from "@/components/MiniStat";
import { CtaLink } from "@/components/ui/HandoffLink";
import type { HandoffCta } from "@/lib/learningHandoffs";
import { useMotionPresets } from "@/lib/motion";
import type { QuizV2Item, QuizV2MasteryChange } from "@/lib/quizV2/types";

import { Raised } from "./kit";
import { AnswerSquares, MasteryRow, useSettled } from "./summaryParts";
import { answersLine, leveledUp, markOf, retryMarksOf, tally } from "./summary";

export interface QuizV2SummaryProps {
  /** The finished quiz's questions, each with its answers from both rounds. */
  items: QuizV2Item[];
  /** §9.5's meters. Supplied by the caller: they are the learner model's,
   *  not something a client may compute. */
  mastery?: QuizV2MasteryChange[];
  /** §19.3.6: the next steps the BACKEND decided this result earns, built
   *  into labels by `learningHandoffs.quizSummaryCtas`. An empty list is a
   *  real answer: when nothing became evidence there is none to offer. */
  handoffs?: HandoffCta[];
  /** "Run it again": a new quiz built the same way. */
  onRunAgain?: () => void;
}

/** A section of the stack: a hairline, its name, then its content. */
const SECTION = "flex flex-col gap-2 border-t border-t-border pt-4";

export function QuizV2Summary({
  items,
  mastery = [],
  handoffs = [],
  onRunAgain,
}: QuizV2SummaryProps) {
  const m = useMotionPresets();
  const t = tally(items);
  const settled = useSettled();
  const titleId = React.useId();

  return (
    <motion.div
      className="flex flex-col gap-6"
      data-testid="quiz-v2-summary"
      initial={m.fadeUp.initial}
      animate={m.fadeUp.animate}
      transition={m.fadeUp.transition}
    >
      <section
        aria-labelledby={titleId}
        className="flex flex-col gap-3"
        data-testid="quiz-v2-summary-score"
      >
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="h-serif m-0 text-2xl text-text">
            Quiz complete
          </h2>
          <p className="m-0 text-md text-text-dim" data-testid="quiz-v2-squares-caption">
            {answersLine(t)}
          </p>
        </div>
        <AnswerSquares marks={items.map(markOf)} retryMarks={retryMarksOf(items)} />
      </section>

      <div className="card grid grid-cols-2">
        <div className="contents" data-testid="quiz-v2-summary-hints">
          <MiniStat label="Hints used" value={t.hintsUsed} />
        </div>
        {/* The last tile in the card: the card's own edge closes it. */}
        <div className="contents [&>div]:border-r-0" data-testid="quiz-v2-summary-skipped">
          <MiniStat label="Skipped and returned" value={t.returned} />
        </div>
      </div>

      {mastery.length > 0 && (
        <section aria-label="Mastery" className={SECTION}>
          <h3 className="label-micro m-0">Mastery</h3>
          <div className="flex flex-col" data-testid="quiz-v2-summary-mastery">
            {mastery.map((change) => (
              <MasteryRow
                key={change.concept_id}
                name={change.name}
                before={change.before}
                after={change.after}
                leveled={leveledUp(change.before, change.after)}
                conceptId={change.concept_id}
                settled={settled}
                testid={`quiz-v2-summary-mastery-${change.concept_id}`}
              />
            ))}
          </div>
        </section>
      )}

      {handoffs.length > 0 && (
        <section aria-label="What next" className={SECTION}>
          <h3 className="label-micro m-0">What next</h3>
          <div className="flex flex-wrap gap-2" data-testid="quiz-v2-summary-handoffs">
            {/* The app's one hand-off link (`ui/HandoffLink`): a real link,
                so it opens in a new tab like every other exit to a surface. */}
            {handoffs.map((cta) => (
              <CtaLink key={cta.key} cta={cta} />
            ))}
          </div>
        </section>
      )}

      {/* "Run it again" is the one primary: a student who finished a quiz
          and is still here usually wants another. The way out is the frame's
          exit, in the bar above, so it is not said again here. */}
      {onRunAgain && (
        <div className="flex flex-wrap items-center gap-2">
          <Raised
            tone="accent"
            fill="solid"
            onClick={onRunAgain}
            data-testid="quiz-v2-summary-run-again"
          >
            Run it again
          </Raised>
        </div>
      )}
    </motion.div>
  );
}
