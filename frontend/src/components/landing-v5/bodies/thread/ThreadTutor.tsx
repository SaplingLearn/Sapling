'use client';

/**
 * The Ask chapter's tutor: the kit's TutorFrame (the app's own chat panel,
 * components/chat/ChatPanel, under the Tutor screen's own mode row, replaying
 * a recorded session on Eigenvalues, and saying "Recorded session"), with two
 * things the kit's frame does not do yet:
 *
 *   - Grounding, seen: while the tutor "thinks" before a reply it wrote from
 *     the student's course materials (lib/landing/bodies/thread/sessions
 *     `searched`), the panel shows the app's own step line for that search,
 *     "Searching your course materials…" (ChatPanel `streamingStatus`, the
 *     label `tutorStepLabel` gives the stream's search step). Elsewhere it
 *     says "Thinking…", as the app does.
 *   - No shift as it mounts: the unseen finished copy it measures carries the
 *     same title-row control as the live panel (on a touch screen that
 *     control is 44 px tall, and the kit's copy leaves it out, so its measure
 *     comes out short and the frame grows after it lands), and the control
 *     keeps one width whichever word it shows. The Thread body also reserves
 *     the finished height per width (Body), so the frame does not grow once
 *     it is in.
 *
 * Everything else is the kit's: all but the last exchange said on arrival;
 * the last plays once while half in view; "Show all" / "Replay"; any other
 * click or key jumps to the end; a mode starts its session from its
 * opening; reduced motion shows it finished. Testids are the kit's.
 */
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ChatMsg } from '@/components/chat/ChatPanel';
import { TutorModeRow } from '@/components/screens/learn/TutorModeRow';
import { cn } from '@/lib/cn';
import { THREAD_TUTOR_SESSIONS, type ThreadTutorSession } from '@/lib/landing/bodies/thread/sessions';
import { useReplay } from '@/lib/landing/replay';
import { THREAD_TOPIC, type ThreadMode } from '@/lib/landing/threadSessions';
import { ProductFrame, type StageState } from '../../kit';
import { useFinishedHeight } from '../../kit/useFinishedHeight';

const ChatPanel = dynamic(() => import('@/components/chat/ChatPanel').then((m) => m.ChatPanel), {
  ssr: false,
  loading: () => null,
});

const ignore = () => {};
const COMPOSER_NOTE = 'A recorded session, replayed';
/** The app's line for the tutor's course-material search (ChatPanel
 *  `tutorStepLabel('search_course_materials')`; a test holds the two
 *  together, and the panel stays its own chunk). */
export const SEARCHING = 'Searching your course materials…';
/** The panel's gutters and bubbles on a narrow frame (the kit's). */
const NARROW = '@container @max-[520px]:[&_[role=log]]:px-3 @max-[520px]:[&_[role=log]>div]:max-w-full @max-[520px]:[&_[role=log]>div.self-end]:max-w-[90%]';
/** The replay's control: 24 px tall with a fine pointer (WCAG 2.5.8 by its
 *  own size), 44 px on a touch screen. */
const CONTROL = 'min-h-6 cursor-pointer rounded-md border-0 bg-transparent px-1 text-sm font-semibold text-brand-forest underline underline-offset-4 [@media(pointer:coarse)]:min-h-11';

type Topic = { topic: string; course: string };

/** The control's two words stacked in one cell, the one not said unseen, so
 *  it keeps one width and the title row never rewraps when it changes. */
function ControlWords({ done }: { done: boolean }) {
  return (
    <span className="inline-grid [&>span]:[grid-area:1/1]">
      <span className={cn(done && 'invisible')}>Show all</span>
      <span className={cn(!done && 'invisible')}>Replay</span>
    </span>
  );
}

function Header({ topic, mode, onMode, control }: { topic: Topic; mode: ThreadMode; onMode?: (m: ThreadMode) => void; control: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 bg-bg-panel px-8 pb-1 pt-3.5 max-sm:px-5">
        <span className="h-serif text-[22px] text-text">{topic.topic}</span>
        <span className="text-sm text-text-dim">{topic.course}</span>
        <span className="ml-auto flex items-baseline gap-3">
          <span className="text-sm text-text-dim" data-testid="landing-tutor-recorded">Recorded session</span>
          {control}
        </span>
      </div>
      <TutorModeRow
        mode={mode}
        onMode={onMode ?? ignore}
        disabled={!onMode}
        className="bg-bg-panel max-sm:px-5"
        buttonClassName="cursor-pointer disabled:cursor-default [@media(pointer:coarse)]:min-h-11"
        testidPrefix={onMode ? 'landing-tutor-mode-' : undefined}
      />
    </>
  );
}

interface SessionProps {
  session: ThreadTutorSession;
  topic: Topic;
  stage: StageState;
  onMode: (m: ThreadMode) => void;
}

function Session({ session, topic, stage, onMode }: SessionProps) {
  const still = stage === 'static';
  const { messages, streaming, done, finish, restart } = useReplay(stage === 'visible', session.turns, session.opening, { finished: still });
  const all: ChatMsg[] = session.turns.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));
  const { boxRef, ghostRef, measuring, minHeight } = useFinishedHeight<HTMLDivElement>();
  // While the tutor "thinks" before turn `messages.length`: what it is doing.
  const status = streaming === '' && session.searched.includes(messages.length) ? SEARCHING : null;

  // Seen playing, then left before the end: finished when the reader
  // returns, never a line half-said.
  const played = useRef(false);
  useEffect(() => {
    if (stage === 'visible') played.current = true;
    else if (played.current && !done) finish();
  }, [stage, done, finish]);

  // Any click or key in the panel, other than on the replay's own control,
  // hands the session over: the end, at once.
  const takeOver = (e: PointerEvent | KeyboardEvent) => {
    if (!done && !(e.target instanceof Element && e.target.closest('[data-replay-control]'))) finish();
  };
  const control = still ? null : (
    <button type="button" data-replay-control data-testid="landing-tutor-replay" onClick={done ? restart : finish} className={CONTROL}>
      <ControlWords done={done} />
    </button>
  );
  // The measured copy's control: the same box, nothing to press.
  const ghostControl = still ? null : (
    <span aria-hidden className={cn(CONTROL, 'inline-block')}>
      <ControlWords done />
    </span>
  );

  return (
    <div ref={boxRef} className="relative flex flex-1 flex-col" onPointerDownCapture={takeOver} onKeyDownCapture={takeOver}>
      {measuring && (
        <div ref={ghostRef} aria-hidden inert className="invisible absolute inset-x-0 top-0">
          <ChatPanel messages={all} onSend={ignore} disabled placeholder={COMPOSER_NOTE} header={<Header topic={topic} mode={session.id} control={ghostControl} />} />
        </div>
      )}
      {/* The panel fills the box (its log takes any spare height), so a
          reserve a little over the finished height is air in the log, never
          a band under the composer. */}
      <div className="flex flex-1 flex-col [&>div]:flex-1" style={minHeight ? { minHeight } : undefined}>
        <ChatPanel
          messages={messages}
          streamingText={streaming}
          streamingStatus={status}
          onSend={ignore}
          disabled
          placeholder={COMPOSER_NOTE}
          header={<Header topic={topic} mode={session.id} onMode={onMode} control={control} />}
        />
      </div>
    </div>
  );
}

function TutorStage({ stage }: { stage: StageState }) {
  const [mode, setMode] = useState<ThreadMode>('socratic');
  const session = THREAD_TUTOR_SESSIONS.find((s) => s.id === mode) ?? THREAD_TUTOR_SESSIONS[0];
  // Keyed by mode: picking another starts that session from its opening.
  return <Session key={session.id} session={session} topic={THREAD_TOPIC} stage={stage} onMode={setMode} />;
}

export interface ThreadTutorProps {
  /** The frame's reserved minimum (ProductFrame `reserve`, size grow). */
  reserve: string;
  className?: string;
}

export function ThreadTutor({ reserve, className }: ThreadTutorProps) {
  return (
    <ProductFrame
      name="Tutor"
      summary={`A replay of a recorded tutor session on ${THREAD_TOPIC.topic}, in Socratic, Expository or Teach-back mode.`}
      role="operable"
      touch="interactive"
      size="grow"
      reserve={reserve}
      className={className}
      innerClassName={NARROW}
      testid="landing-tutor-frame"
    >
      {(stage) => <TutorStage stage={stage} />}
    </ProductFrame>
  );
}
