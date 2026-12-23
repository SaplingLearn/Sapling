"use client";

/**
 * The results screen (§5 B3).
 *
 * The point of the screen is the first thing on it: the concept's node, grown
 * from the mastery it had to the mastery it has, inside a still fragment of the
 * tree it lives on. Everything below is the receipt — the score, the XP line
 * when we know it, the questions worth another look, and the three ways out.
 *
 * Two things it deliberately does NOT do:
 *   - It never recomputes a tier from a score except for the ONE value that has
 *     no tier on the wire, `mastery_after` (R-12). The "before" tier is the
 *     server's `mastery_tier`, read off the concept.
 *   - It never dispatches `sapling:graph-changed`. That belongs to
 *     `useQuizSession`, which knows a submit actually landed; a component
 *     firing it on render would repeat it on every re-render of one result
 *     (§4 amendment).
 */

import React from "react";
import { Button } from "@/components/ui";
import { ConceptNeighbourhood } from "@/components/graph/ConceptNeighbourhood";
import { tierFor } from "@/lib/graph/nodeStyle";
import type { NeighbourNode } from "@/lib/graph/neighbourhood";
import { useUser } from "@/context/UserContext";
import { queueOf } from "@/lib/quiz/machine";
import type { QuizActions } from "@/lib/quiz/useQuizSession";
import type { MasteryUnmovedReason, QuizSession } from "@/lib/quiz/types";
import { sourceLabel } from "@/lib/quiz/exits";
import { AskPanel } from "../question/AskPanel";
import type { QuizConceptSummary } from "../question/QuizQuestion";
import { LearningBlock, ownChange, skillMove } from "./LearningBlock";
import { MissedList, buildMissedItems, type MissedItem } from "./MissedList";
import "./results.css";

/** The results canvas, §3's third `ConceptNeighbourhood` preset. */
const CANVAS = { width: 640, height: 212, scale: 2.5 } as const;

export interface QuizResultsProps {
  session: QuizSession;
  actions: QuizActions;
  concept: QuizConceptSummary;
  neighbourhood: { siblings: NeighbourNode[] };
  prefersReducedMotion: boolean;
  /**
   * The next concept in the scope queue, named — for the "Next: {concept}"
   * primary exit. `QuizScreen` resolves it from the loaded graph
   * (`proposals.nextConceptInQueue`), which is the only place that has one.
   *
   * `null` means "no name available", which covers a finished queue AND a next
   * id that isn't in the scoped graph. It is a LABEL only: whether that exit
   * renders at all stays `queueOf(session.scope).length > session.queueIndex + 1`.
   */
  nextConcept?: { id: string; name: string } | null;
  /** Inside the Tutor's artifacts pane: there is no source page to go back
   *  to, so Done (back to the run's start) is the one way out; and no "Ask
   *  about this" on a missed item (the tutor's chat is beside it, as on the
   *  question screen). */
  embedded?: boolean;
}

const pct = (value: number) => Math.round(value * 100);

/**
 * What a "practise the ones you missed" attempt actually was (G5).
 *
 * Backend #537 G5 re-serves the missed items verbatim when it can and
 * generates the rest when it can't, and says which in the generate response.
 * Only a quiz made ENTIRELY of the student's own missed items may claim to be
 * those items; a partial or a full fallback keeps the wording R-5 shipped,
 * which is true of both ("focused on" is not "the same questions"). Exported
 * for its own test — the branch is copy, and copy that lies is the bug.
 *
 * `deliveredShort` is the second half of "entirely", and it is not redundant:
 * when the remainder generation fails the server degrades to serving what it
 * recovered, which comes back as `regeneratedCount: 0` on a quiz that is
 * missing some of the very items being claimed. Without this the definite
 * article ("THE ones you missed") would overclaim on exactly that response.
 */
export function missedEyebrow(
  reserved: QuizSession["reserved"],
  deliveredShort: boolean,
): string {
  if (
    reserved
    && reserved.reservedCount > 0
    && reserved.regeneratedCount === 0
    && !deliveredShort
  ) {
    return "The ones you missed, again";
  }
  return "Focused on what you missed";
}

/**
 * The line under the concept's name: the mastery before and after, and the
 * tier move. With the learner model's block on the screen (A147) its skill-meter levels ("still proficient") are the
 * screen's one word for a level, so the tier move — the same belief cut at
 * other points ("learning" up to 95%) — stays off this line (#866 K42).
 */
export function masteryLine(
  before: number,
  after: number,
  tiers: { before: string; after: string },
  learnerBlock: boolean,
): string {
  const numbers = `${pct(before)}% → ${pct(after)}%`;
  return learnerBlock ? numbers : `${numbers} · ${tiers.before} → ${tiers.after}`;
}

/**
 * The line under the concept's name, and whether the concept grew. With the
 * learner model's block (A147) its skill meter is the screen's one measure:
 * the quizzed concept's own move ("Skill rose from 35% to 62% (now
 * developing)"), or no line when it did not move (the block says so);
 * without it, the map's mastery line.
 */
export function headerFor(
  result: NonNullable<QuizSession["result"]>,
  conceptId: string,
  tiers: { before: string; after: string },
): { line: string | null; grew: boolean } {
  if (result.learning) {
    const own = ownChange(result.learning, conceptId);
    return { line: own ? `Skill ${skillMove(own)}` : null, grew: !!own && own.after > (own.before ?? 0) };
  }
  const { mastery_before: before, mastery_after: after } = result;
  return { line: masteryLine(before, after, tiers, false), grew: masteryMove(before, after) === "up" };
}

/** Which way the mastery moved, as the screen shows it (whole percent). */
export type MasteryMove = "up" | "down" | "same";

export function masteryMove(before: number, after: number): MasteryMove {
  const [from, to] = [pct(before), pct(after)];
  return to > from ? "up" : to < from ? "down" : "same";
}

/** The canvas's accessible name: "grew" only for a node that did (#866 K40). */
export function growthLabel(name: string, before: number, after: number): string {
  const move = masteryMove(before, after);
  if (move === "same") return `${name} node stayed at ${pct(before)}% mastery`;
  return `${name} node ${move === "up" ? "grew" : "moved"} from ${pct(before)}% to ${pct(after)}% mastery`;
}

/** Each reason submit can name, as the note's clause (#866 K40). */
const UNMOVED_WHY: Record<Exclude<MasteryUnmovedReason, "write_failed">, string> = {
  already_counted: "a question counts toward it once a day",
  not_verified: "a question that didn't pass its checks doesn't count",
  // Trov #175: written from the student's own notes or work, so practice.
  practice_only: "a question written from your own notes is practice",
  helped: "a right answer you had help with earns no credit",
  exam_twin: "Exam Twin records your score only",
};

/**
 * Why a graded quiz left the mastery where it was (#866 K40), from what submit
 * says it could not write (`mastery_unmoved`), never from the percent: the
 * percent can stand still with evidence written, and then no reason is true.
 * A round made entirely of the last quiz's missed questions (G5) that was all
 * already counted gets its own line: those questions were just answered. Null
 * when submit names no reason, or when the learner model's block, which says
 * the same in its own words, is on the screen.
 */
export function unchangedNote(session: QuizSession, learnerBlock: boolean): string | null {
  const reasons = session.result?.mastery_unmoved ?? [];
  if (learnerBlock || reasons.length === 0) return null;
  if (reasons.includes("write_failed")) return "Your score is saved, but your mastery couldn't be updated this time.";
  if (reasons.length === 1 && reasons[0] === "exam_twin") {
    return "Exam Twin mode records your score only — it doesn't change your mastery.";
  }
  const reserved = session.reserved;
  const repractice = session.scope.kind === "missed" && reserved && reserved.reservedCount > 0 && reserved.regeneratedCount === 0;
  if (repractice && reasons.length === 1 && reasons[0] === "already_counted") {
    return "These questions were in your last quiz, and a question counts toward your mastery once a day, so this round was practice.";
  }
  const why = reasons.flatMap((r) => (r === "write_failed" ? [] : [UNMOVED_WHY[r]]));
  return `Your mastery didn't change this time: ${why.join("; ")}.`;
}

export function QuizResults({
  session,
  actions,
  concept,
  neighbourhood,
  prefersReducedMotion,
  nextConcept,
  embedded = false,
}: QuizResultsProps) {
  // AskPanel needs the viewer's id and the seam (`QuizResultsProps`) is fixed,
  // so it comes off the same context `QuizScreen` reads. The context has a
  // default value, so this is safe outside a provider (an empty id, which the
  // panel treats as "not signed in") rather than a throw.
  const { userId } = useUser();
  const [asking, setAsking] = React.useState<MissedItem | null>(null);
  // The row that opened the panel, so closing it lands back on that button
  // rather than on the document (AskPanel's `returnFocusTo`).
  const askTrigger = React.useRef<HTMLElement | null>(null);

  const result = session.result;
  // `results` is the only phase that renders this screen and the reducer sets
  // `result` on the way in, so this is a guard, not a state.
  if (!result) return null;

  const before = result.mastery_before;
  const after = result.mastery_after;
  const tierBefore = concept.tier;
  const tierAfter = tierFor(after);
  // "grew" is the whole promise of the screen, so it is said only of a node
  // that did; one that went down gets an honest verb, one that did not move
  // says so, and why (#866 K40).
  const { line: headerLine, grew } = headerFor(result, concept.id, { before: tierBefore, after: tierAfter });
  const unchanged = masteryMove(before, after) === "same" ? unchangedNote(session, Boolean(result.learning)) : null;

  const missed = buildMissedItems(session);
  const isPerfect = missed.length === 0;

  const queue = queueOf(session.scope);
  const hasNext = session.queueIndex + 1 < queue.length;

  const xpDelta = session.xp ? session.xp.after - session.xp.before : null;

  // The course accent, already resolved by `QuizScreen`. An unresolved one
  // falls through to the app accent inside the mark rather than to a literal.
  const courseColor = concept.color || "var(--quiz-accent, var(--accent))";

  return (
    <div className="quiz-results" data-testid="quiz-results">
      {/* Keyed on the attempt so the node grows exactly once per result: a
          re-render (opening a disclosure, the AskPanel) must not replay it,
          and the NEXT attempt's result must. */}
      <div className="quiz-results__graph">
        <ConceptNeighbourhood
          key={session.attemptId ?? concept.id}
          centre={{
            id: concept.id,
            name: concept.name,
            mastery: concept.mastery,
            tier: concept.tier,
          }}
          siblings={neighbourhood.siblings}
          courseColor={courseColor}
          width={CANVAS.width}
          height={CANVAS.height}
          scale={CANVAS.scale}
          centreVariant={{ kind: "growth", before, after }}
          animate={!prefersReducedMotion}
          // The name is set below the canvas in the display serif; captioning
          // the centre too would say it twice. The siblings stay captioned.
          showCentreLabel={false}
          ariaLabel={growthLabel(concept.name, before, after)}
          testid="quiz-results-graph"
        />
      </div>

      {/* R-5 / G5: a "practise what you missed" attempt either re-served the
          exact items or wrote new ones, and the student should never have to
          guess which. `missedEyebrow` reads the server's own account. */}
      {session.scope.kind === "missed" && (
        <div className="label-micro quiz-results__eyebrow">
          {missedEyebrow(session.reserved, session.deliveredShort)}
        </div>
      )}

      <h2 className="h-serif quiz-results__name">{concept.name}</h2>
      {headerLine && (
        <p className="quiz-results__delta" data-testid="quiz-results-mastery">
          {headerLine}
        </p>
      )}
      {unchanged && (
        <p className="quiz-results__unchanged" data-testid="quiz-results-unchanged">
          {unchanged}
        </p>
      )}

      <div className="quiz-results__rule">
        <span className="quiz-results__score" data-testid="quiz-results-score">
          {result.score} of {result.total} correct
        </span>
        {/* R-9: the XP line is the submit reply's total minus one read before
            the quiz. If either half of it failed it is omitted — never invented. */}
        {xpDelta !== null && session.xp && (
          <span className="quiz-results__xp" data-testid="quiz-results-xp">
            +{xpDelta} XP · {session.xp.streak}-day streak
          </span>
        )}
      </div>

      {/* Spec §13 A147: the learner model's account of this quiz — only when
          the submit reply carries one. */}
      {result.learning && (
        <LearningBlock
          learning={result.learning}
          conceptName={concept.name}
          conceptId={concept.id}
          courseId={session.courseId}
        />
      )}

      {isPerfect ? (
        <p className="quiz-results__perfect" data-testid="quiz-results-perfect">
          Nothing to review: every answer was right.{grew ? ` ${concept.name} keeps growing on your tree.` : ""}
        </p>
      ) : (
        <MissedList
          items={missed}
          onAsk={embedded ? undefined : (item, trigger) => {
            askTrigger.current = trigger;
            setAsking(item);
          }}
        />
      )}

      <hr className="quiz-results__divider" />

      <div className="quiz-results__exits">
        {hasNext ? (
          <Button
            variant="primary"
            data-testid="quiz-next-concept"
            onClick={() => actions.nextInQueue()}
          >
            {/* `nextConcept` is a LABEL: whether this exit renders at all is the
                queue-length check above. An id the scoped graph can't name gets
                the unnamed button rather than an invented name. */}
            {nextConcept ? `Next: ${nextConcept.name} →` : "Next concept →"}
          </Button>
        ) : missed.length > 0 ? (
          <Button
            variant="primary"
            data-testid="quiz-practise-missed"
            onClick={() => actions.practiseMissed()}
          >
            {/* The prototype's `practiseLabel`: an uncounted plural. The count
                is already on the eyebrow above ("3 to look at"). */}
            {missed.length === 1
              ? "Practise the one you missed"
              : "Practise the ones you missed"}
          </Button>
        ) : (
          <Button
            variant="primary"
            data-testid="quiz-again"
            onClick={() =>
              actions.start({
                intent: session.intent,
                scope: session.scope,
                conceptId: session.conceptId,
                courseId: session.courseId,
              })
            }
          >
            Keep going — quiz again
          </Button>
        )}

        {!embedded && (
          <Button data-testid="quiz-back-to-source" onClick={() => actions.exit()}>
            {sourceLabel(session.source.kind)}
          </Button>
        )}

        <span className="quiz-results__exits-spacer" />

        <Button variant="link" data-testid="quiz-done" onClick={() => actions.exit("/quiz")}>
          Done
        </Button>
      </div>

      {/* One panel for the whole list — the same sheet the question screen
          opens (R-6), seeded from whichever row asked. */}
      {asking && (
        <AskPanel
          open
          onClose={() => setAsking(null)}
          userId={userId}
          conceptName={concept.name}
          courseId={session.courseId}
          courseLabel={concept.courseCode || undefined}
          returnFocusTo={askTrigger}
          quizAsk={
            session.attemptId && asking.questionIndex !== null
              ? { attemptId: session.attemptId, questionIndex: asking.questionIndex }
              : undefined
          }
          seed={{
            stem: asking.stem,
            chosenLabel: asking.chosenLabel,
            chosenText: asking.chosenText,
            correctLabel: asking.correctLabel,
            correctText: asking.correctText,
            explanation: asking.explanation,
            written: asking.written,
          }}
        />
      )}
    </div>
  );
}
