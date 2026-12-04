'use client';

/**
 * Sunday: where the week left the thread concept (Eigenvalues), on the app's
 * own graph (kit GraphFrame, which reads the thread store) and in one line
 * beside the app's own growth mark (graph/ConceptNode's growth variant: the
 * dashed ring where the week started, the body where it ended).
 *
 * A visitor who answered Thursday's quiz sees their own result. One who did
 * not sees a recorded week, labelled as one in the line
 * (lib/landing/bodies/week/outcome): it is written to the thread store when
 * Sunday comes within a screen, once Thursday's quiz has opened on the
 * week's starting value, so the graph arrives with the week on it.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ConceptNode } from '@/components/graph/ConceptNode';
import { cn } from '@/lib/cn';
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { outcomeLine, replayRecordedWeek } from '@/lib/landing/bodies/week/outcome';
import { THREAD_CONCEPT_ID, THREAD_START_MASTERY, useThreadMastery } from '@/lib/landing/thread';
import { GraphFrame, SENTENCE, useStage } from '../../kit';

/** Runs `run` once Thursday's quiz has mounted (it reads its opening value
 *  from the store as it mounts), at once if it has or if there is none. */
function whenQuizOpened(run: () => void): () => void {
  const quiz = document.querySelector('[data-testid="landing-quiz"]');
  const opened = () => !quiz || quiz.querySelector('[data-testid="landing-quiz-primary"]') !== null;
  if (opened()) {
    run();
    return () => {};
  }
  const mo = new MutationObserver(() => {
    if (!opened()) return;
    mo.disconnect();
    run();
  });
  mo.observe(quiz!, { childList: true, subtree: true });
  return () => mo.disconnect();
}

/** The graph, with the recorded week written to the store when it comes
 *  near and the visitor has not moved the concept ("Start again" included). */
export function SundayGraph() {
  const ref = useRef<HTMLDivElement>(null);
  const { stage } = useStage(ref);
  const near = stage !== 'far';
  const untouched = useThreadMastery() === THREAD_START_MASTERY;
  useEffect(() => {
    if (!near || !untouched) return;
    return whenQuizOpened(() => replayRecordedWeek());
  }, [near, untouched]);
  return (
    <div ref={ref}>
      <GraphFrame />
    </div>
  );
}

/** The growth mark, in the tier's colour (the graph's palette, solid). It
 *  grows from the week's start the first time the line is half in view. */
function GrowthMark({ after, grow, still }: { after: number; grow: boolean; still: boolean }) {
  const before = THREAD_START_MASTERY;
  const moved = grow && after !== before;
  const tint = { '--week-tier': MASTERY_PALETTE[tierFor(moved ? after : before)] } as CSSProperties;
  return (
    <span aria-hidden style={tint} className="flex shrink-0 [&_path:last-of-type]:opacity-100">
      <ConceptNode
        key={moved ? after : 'start'}
        size={44}
        mastery={moved ? after : before}
        tier={tierFor(moved ? after : before)}
        courseColor="var(--week-tier)"
        nodeId={THREAD_CONCEPT_ID}
        variant={moved ? { kind: 'growth', before, after } : { kind: 'node' }}
        animate={!still}
      />
    </span>
  );
}

/** Sunday's sentence: the concept's line beside its growth mark. */
export function WeekOutcome() {
  const ref = useRef<HTMLDivElement>(null);
  const { stage } = useStage(ref);
  const mastery = useThreadMastery();
  const [seen, setSeen] = useState(false);
  if (!seen && (stage === 'visible' || stage === 'static')) setSeen(true);
  return (
    <div ref={ref} data-testid="landing-week-outcome" className="flex items-center gap-4">
      <GrowthMark after={mastery} grow={seen} still={stage === 'static'} />
      <p className={cn(SENTENCE, 'max-w-[40ch]')}>{outcomeLine(mastery)}</p>
    </div>
  );
}
