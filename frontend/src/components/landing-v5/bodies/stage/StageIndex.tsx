'use client';

/**
 * The quiet beat after the stage: the kit's index (kit/ToolIndex, its guide
 * variant: study guides led by a strip of the real reader, then flashcards
 * and notes a row each), with the stage's own guide in the strip. The kit's
 * strip reads its guide on the Saturday before the quiz (Eigenvalues
 * struggling); one screen after Grow has moved it that would run the week
 * backwards. The stage's guide is the same Saturday's, written after the
 * quiz (lib/landing/bodies/stage/guide), so it has Eigenvalues where Grow
 * left it: the recording's tier, or the visitor's own once they have one.
 * Its statement is D3, as every statement above a product frame is.
 *
 * The strip is one picture (illustrative): a guide's controls need a
 * signed-in student. Its box is reserved to the strip's own height, so it
 * is full on arrival. The list and the strip run the page's whole measure,
 * the same right edge as the stage's frame above and the answers below. The reader is its own chunk, fetched when the frame
 * first comes within a screen.
 */
import dynamic from 'next/dynamic';
import { INDEX_ITEMS, LandingSection, ProductFrame, SENTENCE, type IndexItem } from '../../kit';
import { growTarget, tierWord } from '@/lib/landing/bodies/stage/story';
import { useThreadMastery } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';
import { FULL_BLEED } from './StageChapter';

const StageGuideReader = dynamic(() => import('./stageGuideReader').then((m) => m.StageGuideReader), {
  ssr: false,
  loading: () => null,
});

const NAME = 'm-0 font-display text-[length:clamp(1.25rem,_1.7vw,_1.5rem)] font-semibold leading-[1.25] tracking-[-0.01em] text-moss-900';

function Row({ item }: { item: IndexItem }) {
  return (
    <div className="grid items-baseline gap-x-8 gap-y-1 sm:grid-cols-[13rem_1fr]">
      <h3 className={NAME}>{item.name}</h3>
      <p className={SENTENCE}>{item.line}</p>
    </div>
  );
}

/** The strip's one sentence, with Eigenvalues where Grow left it. */
export const guideSummary = (store: number) =>
  `A study guide for MA 242’s Exam 2, three days away, written after Saturday’s quiz: its space bar gives Eigenvalues, ${tierWord(growTarget(store))}, the most room, and it opens with three takeaways.`;

export function StageGuide({ className }: { className?: string }) {
  const store = useThreadMastery();
  return (
    <ProductFrame
      name="Study guide"
      summary={guideSummary(store)}
      role="illustrative"
      touch="scroll-through"
      size="grow"
      reserve="min-h-[490px] max-sm:min-h-[618px]"
      className={cn(FULL_BLEED, 'bg-bg-panel shadow-none', className)}
      testid="landing-guide-strip"
    >
      {() => <StageGuideReader />}
    </ProductFrame>
  );
}

export function StageIndex() {
  const [guides, ...rest] = INDEX_ITEMS;
  return (
    <LandingSection id="also" label="Also in Sapling" statement="Everything else you study with." layout="text" step="d3" spacing="tight">
      <ul className="m-0 list-none border-t border-moss-200 p-0" data-variant="guide">
        <li className="flex flex-col gap-5 border-b border-moss-200 py-5">
          <Row item={guides} />
          <StageGuide />
        </li>
        {rest.map((item) => (
          <li key={item.name} className="border-b border-moss-200 py-5">
            <Row item={item} />
          </li>
        ))}
      </ul>
    </LandingSection>
  );
}
