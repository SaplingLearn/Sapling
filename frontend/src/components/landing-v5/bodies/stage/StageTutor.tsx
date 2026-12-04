'use client';

/**
 * The tutor at Ask: the app's own chat panel (components/chat/ChatPanel)
 * under the Tutor screen's own mode row (screens/learn/TutorModeRow),
 * replaying a recorded session on the thread concept (lib/landing/bodies/
 * stage/sessions: the kit's, the Expository one a question longer, so the
 * pinned frame's log is full) with everything but the tutor's last reply
 * already said;
 * that reply plays once, fast (./useLastReply). It opens on Expository,
 * whose last reply draws on the student's own Lecture 9 notes, so the
 * panel's status line shows the search the real tutor shows before it
 * answers. It says it is a recording, in its title row at every width and in
 * the switched-off composer: a scripted reply to whatever a visitor typed
 * would be a lie about the tutor.
 *
 *   - `fill="frame"` (the pinned stage, a box of fixed size): the panel
 *     fills it, its log scrolling as the app's does, the talk sitting on
 *     the composer as a chat's does (any room left is above it).
 *   - `fill="grow"` (the stacked page): the finished session, unseen, holds
 *     the panel's final height under it, so nothing below moves as the
 *     reply arrives.
 *   - "Show all" while playing, "Replay" after; any other click or key in
 *     the panel jumps to the end. Switching mode plays that mode's session
 *     from its opening.
 */
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { TutorModeRow } from '@/components/screens/learn/TutorModeRow';
import { STAGE_SESSIONS } from '@/lib/landing/bodies/stage/sessions';
import { THREAD_TOPIC, type ThreadMode, type ThreadSession } from '@/lib/landing/threadSessions';
import { cn } from '@/lib/cn';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { useLastReply } from './useLastReply';

const ignore = () => {};
const COMPOSER_NOTE = 'A recorded session, replayed';
export const FIRST_MODE: ThreadMode = 'expository';

export const TUTOR_SUMMARY = `A replay of a recorded tutor session on ${THREAD_TOPIC.topic}, in Expository, Socratic or Teach-back mode; in Expository the tutor searches the student's notes before it answers.`;

/** The panel's gutters and bubbles in a frame narrower than the Tutor
 *  screen (a container query, as the kit's TutorFrame does). */
const NARROW =
  '@container @max-[520px]:[&_[role=log]]:px-3 @max-[520px]:[&_[role=log]>div]:max-w-full @max-[520px]:[&_[role=log]>div.self-end]:max-w-[90%]';
/** The tutor's bubbles a little wider than the Tutor screen's (the frame is
 *  narrower than it), lines balanced, and inline maths never broken in the
 *  middle of an expression. */
const READABLE = '[&_[role=log]>div.self-start]:max-w-[94%] [&_[role=log]_p]:text-pretty [&_.katex]:whitespace-nowrap';
/** The replay control's box (its stand-in in the unseen copy too: on a
 *  touch screen it is 44 px tall, and the header with it). With a pointer
 *  its target reaches past the word (an overlay, so the row keeps its
 *  height). */
const CONTROL =
  "relative rounded-md px-1 text-sm font-semibold after:absolute after:inset-x-[-10px] after:inset-y-[-12px] after:content-[''] [@media(pointer:coarse)]:min-h-11";
/** In a short pinned frame, the log's air a step tighter. */
const SHORT = '[@media(max-height:860px)]:[&_[role=log]]:gap-3 [@media(max-height:860px)]:[&_[role=log]]:py-4';
/** In the frame, the talk sits on the composer (a margin, not
 *  justify-content, so a log that overflows still scrolls to its top). */
const ON_COMPOSER = '[&_[role=log]>:first-child]:mt-auto';
/** Where the box is short (a short pinned frame; a phone, where the panel
 *  takes its own height and would run past a screen), the Expository
 *  session, a question longer than the others, opens on its second
 *  exchange ("So a diagonal matrix…"), a whole bubble, rather than its
 *  first cut by the frame's top. */
const TRIM: Record<TutorFill, string> = {
  frame: '[@media(max-height:860px)]:[&_[role=log]>:nth-child(-n+2)]:hidden [@media(max-height:860px)]:[&_[role=log]>:nth-child(3)]:mt-auto',
  grow: 'max-sm:[&_[role=log]>:nth-child(-n+2)]:hidden',
};

function Header({ mode, onMode, control }: { mode: ThreadMode; onMode?: (m: ThreadMode) => void; control: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 bg-bg-panel px-8 pb-1 pt-3.5 max-sm:px-5">
        <span className="h-serif text-[22px] text-text">{THREAD_TOPIC.topic}</span>
        <span className="text-sm text-text-dim">{THREAD_TOPIC.course}</span>
        <span className="ml-auto flex items-baseline gap-3">
          <span className="text-sm text-text-dim" data-testid={onMode ? 'landing-stage-recorded' : undefined}>Recorded session</span>
          {control}
        </span>
      </div>
      <TutorModeRow
        mode={mode}
        onMode={onMode ?? ignore}
        disabled={!onMode}
        className="bg-bg-panel max-sm:px-5"
        buttonClassName="cursor-pointer disabled:cursor-default [@media(pointer:coarse)]:min-h-11"
        testidPrefix={onMode ? 'landing-stage-mode-' : undefined}
      />
    </>
  );
}

export type TutorFill = 'frame' | 'grow';

interface SessionProps {
  session: ThreadSession;
  run: boolean;
  finished: boolean;
  fill: TutorFill;
  onMode: (m: ThreadMode) => void;
}

function Session({ session, run, finished, fill, onMode }: SessionProps) {
  const { messages, streaming, status, done, finish, restart } = useLastReply(session.turns, { run, finished });
  // Reduced motion: the session whole, with nothing to replay.
  const still = usePrefersReducedMotion();
  // Any click or key in the panel, other than on the replay's own control,
  // hands the session over: the end, at once.
  const takeOver = (e: PointerEvent | KeyboardEvent) => {
    if (!done && !(e.target instanceof Element && e.target.closest('[data-replay-control]'))) finish();
  };
  const control = still ? null : (
    // One button whose word changes (Show all, then Replay): focus on it
    // survives the reply finishing.
    <button
      type="button"
      data-replay-control
      data-testid="landing-stage-replay"
      onClick={done ? restart : finish}
      className={cn(CONTROL, 'cursor-pointer border-0 bg-transparent text-brand-forest underline underline-offset-4')}
    >
      {done ? 'Replay' : 'Show all'}
    </button>
  );
  const panel = (
    <ChatPanel
      messages={messages}
      streamingText={streaming}
      streamingStatus={status}
      onSend={ignore}
      disabled
      placeholder={COMPOSER_NOTE}
      header={<Header mode={session.id} onMode={onMode} control={control} />}
    />
  );
  const all = session.turns.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));
  return (
    <div
      className={cn('min-h-0 flex-1', fill === 'frame' ? 'flex flex-col' : 'grid [&>*]:[grid-area:1/1]', session.id === 'expository' && TRIM[fill])}
      data-testid="landing-stage-tutor-panel"
      onPointerDownCapture={takeOver}
      onKeyDownCapture={takeOver}
    >
      {fill === 'grow' && (
        // The finished session, unseen: it holds the panel's final height
        // (its control as wide and tall as the live one at its longest, so
        // a header that wraps while the reply plays is held too).
        <div aria-hidden inert className="invisible">
          <ChatPanel messages={all} onSend={ignore} disabled placeholder={COMPOSER_NOTE} header={<Header mode={session.id} control={<span className={cn(CONTROL, 'inline-block')}>Show all</span>} />} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{panel}</div>
    </div>
  );
}

/** `run`: play the last reply now. `finished`: show the session whole. */
export function StageTutor({ run, finished, fill = 'frame' }: { run: boolean; finished: boolean; fill?: TutorFill }) {
  const [mode, setMode] = useState<ThreadMode>(FIRST_MODE);
  const session = STAGE_SESSIONS.find((s) => s.id === mode) ?? STAGE_SESSIONS[0];
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', READABLE, NARROW, fill === 'frame' && [SHORT, ON_COMPOSER])}>
      {/* Keyed by mode: another mode plays its session from its opening. */}
      <Session key={session.id} session={session} run={run} finished={finished} fill={fill} onMode={setMode} />
    </div>
  );
}
