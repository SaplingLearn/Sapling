'use client';

/**
 * The band's proof: the app's own chat panel (components/chat/ChatPanel)
 * under the Tutor screen's header (./ProofHeader), replaying a sample
 * session written to the tutor's rules (lib/landing/slots/trust-a/
 * guardrails): the student asks for a graded answer, the tutor works the
 * method on another matrix. "Replay of a sample session" in the title row
 * and the switched-off composer say what it is at every width.
 *
 *   - The student's request is there on arrival; the rest plays at the
 *     page's replay pace (lib/landing/replay) while the frame is half in
 *     view, and pauses where it is when the frame leaves, carrying on from
 *     the same word on return. Opening the AI disclaimer pauses it too.
 *   - One control (Pause, Play, then Play again), one button of one size,
 *     so focus survives every press and the title row never re-wraps.
 *   - The panel's log is not a live region here: the replay runs on its own,
 *     and announcing it word by word would talk over the page. A reader who
 *     cannot see it has the frame's one-sentence summary and the log itself.
 *   - The finished exchange's height is measured once per width from an
 *     unseen copy that is in the page only while it is measured (kit
 *     useFinishedHeight), and held as the panel's minimum, so nothing below
 *     moves as lines land.
 *   - Reduced motion: the whole exchange, still, and no control.
 */
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { ChatPanel, type ChatMsg } from '@/components/chat/ChatPanel';
import { useReplay } from '@/lib/landing/replay';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { COMPOSER_NOTE, EXCHANGE, EXCHANGE_OPENING } from '@/lib/landing/slots/trust-a/guardrails';
import { ProductFrame, type StageState } from '../../../../../kit';
import { useFinishedHeight } from '../../../../../kit/useFinishedHeight';
import { ProofHeader } from './ProofHeader';
import { ReplayControl, type ReplayState } from './ReplayControl';

const ignore = () => {};

/** The panel in a frame narrower than the Tutor screen (as the kit's
 *  TutorFrame): gutters close up and bubbles widen under 520 px, the
 *  tutor's lines balanced, maths never broken mid-expression. The app's
 *  bubbles fade in when they mount, and a streamed line remounts as a
 *  settled message when it ends, so here that fade is off: a finished line
 *  stays put instead of blinking. */
const FIT =
  '@container [&_.fade-in]:animate-none @max-[520px]:[&_[role=log]]:px-4 @max-[520px]:[&_[role=log]>div]:max-w-full @max-[520px]:[&_[role=log]>div.self-end]:max-w-[90%] [&_[role=log]>div.self-start]:max-w-[94%] [&_[role=log]_p]:text-pretty [&_.katex]:whitespace-nowrap';

const ALL: ChatMsg[] = EXCHANGE.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));

/** The app's log announces every line it gains; a replay that runs on its
 *  own must not, so this panel's log is quieted once it is in the page. */
function useQuietLog(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    ref.current?.querySelector('[role="log"]')?.setAttribute('aria-live', 'off');
  }, [ref]);
}

export function Exchange({ stage }: { stage: StageState }) {
  // Reduced motion holds the exchange still even while the frame is far
  // (stage 'far'), so the control never flashes in on the way back.
  const reduced = usePrefersReducedMotion();
  const still = stage === 'static' || reduced;
  const [paused, setPaused] = useState(false);
  const replay = useReplay(stage === 'visible' && !paused, EXCHANGE, EXCHANGE_OPENING, { finished: still });
  const { messages, streaming, done, restart } = replay;
  const [shared, setShared] = useState(true);
  const panelRef = useRef<HTMLDivElement>(null);
  useQuietLog(panelRef);
  const { boxRef, ghostRef, measuring, minHeight } = useFinishedHeight<HTMLDivElement>();

  const state: ReplayState = done ? 'done' : paused ? 'paused' : 'playing';
  const onControl = () => {
    if (done) {
      setPaused(false);
      restart();
    } else {
      setPaused((p) => !p);
    }
  };
  // The AI disclaimer opens a dialog over the page: the replay waits.
  const onChip = (e: MouseEvent) => {
    if (!done && e.target instanceof Element && e.target.closest('[data-ai-chip]')) setPaused(true);
  };
  const control = still ? null : <ReplayControl state={state} onPress={onControl} />;

  return (
    <div ref={boxRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col" onClickCapture={onChip}>
      <div
        ref={panelRef}
        className="flex min-h-0 flex-1 flex-col [&>div]:flex-1"
        style={minHeight ? { minHeight } : undefined}
        data-testid="guardrails-panel"
        data-replay={state}
      >
        <ChatPanel
          messages={messages}
          streamingText={streaming}
          onSend={ignore}
          disabled
          placeholder={COMPOSER_NOTE}
          header={<ProofHeader shared={shared} onShared={setShared} control={control} />}
        />
      </div>
      {/* The finished exchange, unseen, in the page only while it is being
          measured: its height becomes the live panel's minimum. */}
      {measuring && (
        <div ref={ghostRef} aria-hidden inert className="invisible absolute inset-x-0 top-0">
          <ChatPanel
            messages={ALL}
            onSend={ignore}
            disabled
            placeholder={COMPOSER_NOTE}
            header={<ProofHeader shared={shared} onShared={ignore} control={still ? null : <ReplayControl state="done" onPress={ignore} />} />}
          />
        </div>
      )}
    </div>
  );
}

export const PROOF_SUMMARY =
  'A replay of a sample Socratic session: a student asks for the answers to a graded problem; the tutor won’t solve it, points to the same method in Lecture 9, asks for the student’s own equation, then asks how they could check their roots. The Class intel switch starts on, its default; flipping it here saves nothing.';

export function ProofFrame({ className }: { className?: string }) {
  return (
    <ProductFrame
      name="Tutor"
      summary={PROOF_SUMMARY}
      role="operable"
      touch="interactive"
      size="grow"
      reserve="min-h-[clamp(520px,_64svh,_600px)] max-sm:min-h-[760px]"
      className={className}
      innerClassName={FIT}
      testid="guardrails-frame"
    >
      {(stage) => <Exchange stage={stage} />}
    </ProductFrame>
  );
}
