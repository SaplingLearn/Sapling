'use client';

/**
 * The tour's tutor page: the app's own chat panel (components/chat/
 * ChatPanel) under the Tutor screen's own mode row (screens/learn/
 * TutorModeRow), set to Socratic, showing the kit's recorded Socratic
 * session on Eigenvalues (lib/landing/threadSessions) whole. The loop above
 * replays the Expository one; this is the same tutor in its other voice.
 * Its title row says it is a recording, and the composer is switched off
 * with the same words: a picture of a session, not a tutor to type to.
 */
import { useEffect } from 'react';
import { ChatPanel, type ChatMsg } from '@/components/chat/ChatPanel';
import { TutorModeRow } from '@/components/screens/learn/TutorModeRow';
import { THREAD_SESSIONS, THREAD_TOPIC } from '@/lib/landing/threadSessions';
import { cn } from '@/lib/cn';

const still = () => {};
const RECORDED = 'A recorded session, replayed';

const SESSION = THREAD_SESSIONS.find((s) => s.id === 'socratic') ?? THREAD_SESSIONS[0];
const MESSAGES: ChatMsg[] = SESSION.turns.map((t, i) => ({ id: `tour-turn-${i}`, role: t.role, content: t.text }));

/** The bubbles a little wider than the Tutor screen's in a narrow pane, and
 *  inline maths never broken in the middle of an expression. */
const READABLE =
  '[&_[role=log]_p]:text-pretty [&_.katex]:whitespace-nowrap max-sm:[&_[role=log]]:px-3 max-sm:[&_[role=log]>div]:max-w-full max-sm:[&_[role=log]>div.self-end]:max-w-[90%]';
/** Where the pane is narrow (a phone; a window under 1200 px wide, whose
 *  bubbles wrap to more lines) the log would open on its first bubble cut by
 *  the top edge: there it opens on the tutor's second question instead, a
 *  whole bubble. The talk sits on the composer, as a chat's does. */
const WHOLE_BUBBLES = cn(
  '[&_[role=log]>:first-child]:mt-auto',
  'max-sm:[&_[role=log]>:nth-child(-n+2)]:hidden max-sm:[&_[role=log]>:nth-child(3)]:mt-auto',
  '[@media(max-width:1199px)]:[&_[role=log]>:nth-child(-n+2)]:hidden [@media(max-width:1199px)]:[&_[role=log]>:nth-child(3)]:mt-auto',
);

function Header() {
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 bg-bg-panel px-8 pb-1 pt-3.5 max-sm:px-5">
        <span className="h-serif text-[22px] text-text">{THREAD_TOPIC.topic}</span>
        <span className="text-sm text-text-dim">{THREAD_TOPIC.course}</span>
        <span className="ml-auto text-sm text-text-dim">Recorded session</span>
      </div>
      <TutorModeRow mode={SESSION.id} onMode={still} className="bg-bg-panel max-sm:px-5" />
    </>
  );
}

/** `onReady`: told once the page has mounted (the pane fades it in then). */
export function TutorPage({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  return (
    <div inert aria-hidden className={cn('flex h-full flex-col bg-bg', READABLE, WHOLE_BUBBLES)}>
      <ChatPanel messages={MESSAGES} onSend={still} disabled placeholder={RECORDED} header={<Header />} />
    </div>
  );
}
