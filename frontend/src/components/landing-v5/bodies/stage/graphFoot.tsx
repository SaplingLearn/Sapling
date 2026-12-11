'use client';

/**
 * The foot of the stage's graph (StageGraph), one per step, in one place,
 * crossfading:
 *   - Map: the graph frame's own key (kit/graphFrameParts: what is drawn,
 *     "22 concepts across 3 courses", then "8 concepts in MA 242" once the
 *     camera lands, so the move onto it is named, and under it the tier
 *     key that switches the colours, with its "Course" entry), as the
 *     dashboard's stage draws it. One key only: the dashboard's course key
 *     beside it put two rows of dots side by side (owner, 2026-12-08:
 *     "pick one"), and every hub carries its course's code on the graph;
 *   - Grow: what moved, in words (the node changes on the graph, with its
 *     change written beside it: GrowCallout): the recorded run, said to be
 *     one, with the way to the visitor's own turn; or their result, with
 *     the loop's honest next step when it did not lift the concept a tier:
 *     back to the tutor's recorded session, or another go.
 *   - Branch: the concept that comes next, ringed on the graph, and why
 *     (story nextPick).
 * The hidden one is out of the accessibility tree and the tab order.
 */
import type { GraphColorMode } from '@/lib/graph/nodeStyle';
import { growFoot, nextPick, type GrowAction } from '@/lib/landing/bodies/stage/story';
import { SAMPLE_CONCEPT_COUNT, SAMPLE_COURSE_COUNT } from '@/lib/landing/sampleCourse';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { TierKeyButton, courseOf } from '../../kit/graphFrameParts';
import { PHONE_KEY } from './graphClasses';

const FOOT = 'flex flex-wrap items-end justify-between gap-x-6 gap-y-3';
/** In a beat after the graph's arrival; out quickly. */
const ON = 'visible opacity-100 [transition:opacity_var(--dur-slower)_var(--ease-out)_120ms,visibility_0s]';
const OFF = 'invisible opacity-0 [transition:opacity_var(--dur)_var(--ease-out),visibility_0s_linear_var(--dur)]';
const TITLE = 'h-serif m-0 text-[20px] leading-[1.2] text-text';
/** Inline in the words; its hit area reaches 44 px tall without moving the
 *  line (an overlay, not padding). */
const LINK =
  "relative pointer-events-auto cursor-pointer rounded-md border-0 bg-transparent p-0 text-base font-semibold text-brand-forest underline underline-offset-4 after:absolute after:inset-x-[-6px] after:inset-y-[-12px] after:content-['']";

export interface MapKeyProps {
  on: boolean;
  /** The course the camera is on, or null for the whole semester. */
  course: string | null;
  colorMode: GraphColorMode;
  onColors: () => void;
}

export function MapKey({ on, course, colorMode, onColors }: MapKeyProps) {
  const info = courseOf(course);
  const label = info ? `${info.concepts} concepts in ${info.code}` : `${SAMPLE_CONCEPT_COUNT} concepts across ${SAMPLE_COURSE_COUNT} courses`;
  return (
    <div data-landing-graph-key aria-hidden={!on || undefined} inert={!on || undefined} className={cn(FOOT, PHONE_KEY, on ? ON : OFF)}>
      <div className="flex w-full flex-col gap-2">
        <p className={TITLE} data-testid="landing-stage-graph-label">{label}</p>
        <TierKeyButton mastery={colorMode === 'mastery'} hubColor={(info ?? courseOf(THREAD_COURSE_ID))?.color ?? ''} onToggle={onColors} />
      </div>
    </div>
  );
}

/** Branch: what comes next (story nextPick), the concept ringed on the
 *  graph above it, its card open beside it (BranchMove). */
export function BranchFoot({ on, mastery }: { on: boolean; mastery: number }) {
  const { title, detail } = nextPick(mastery);
  return (
    <div aria-hidden={!on || undefined} inert={!on || undefined} data-testid="landing-stage-branch-foot" className={cn('flex flex-col items-start gap-y-1', on ? ON : OFF)}>
      <p className={TITLE}>{title}</p>
      <p className="m-0 text-base text-text-dim">{detail}</p>
    </div>
  );
}

/** What each does: the quiz, the tutor's recorded session (a visitor
 *  cannot ask it anything), the quiz again. */
const ACTION_LABEL: Record<GrowAction, string> = { 'your-turn': 'Your turn', 'ask-tutor': 'See the tutor', 'try-again': 'Try again' };

export function GrowFoot({ on, mastery, onAction }: { on: boolean; mastery: number; onAction?: (a: GrowAction) => void }) {
  const { title, detail, actions } = growFoot(mastery);
  return (
    <div aria-hidden={!on || undefined} inert={!on || undefined} data-testid="landing-stage-grow" className={cn('flex flex-col items-start gap-y-1', on ? ON : OFF)}>
      <p className={TITLE}>{title}</p>
      <p className="m-0 text-base text-text-dim">
        {detail}
        {onAction &&
          actions.map((action, i) => (
            <span key={action}>
              {i === 0 ? ' ' : ' or '}
              <button type="button" onClick={() => onAction(action)} className={LINK} data-testid={`landing-stage-${action}`}>
                {i === 0 ? ACTION_LABEL[action] : ACTION_LABEL[action].toLowerCase()}
              </button>
            </span>
          ))}
      </p>
    </div>
  );
}
