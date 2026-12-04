'use client';

/**
 * One concept's tutor, as a replay: the app's own chat panel (components/
 * chat/ChatPanel, the one the Tutor screen mounts) replaying that concept's
 * recorded session (lib/landing/bodies/play/concepts). It says so, in its
 * header and in the switched-off composer: a scripted answer to whatever a
 * visitor typed would be a lie about the tutor.
 *
 * As the kit's TutorFrame: the first exchange is there on arrival (on a
 * phone, all but the last exchange, so the reserved room below is short);
 * the rest plays once, only while the pane is the one shown and the frame
 * is half in view, then holds ("Show all" ends it, "Replay" plays it again);
 * any other click or key in the pane jumps to the end; an unseen copy of
 * the whole transcript holds the pane's final height. Reduced motion: all
 * at once.
 *
 * A recorded turn arrives whole (the app's own message fade), after a pause
 * for reading: no "Thinking…" and no word-by-word stream, which would act
 * out a live reply. The composer's send button is not drawn: there is
 * nothing to send.
 *
 * "Answer its quiz" is there from arrival, beside "Show all" and then
 * "Replay": it opens the quiz tab and hands focus to the question (never on
 * its own: the visitor asks for it). The log is not a live region here:
 * nobody asked for these lines to be read out as they replay; they are
 * there to read.
 */
import dynamic from 'next/dynamic';
import { useCallback, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ChatMsg } from '@/components/chat/ChatPanel';
import { Button } from '@/components/ui';
import type { PlayConcept } from '@/lib/landing/bodies/play/concepts';
import { useReplay } from '@/lib/landing/replay';
import { cn } from '@/lib/cn';
import type { StageState } from '../../kit';

const ChatPanel = dynamic(() => import('@/components/chat/ChatPanel').then((m) => m.ChatPanel), {
  ssr: false,
  loading: () => null,
});

const ignore = () => {};
const COMPOSER_NOTE = 'A recorded session, replayed';
const TEXT_BUTTON =
  'min-h-6 cursor-pointer rounded-md border-0 bg-transparent px-1 text-sm font-semibold text-brand-forest underline underline-offset-4 [@media(pointer:coarse)]:min-h-11';

/** One of the header's two sets of controls; the other keeps its room. */
function Layer({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <div aria-hidden={!on || undefined} inert={!on || undefined} className={cn('flex items-center justify-end gap-2', !on && 'invisible')}>
      {children}
    </div>
  );
}

/** The replay's controls: "Show all" while it plays, "Replay" once it is
 *  over (both laid out, one unseen, so nothing moves when they swap), and
 *  "Answer its quiz" throughout, the next step named from arrival. */
function Controls({ still, done, ghost, finish, restart, onQuiz }: {
  still: boolean;
  done: boolean;
  ghost: boolean;
  finish: () => void;
  restart: () => void;
  onQuiz: () => void;
}) {
  return (
    <div className="flex min-h-8 shrink-0 items-center gap-2">
      {/* Under reduced motion nothing replays: no room kept for either. */}
      {!still && (
        <div className="grid [&>*]:[grid-area:1/1]">
          <Layer on={!ghost && !done}>
            <button type="button" data-replay-control data-testid={ghost ? undefined : 'landing-play-show-all'} onClick={finish} className={TEXT_BUTTON}>
              Show all
            </button>
          </Layer>
          <Layer on={!ghost && done}>
            <button type="button" data-replay-control data-testid={ghost ? undefined : 'landing-play-replay'} onClick={restart} className={TEXT_BUTTON}>
              Replay
            </button>
          </Layer>
        </div>
      )}
      <Button variant="primary" size="sm" className="[@media(pointer:coarse)]:min-h-11" data-replay-control data-testid={ghost ? undefined : 'landing-play-to-quiz'} onClick={onQuiz}>
        Answer its quiz
      </Button>
    </div>
  );
}

function Header({ concept, controls }: { concept: PlayConcept; controls: ReactNode }) {
  return (
    // The controls wrap under the name where the pane is narrow (a phone).
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-6 pt-4 max-sm:px-4">
      <div className="min-w-0 flex-1 basis-40">
        <h3 className="m-0 flex flex-wrap items-baseline gap-x-3 font-normal">
          <span className="h-serif text-[20px] text-text">{concept.name}</span>
          <span className="font-sans text-sm text-text-dim">{concept.courseCode}</span>
        </h3>
        <p className="m-0 mt-0.5 text-sm text-text-dim">Recorded {concept.session.mode} session</p>
      </div>
      {controls}
    </div>
  );
}

/** Turns the chat log's live region off, now and when the panel arrives. */
function useQuietLog() {
  return useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const quiet = () => el.querySelectorAll('[aria-live="polite"]').forEach((n) => n.setAttribute('aria-live', 'off'));
    quiet();
    const watch = new MutationObserver(quiet);
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
}

export function TutorPane({ concept, stage, shown, onQuiz }: {
  concept: PlayConcept;
  stage: StageState;
  shown: boolean;
  /** Opens this concept's quiz and focuses its question. */
  onQuiz: () => void;
}) {
  const { session } = concept;
  const still = stage === 'static';
  // The pane mounts on the client only (ProductFrame), so the width is known.
  const [phone] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639.98px)').matches);
  const from = still ? session.turns.length : phone ? Math.max(session.opening, session.turns.length - 2) : session.opening;
  const { messages, done, finish, restart } = useReplay(shown && stage === 'visible', session.turns, from);
  const quietLog = useQuietLog();
  const all: ChatMsg[] = session.turns.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));
  // Any click or key in the pane, other than on the replay's own controls,
  // hands the session over: the end, at once.
  const takeOver = (e: PointerEvent | KeyboardEvent) => {
    if (!done && !(e.target instanceof Element && e.target.closest('[data-replay-control]'))) finish();
  };
  const controls = (ghost: boolean) => (
    <Controls still={still} done={done || still} ghost={ghost} finish={finish} restart={restart} onQuiz={onQuiz} />
  );

  return (
    <div
      // On a phone the panel's own 32 px side padding leaves the bubbles four
      // words wide: the log and the composer take the frame's 16 px there.
      className="grid flex-1 [&>*]:[grid-area:1/1] [&_[data-testid=tutor-send]]:hidden max-sm:[&_[data-testid=tutor-messages]]:px-4 max-sm:[&_[data-testid=tutor-messages]~div]:px-4"
      onPointerDownCapture={takeOver}
      onKeyDownCapture={takeOver}
    >
      {/* The finished session, unseen: it holds the pane's final height. */}
      <div aria-hidden inert className="invisible">
        <ChatPanel messages={all} onSend={ignore} disabled placeholder={COMPOSER_NOTE} header={<Header concept={concept} controls={controls(true)} />} />
      </div>
      <div ref={quietLog} className="min-h-0">
        <ChatPanel
          messages={messages}
          onSend={ignore}
          disabled
          placeholder={COMPOSER_NOTE}
          header={<Header concept={concept} controls={controls(false)} />}
        />
      </div>
    </div>
  );
}
