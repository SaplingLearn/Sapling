'use client';

/**
 * The tutor, as a replay: the app's own chat panel (components/chat/
 * ChatPanel, the one the Tutor screen mounts) under the Tutor screen's own
 * mode row (screens/learn/TutorModeRow), replaying a recorded session on the
 * thread concept in whichever of the three modes is picked (lib/landing/
 * threadSessions). It says so in words, "Recorded session" in the panel's
 * title row at every width, and in the switched-off composer: a scripted
 * reply to whatever a visitor typed would be a lie about the tutor.
 *
 *   - All but the last exchange is already there on arrival (each session's
 *     `opening`, or `from`): a reader meets a conversation, and the panel is
 *     never a third empty while the rest plays.
 *   - The last exchange plays once, only while the frame is half in view.
 *     Leave mid-way and it is finished when you come back; `finished` opens
 *     (or turns) it finished. "Show all" stops it at the end; "Replay" plays
 *     it again. Any other click or key in the panel jumps to the end.
 *   - The finished session's height is measured once per width, from an
 *     unseen copy that is in the page only while it is measured, and held
 *     as the panel's minimum, so nothing shifts as lines land.
 *   - On a narrow frame the panel's gutters close up and the bubbles widen
 *     (a container query), about 40 characters a line on a phone.
 *   - Reduced motion: the whole session, at once.
 */
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ChatMsg } from '@/components/chat/ChatPanel';
import { TutorModeRow } from '@/components/screens/learn/TutorModeRow';
import { useReplay } from '@/lib/landing/replay';
import { THREAD_SESSIONS, THREAD_TOPIC, type ThreadMode, type ThreadSession } from '@/lib/landing/threadSessions';
import { ProductFrame } from './ProductFrame';
import type { StageState } from './types';
import { useFinishedHeight } from './useFinishedHeight';

// The panel (and the markdown stack its bubbles load) is its own chunk,
// fetched when the frame first comes within a screen.
const ChatPanel = dynamic(() => import('@/components/chat/ChatPanel').then((m) => m.ChatPanel), {
  ssr: false,
  loading: () => null,
});

const ignore = () => {};
const COMPOSER_NOTE = 'A recorded session, replayed';
/** The panel's gutters and bubbles on a narrow frame. */
const NARROW = '@container @max-[520px]:[&_[role=log]]:px-3 @max-[520px]:[&_[role=log]>div]:max-w-full @max-[520px]:[&_[role=log]>div.self-end]:max-w-[90%]';

export interface TutorFrameProps {
  /** The sessions, one per mode (default: the thread's three). */
  sessions?: readonly ThreadSession[];
  /** The panel's title row (default: Eigenvalues, MA 242). */
  topic?: { topic: string; course: string };
  /** The mode shown first (default Socratic). */
  mode?: ThreadMode;
  /** Turns already said on arrival, for every session (default: each
   *  session's own `opening`, all but its last exchange). */
  from?: number;
  /** Show the session finished: at once if true on arrival, and the moment
   *  it turns true (a step entered late, or scrolled past). */
  finished?: boolean;
  /** The frame's reserved minimum (ProductFrame `reserve`, with size grow). */
  reserve?: string;
  className?: string;
}

function Header({ topic, mode, onMode, control }: {
  topic: { topic: string; course: string };
  mode: ThreadMode;
  onMode?: (m: ThreadMode) => void;
  control: ReactNode;
}) {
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

function Session({ session, topic, stage, from, finished, onMode }: {
  session: ThreadSession;
  topic: { topic: string; course: string };
  stage: StageState;
  from: number;
  finished: boolean;
  onMode: (m: ThreadMode) => void;
}) {
  const still = stage === 'static';
  const { messages, streaming, done, finish, restart } = useReplay(stage === 'visible', session.turns, from, { finished: finished || still });
  const all: ChatMsg[] = session.turns.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));
  const { boxRef, ghostRef, measuring, minHeight } = useFinishedHeight<HTMLDivElement>();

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
    <button
      key={done ? 'replay' : 'show-all'}
      type="button"
      data-replay-control
      data-testid="landing-tutor-replay"
      onClick={done ? restart : finish}
      className="cursor-pointer rounded-md border-0 bg-transparent px-1 text-sm font-semibold text-brand-forest underline underline-offset-4 [@media(pointer:coarse)]:min-h-11"
    >
      {done ? 'Replay' : 'Show all'}
    </button>
  );

  return (
    <div ref={boxRef} className="relative flex flex-1 flex-col" onPointerDownCapture={takeOver} onKeyDownCapture={takeOver}>
      {/* The finished session, unseen, in the page only while it is being
          measured: its height becomes the live panel's minimum. */}
      {measuring && (
        <div ref={ghostRef} aria-hidden inert className="invisible absolute inset-x-0 top-0">
          <ChatPanel messages={all} onSend={ignore} disabled placeholder={COMPOSER_NOTE} header={<Header topic={topic} mode={session.id} control={null} />} />
        </div>
      )}
      <div className="flex flex-1 flex-col" style={minHeight ? { minHeight } : undefined}>
        <ChatPanel
          messages={messages}
          streamingText={streaming}
          onSend={ignore}
          disabled
          placeholder={COMPOSER_NOTE}
          header={<Header topic={topic} mode={session.id} onMode={onMode} control={control} />}
        />
      </div>
    </div>
  );
}

function TutorStage({ stage, sessions, topic, first, from, finished }: {
  stage: StageState;
  sessions: readonly ThreadSession[];
  topic: { topic: string; course: string };
  first: ThreadMode;
  from?: number;
  finished: boolean;
}) {
  const [mode, setMode] = useState<ThreadMode>(first);
  const session = sessions.find((s) => s.id === mode) ?? sessions[0];
  // Keyed by mode: picking another starts that session from its opening.
  return (
    <Session key={session.id} session={session} topic={topic} stage={stage} from={from ?? session.opening} finished={finished} onMode={setMode} />
  );
}

export function TutorFrame({
  sessions = THREAD_SESSIONS,
  topic = THREAD_TOPIC,
  mode = 'socratic',
  from,
  finished = false,
  reserve = 'min-h-[clamp(480px,_60svh,_580px)]',
  className,
}: TutorFrameProps) {
  return (
    <ProductFrame
      name="Tutor"
      summary={`A replay of a recorded tutor session on ${topic.topic}, in Socratic, Expository or Teach-back mode.`}
      role="operable"
      touch="interactive"
      size="grow"
      reserve={reserve}
      className={className}
      innerClassName={NARROW}
      testid="landing-tutor-frame"
    >
      {(stage) => <TutorStage stage={stage} sessions={sessions} topic={topic} first={mode} from={from} finished={finished} />}
    </ProductFrame>
  );
}
