'use client';

/**
 * The tutor at Ask: the app's own chat panel (components/chat/ChatPanel)
 * under a title row, replaying a recorded session on the thread concept
 * (lib/landing/bodies/stage/sessions: the kit's Expository one, a question
 * longer, so the pinned frame's log is full) with everything but the
 * tutor's last reply already said; that reply plays once, fast
 * (./useLastReply). It draws on the student's own Lecture 9 notes, so the
 * reply's activity trail shows the search the real tutor shows before it
 * answers. It says it is a recording, in its title row at every width and
 * in the switched-off composer: a scripted reply to whatever a visitor
 * typed would be a lie about the tutor.
 *
 *   - `fill="frame"` (the pinned stage, a box of fixed size): the panel
 *     fills it, its log scrolling as the app's does, the talk sitting on
 *     the composer as a chat's does (any room left is above it).
 *   - `fill="grow"` (the stacked page): the finished session, unseen, holds
 *     the panel's final height under it, so nothing below moves as the
 *     reply arrives.
 *   - "Show all" while playing, "Replay" after; any other click or key in
 *     the panel jumps to the end.
 *
 * The panel's markup the classes below read: the log ([role=log]) holds
 * one column (its first child) of turns, a student's turn `self-end` and
 * the tutor's `self-start`; the composer is the log's next sibling.
 */
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { CHAT_COLUMN, ChatPanel } from '@/components/chat/ChatPanel';
import { STAGE_SESSION } from '@/lib/landing/bodies/stage/sessions';
import { THREAD_TOPIC } from '@/lib/landing/threadSessions';
import { cn } from '@/lib/cn';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';
import { useLastReply } from './useLastReply';

const ignore = () => {};
const COMPOSER_NOTE = 'A recorded session, replayed';

export const TUTOR_SUMMARY = `A replay of a recorded tutor session on ${THREAD_TOPIC.topic}; the tutor searches the student's notes before it answers.`;

/** The panel's gutter (the app's chat column reads --tutor-gutter): the
 *  title row's, 32 px, narrower in a frame narrower than the Tutor screen
 *  (a container query), and on a phone. */
const GUTTER = '[--tutor-gutter:--spacing(8)] max-sm:[--tutor-gutter:--spacing(5)] @max-[520px]:[--tutor-gutter:--spacing(3)]';
/** In a narrow frame the turns take the column's width, a student's a
 *  little less, so the two sides still read apart. */
const NARROW =
  '@container @max-[520px]:[&_[role=log]>div>div]:max-w-full @max-[520px]:[&_[role=log]>div>div.self-end]:max-w-[90%]';
/** The tutor's turns a little wider than the Tutor screen's (the frame is
 *  narrower than it), lines balanced, and inline maths never broken in the
 *  middle of an expression. */
const READABLE = '[&_[role=log]>div>div.self-start]:max-w-[94%] [&_[role=log]_p]:text-pretty [&_.katex]:whitespace-nowrap';
/** The replay control's box (its stand-in in the unseen copy too: on a
 *  touch screen it is 44 px tall, and the title row with it). With a
 *  pointer its target reaches past the word (an overlay, so the row keeps
 *  its height). */
const CONTROL =
  "relative rounded-md px-1 text-sm font-semibold after:absolute after:inset-x-[-10px] after:inset-y-[-12px] after:content-[''] [@media(pointer:coarse)]:min-h-11";
/** In a short pinned frame, the log's air a step tighter. */
const SHORT = '[@media(max-height:860px)]:[&_[role=log]>div:first-child]:gap-3 [@media(max-height:860px)]:[&_[role=log]>div:first-child]:py-4';
/** In the frame, the talk sits on the composer (a margin, not
 *  justify-content, so a log that overflows still scrolls to its top). */
const ON_COMPOSER = '[&_[role=log]>div:first-child]:mt-auto';
/** Where the box is short (a short pinned frame; a phone, where the panel
 *  takes its own height and would run past a screen), the session opens on
 *  its second exchange ("So a diagonal matrix…"), a whole turn, rather
 *  than its first cut by the frame's top. */
const TRIM: Record<TutorFill, string> = {
  frame: '[@media(max-height:860px)]:[&_[role=log]>div:first-child>:nth-child(-n+2)]:hidden',
  grow: 'max-sm:[&_[role=log]>div:first-child>:nth-child(-n+2)]:hidden',
};

/** The title row: the topic, its course, "Recorded session" and the
 *  replay's control, over a hairline, on the chat's own column. */
function Header({ control, live = false, course = THREAD_TOPIC.course }: { control: ReactNode; live?: boolean; course?: string }) {
  return (
    <div className={cn('flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-border bg-bg-panel pb-2.5 pt-3.5', CHAT_COLUMN)}>
      <span className="h-serif text-[22px] text-text">{THREAD_TOPIC.topic}</span>
      <span className="text-sm text-text-dim">{course}</span>
      <span className="ml-auto flex items-baseline gap-3">
        <span className="text-sm text-text-dim" data-testid={live ? 'landing-stage-recorded' : undefined}>Recorded session</span>
        {control}
      </span>
    </div>
  );
}

export type TutorFill = 'frame' | 'grow';

interface SessionProps {
  run: boolean;
  finished: boolean;
  fill: TutorFill;
  course?: string;
  picture: boolean;
}

function Session({ run, finished, fill, course, picture }: SessionProps) {
  const session = STAGE_SESSION;
  const { messages, streaming, activity, done, finish, restart } = useLastReply(session.turns, { run, finished });
  // Reduced motion: the session whole, with nothing to replay.
  const still = usePrefersReducedMotion();
  // Any click or key in the panel, other than on the replay's own control,
  // hands the session over: the end, at once.
  const takeOver = (e: PointerEvent | KeyboardEvent) => {
    if (!done && !(e.target instanceof Element && e.target.closest('[data-replay-control]'))) finish();
  };
  const control = still || picture ? null : (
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
  const all = session.turns.map((t, i) => ({ id: `turn-${i}`, role: t.role, content: t.text }));
  return (
    <div
      className={cn('min-h-0 flex-1', fill === 'frame' ? 'flex flex-col' : 'grid [&>*]:[grid-area:1/1]', !picture && TRIM[fill])}
      data-testid="landing-stage-tutor-panel"
      onPointerDownCapture={takeOver}
      onKeyDownCapture={takeOver}
    >
      {fill === 'grow' && (
        // The finished session, unseen: it holds the panel's final height
        // (its control as wide and tall as the live one at its longest, so
        // a title row that wraps while the reply plays is held too).
        <div aria-hidden inert className="invisible flex flex-col">
          <Header control={<span className={cn(CONTROL, 'inline-block')}>Show all</span>} />
          <ChatPanel messages={all} onSend={ignore} disabled placeholder={COMPOSER_NOTE} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        <Header control={control} live={!picture} course={course} />
        <div className="flex min-h-0 flex-1 flex-col">
          <ChatPanel messages={messages} streamingText={streaming} streamingActivity={activity} onSend={ignore} disabled placeholder={COMPOSER_NOTE} />
        </div>
      </div>
    </div>
  );
}

/** `run`: play the last reply now. `finished`: show the session whole.
 *  `course`: the course the title row names (the page's MA 242, unless the
 *  panel is shown on another sample student's course). `picture`: the panel
 *  as part of a recording of the app (reel/DashboardRecording), which plays
 *  it itself: no replay control. */
export function StageTutor({
  run,
  finished,
  fill = 'frame',
  course,
  picture = false,
}: {
  run: boolean;
  finished: boolean;
  fill?: TutorFill;
  course?: string;
  picture?: boolean;
}) {
  return (
    <div className={cn('flex min-h-0 flex-1 flex-col', GUTTER, READABLE, NARROW, fill === 'frame' && [!picture && SHORT, ON_COMPOSER])}>
      <Session run={run} finished={finished} fill={fill} course={course} picture={picture} />
    </div>
  );
}
