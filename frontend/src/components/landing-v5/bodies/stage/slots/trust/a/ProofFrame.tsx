'use client';

/**
 * The band's proof: the app's own chat panel (components/chat/ChatPanel)
 * under the Tutor screen's header (./ProofHeader), replaying an example
 * written to the tutor's rules (lib/landing/slots/trust-a/guardrails): the
 * student asks for a graded answer, the tutor teaches the method on another
 * matrix. It says it is a replay in the title row and in the switched-off
 * composer.
 *
 *   - The student's request is there on arrival; the rest plays once, at
 *     the page's replay pace (lib/landing/replay), when the frame is half in
 *     view. Left before the end, it is finished on return, never half-said.
 *   - "Show all" while it plays, "Play again" after (one button, so focus on
 *     it survives the change); any other click or key in the panel jumps to
 *     the end.
 *   - The finished exchange, unseen and inert, shares the panel's grid cell
 *     and holds its final height, so nothing below moves as lines land.
 *   - Reduced motion: the whole exchange, no control.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChatPanel, type ChatMsg } from '@/components/chat/ChatPanel';
import { useReplay } from '@/lib/landing/replay';
import { COMPOSER_NOTE, EXCHANGE, EXCHANGE_OPENING } from '@/lib/landing/slots/trust-a/guardrails';
import { cn } from '@/lib/cn';
import { ProductFrame, type StageState } from '../../../../../kit';
import { ProofHeader } from './ProofHeader';

const ignore = () => {};

/** The panel in a frame narrower than the Tutor screen (as the kit's
 *  TutorFrame): gutters close up and bubbles widen under 520 px, the
 *  tutor's lines balanced, maths never broken mid-expression. */
const FIT =
  '@container @max-[520px]:[&_[role=log]]:px-3 @max-[520px]:[&_[role=log]>div]:max-w-full @max-[520px]:[&_[role=log]>div.self-end]:max-w-[90%] [&_[role=log]>div.self-start]:max-w-[94%] [&_[role=log]_p]:text-pretty [&_.katex]:whitespace-nowrap';
/** The control's box; with a fine pointer its target reaches past the word
 *  (an overlay, so the row keeps its height). */
const CONTROL =
  "relative rounded-md px-1 text-sm font-semibold after:absolute after:inset-x-[-10px] after:inset-y-[-12px] after:content-[''] [@media(pointer:coarse)]:min-h-11";

const ALL: ChatMsg[] = EXCHANGE.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));

function Exchange({ stage }: { stage: StageState }) {
  const still = stage === 'static';
  const { messages, streaming, done, finish, restart } = useReplay(stage === 'visible', EXCHANGE, EXCHANGE_OPENING, { finished: still });
  const [shared, setShared] = useState(true);

  // Seen playing, then left before the end: finished when the reader
  // returns, never a line half-said.
  const played = useRef(false);
  useEffect(() => {
    if (stage === 'visible') played.current = true;
    else if (played.current && !done) finish();
  }, [stage, done, finish]);

  // Any click or key in the panel, other than on the control, hands the
  // exchange over: the end, at once.
  const takeOver = (e: PointerEvent | KeyboardEvent) => {
    if (!done && !(e.target instanceof Element && e.target.closest('[data-replay-control]'))) finish();
  };
  const control = still ? null : (
    <button
      type="button"
      data-replay-control
      data-testid="guardrails-replay"
      onClick={done ? restart : finish}
      className={cn(CONTROL, 'cursor-pointer border-0 bg-transparent text-brand-forest underline underline-offset-4')}
    >
      {done ? 'Play again' : 'Show all'}
    </button>
  );

  return (
    <div className="grid min-h-0 flex-1 [&>*]:[grid-area:1/1]" onPointerDownCapture={takeOver} onKeyDownCapture={takeOver}>
      {/* The finished exchange, unseen: the panel's final height, with the
          control at its widest so a header that wraps is held too. */}
      <div aria-hidden inert className="invisible flex flex-col">
        <ChatPanel
          messages={ALL}
          onSend={ignore}
          disabled
          placeholder={COMPOSER_NOTE}
          header={<ProofHeader ghost shared={shared} control={still ? null : <span className={cn(CONTROL, 'inline-block')}>Play again</span>} />}
        />
      </div>
      <div className="flex min-h-0 flex-col" data-testid="guardrails-panel">
        <ChatPanel
          messages={messages}
          streamingText={streaming}
          onSend={ignore}
          disabled
          placeholder={COMPOSER_NOTE}
          header={<ProofHeader shared={shared} onShared={setShared} control={control} />}
        />
      </div>
    </div>
  );
}

export const PROOF_SUMMARY =
  'A replayed example in Socratic mode: a student asks for the answer to a graded problem, and the tutor shows the method on a different matrix, then asks for the student’s own equation. Class intel is on, its default.';

export function ProofFrame({ className }: { className?: string }) {
  return (
    <ProductFrame
      name="Tutor"
      summary={PROOF_SUMMARY}
      role="operable"
      touch="interactive"
      size="grow"
      reserve="min-h-[clamp(520px,_64svh,_600px)]"
      className={className}
      innerClassName={FIT}
      testid="guardrails-frame"
    >
      {(stage) => <Exchange stage={stage} />}
    </ProductFrame>
  );
}
