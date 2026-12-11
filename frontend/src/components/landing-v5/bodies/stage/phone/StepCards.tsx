'use client';

/**
 * The five step cards of Fix a weak topic on a phone, each one screen of the
 * story at phone size: the weak concept on MA 242's map, the tutor's answer
 * from the student's notes, one question to check, the map after it, and
 * the concept it leads to. The numbers are the stage's own (story.ts): the
 * recorded run until the visitor answers the question, then theirs.
 */
import { useState } from 'react';
import { AnswerOption, type AnswerState } from '@/components/ui/AnswerOption';
import { Button } from '@/components/ui/Button';
import { TIER_LABEL, tierFor } from '@/lib/graph/nodeStyle';
import { THREAD_QUESTIONS } from '@/lib/landing/quizModel';
import { masteryAfterSubmit } from '@/lib/landing/bodies/stage/bkt';
import { NEXT_CONCEPT, growTarget, nextPick } from '@/lib/landing/bodies/stage/story';
import { THREAD_CONCEPT, THREAD_START_MASTERY } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { FlatMap, TierLegend } from './FlatMap';
import { PHONE_COURSES, THREAD_PHONE_COURSE, weakestOf } from './phoneCourses';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const QUESTION = THREAD_QUESTIONS[0];
const LETTERS = 'ABCD';

/** The concept's score and tier, as one short line. */
function Standing({ name, mastery }: { name: string; mastery: number }) {
  const tier = tierFor(mastery);
  return (
    <p className="m-0 flex items-center gap-2 font-sans text-base font-semibold text-moss-900">
      {name}
      <span
        className={cn('rounded-full px-2.5 py-0.5 text-sm', tier === 'struggling' ? 'bg-paper-200 text-state-struggle' : 'bg-leaf-50 text-moss-700')}
      >
        {TIER_LABEL[tier]}, {pct(mastery)}
      </span>
    </p>
  );
}

/** Step 1 is the semester too: one map per class, a tap apart, each with
 *  its weakest concept ringed and how many concepts sit in each tier. It
 *  opens on MA 242, whose weak concept the other four steps follow. */
export function MapCard() {
  const [at, setAt] = useState(0);
  const course = PHONE_COURSES[at];
  const weak = weakestOf(course);
  return (
    <>
      <div role="group" aria-label="Your classes" className="flex gap-2">
        {PHONE_COURSES.map((c, i) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={i === at}
            onClick={() => setAt(i)}
            className={cn(
              'h-11 cursor-pointer rounded-full border px-3.5 font-sans text-md font-semibold [transition:background-color_var(--dur-fast)_var(--ease-out),color_var(--dur-fast)_var(--ease-out)]',
              i === at ? 'border-moss-900 bg-moss-900 text-paper-100' : 'border-moss-200 bg-bg text-moss-700',
            )}
          >
            {c.code}
          </button>
        ))}
      </div>
      <FlatMap course={course} focus={weak.name} />
      <TierLegend counts={course.counts} />
      <Standing name={weak.name} mastery={weak.mastery} />
    </>
  );
}

export function AskCard() {
  return (
    <div className="flex flex-col gap-3.5">
      <p className="m-0 max-w-[80%] self-end rounded-[16px_16px_4px_16px] bg-brand-forest px-3.5 py-2.5 text-base leading-[1.4] text-paper-100">
        How do I find them?
      </p>
      <p className="m-0 font-serif text-lg leading-[1.5] text-moss-900">
        Solve det(A − λI) = 0. For A with rows (2, 1) and (1, 2), that gives (2 − λ)² − 1 = 0, so λ = 1 or λ = 3.
      </p>
      <span className="flex items-center gap-1.5 self-start rounded-full bg-moss-50 px-2.5 py-1 text-sm font-semibold text-moss-700">
        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 3h9l4 4v14H6z" />
          <path d="M14 3v5h5" />
        </svg>
        Your Lecture 9 notes
      </span>
    </div>
  );
}

function stateOf(i: number, picked: number | null, checked: boolean): AnswerState {
  if (!checked) return i === picked ? 'selected' : 'default';
  if (i === QUESTION.correct) return 'correct';
  return i === picked ? 'chosen-wrong' : 'muted';
}

export interface CheckCardProps {
  /** The visitor's answer, once checked: right or not. */
  onChecked: (right: boolean) => void;
  /** On to Grow. */
  onSeeMap: () => void;
}

export function CheckCard({ onChecked, onSeeMap }: CheckCardProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const right = picked === QUESTION.correct;
  return (
    <>
      <p className="m-0 font-serif text-lg leading-[1.4] text-moss-900">{QUESTION.question}</p>
      <div role="radiogroup" aria-label="Answers" className="flex flex-col gap-2">
        {QUESTION.options.map((text, i) => {
          const state = stateOf(i, picked, checked);
          // Once checked, only the pick and the right answer stay.
          if (state === 'muted') return null;
          return (
            <AnswerOption
              key={text}
              letter={LETTERS[i]}
              text={text}
              state={state}
              checked={i === picked}
              disabled={checked}
              status={checked && i === picked ? (right ? 'Correct' : 'Incorrect') : undefined}
              tabIndex={i === (picked ?? 0) ? 0 : -1}
              onSelect={() => setPicked(i)}
            />
          );
        })}
      </div>
      <div aria-live="polite" className="contents">
        {checked && <p className="m-0 rounded-md bg-moss-50 px-3.5 py-3 text-base leading-[1.45] text-moss-700">{QUESTION.explanation}</p>}
      </div>
      {checked ? (
        <Button variant="primary" size="lg" className="mt-auto h-11 justify-center" onClick={onSeeMap}>
          See your map update
        </Button>
      ) : (
        <Button
          variant="primary"
          size="lg"
          className="mt-auto h-11 justify-center"
          disabled={picked === null}
          onClick={() => {
            setChecked(true);
            onChecked(right);
          }}
        >
          Check answer
        </Button>
      )}
    </>
  );
}

/** The visitor's score after one answer, from the stage's rule. */
export const afterAnswer = (right: boolean) => masteryAfterSubmit(THREAD_START_MASTERY, [right]);

export function GrowCard({ mastery }: { mastery: number }) {
  const after = growTarget(mastery);
  const [from, to] = [tierFor(THREAD_START_MASTERY), tierFor(after)];
  return (
    <>
      <FlatMap course={THREAD_PHONE_COURSE} focus={THREAD_CONCEPT} scores={{ [THREAD_CONCEPT]: after }} />
      <div className="flex flex-col gap-2">
        <p className="m-0 flex items-center gap-2 font-sans text-base font-bold">
          <span className="text-state-struggle">{TIER_LABEL[from]}</span>
          <span aria-hidden className="text-moss-500">
            →
          </span>
          <span className={to === 'struggling' ? 'text-state-struggle' : 'text-moss-700'}>{TIER_LABEL[to]}</span>
          <span className="ml-auto text-moss-900">
            {pct(THREAD_START_MASTERY)} → {pct(after)}
          </span>
        </p>
        <div className="relative h-2 overflow-hidden rounded-full bg-moss-75">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-brand-forest [transition:width_700ms_var(--ease-out)]"
            style={{ width: pct(after) }}
          />
        </div>
      </div>
    </>
  );
}

export function BranchCard({ mastery }: { mastery: number }) {
  const pick = nextPick(mastery);
  const after = growTarget(mastery);
  return (
    <>
      <FlatMap course={THREAD_PHONE_COURSE} focus={pick.moved ? NEXT_CONCEPT : THREAD_CONCEPT} scores={{ [THREAD_CONCEPT]: after }} />
      <div className="flex flex-col gap-1">
        <p className="m-0 font-sans text-lg font-bold text-moss-900">{pick.title}</p>
        <p className="m-0 text-base text-moss-500">{pick.detail}</p>
      </div>
    </>
  );
}
