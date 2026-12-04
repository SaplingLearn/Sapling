'use client';

/**
 * The tutor, live: the app's own chat panel (components/chat/ChatPanel, the
 * one the Tutor screen mounts) under the screen's own mode row, replaying a
 * real exchange in whichever of the tutor's three modes is picked. The
 * student's lines arrive, the tutor "thinks" and its answer streams in word
 * by word, through the panel's own streaming bubble, exactly as a session
 * does. The composer is the real one, switched off: this is a replay, and a
 * scripted reply to whatever a visitor typed would be a lie about the tutor.
 */
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';
import { FadeIn } from '@/components/landing/anim';
import { useReplay } from '@/lib/landing/replay';
import { SAMPLE_SESSIONS, SAMPLE_TOPIC, type SampleMode } from '@/lib/landing/sampleCourse';
import { cn } from '@/lib/cn';
import { useNearby } from './motion';
import { Copy, SECTION_Y, WRAP } from './parts';

// The panel (and the markdown stack its bubbles load) is fetched when the
// reader nears the section, never for the hero.
const ChatPanel = dynamic(
  () => import('@/components/chat/ChatPanel').then((m) => m.ChatPanel),
  { ssr: false, loading: () => null },
);

// The replay itself lives beside the fixtures (lib/landing/replay); it is
// re-exported here for the stack's tests.
export { useReplay } from '@/lib/landing/replay';

const ignore = () => {};

/** One mode's session in the panel. Keyed by mode, so picking another starts
 *  that one from its first line. */
function Session({ mode, run, onMode }: { mode: SampleMode; run: boolean; onMode: (m: SampleMode) => void }) {
  const session = SAMPLE_SESSIONS.find((s) => s.id === mode) ?? SAMPLE_SESSIONS[0];
  const { messages, streaming } = useReplay(run, session.turns);
  return (
    <ChatPanel
      messages={messages}
      streamingText={streaming}
      onSend={ignore}
      disabled
      placeholder="Ask or respond…"
      header={
        <>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 bg-bg-panel px-8 pb-1 pt-3.5">
            <span className="h-serif text-[22px] text-text">{SAMPLE_TOPIC.topic}</span>
            <span className="text-sm text-text-dim">{SAMPLE_TOPIC.course}</span>
          </div>
          {/* The Tutor screen's mode row, class for class (screens/Learn). */}
          <div role="group" aria-label="Tutor mode" className="flex flex-wrap gap-1.5 border-b border-b-border bg-bg-panel px-8 py-2.5">
            {SAMPLE_SESSIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={mode === s.id}
                data-testid={`landing-tutor-mode-${s.id}`}
                onClick={() => onMode(s.id)}
                className={cn('cursor-pointer rounded-[var(--r-full)] px-3.5 py-1.5 text-sm font-medium', mode === s.id ? 'border border-accent bg-accent text-accent-fg' : 'border border-border bg-bg-subtle text-text-dim')}
              >
                {s.name}
              </button>
            ))}
          </div>
        </>
      }
    />
  );
}

export function TutorMoment() {
  const panelRef = useRef<HTMLDivElement>(null);
  const near = useNearby(panelRef);
  // The replay waits until a good part of the panel is on screen.
  const onScreen = useNearby(panelRef, '-30% 0px');
  const [mode, setMode] = useState<SampleMode>('socratic');

  return (
    <section id="tutor" className={cn('relative z-1', SECTION_Y)}>
      <div className={cn(WRAP, 'grid items-center gap-x-16 gap-y-10 lg:grid-cols-[5fr_7fr]')}>
        <Copy label="Tutor" lead="Three ways to learn this." accent="Your pick.">
          It asks, it explains, or it listens while you teach. It never hands over the answer.
        </Copy>

        <FadeIn delay={120}>
          <div
            ref={panelRef}
            data-testid="landing-tutor"
            className="h-[clamp(560px,_70svh,_660px)] overflow-hidden rounded-xl border border-border bg-bg shadow-sm"
          >
            {near && <Session key={mode} mode={mode} run={onScreen} onMode={setMode} />}
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
