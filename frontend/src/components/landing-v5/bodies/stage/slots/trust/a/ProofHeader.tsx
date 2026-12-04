'use client';

/**
 * The proof's header, laid out as the Tutor screen lays out a session
 * (components/screens/Learn.tsx ChatColumn): the topic and course with the
 * Class intel switch (chat/SharedContextToggle) beside them, then the mode
 * row (screens/learn/TutorModeRow) with the AI disclaimer chip (chat/
 * AIDisclaimerChip) at its end. All three are the app's own components. The
 * switch starts on, its real default (`useSharedContext` and
 * user_settings.share_class_context both default to true), and flips here
 * only: nothing is saved.
 *
 * "Replay of a sample session" and its control (./ReplayControl) end the
 * title row, which stays one row in every replay state. In a narrow frame
 * (under 520 px) the header is two rows: the title with the switch, then
 * "Sample replay", its control and the disclaimer chip; the mode row, which
 * is switched off (the example is a Socratic session, the app's default
 * mode), is left out there, so the conversation starts higher.
 */
import type { ReactNode } from 'react';
import { AIDisclaimerChip } from '@/components/chat/AIDisclaimerChip';
import { SharedContextToggle } from '@/components/chat/SharedContextToggle';
import { TutorModeRow } from '@/components/screens/learn/TutorModeRow';
import { cn } from '@/lib/cn';
import { EXCHANGE_TOPIC, REPLAY_NOTE, REPLAY_NOTE_SHORT } from '@/lib/landing/slots/trust-a/guardrails';

const ignore = () => {};
/** A 44 px target around a pill button, unseen, so a touch reaches it
 *  without the pill growing (as ./ReplayControl). */
const TARGET_44 = "[&_button]:relative [&_button]:after:absolute [&_button]:after:-inset-2 [&_button]:after:content-['']";

export interface ProofHeaderProps {
  shared: boolean;
  onShared: (v: boolean) => void;
  control: ReactNode;
}

function Chip({ className }: { className?: string }) {
  return (
    <span data-ai-chip className={cn(TARGET_44, 'whitespace-nowrap', className)}>
      <AIDisclaimerChip />
    </span>
  );
}

export function ProofHeader({ shared, onShared, control }: ProofHeaderProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 bg-bg-panel px-8 pb-1.5 pt-3.5 @max-[520px]:border-b @max-[520px]:border-b-border @max-[520px]:px-5 @max-[520px]:pb-2.5">
        <span className="flex items-baseline gap-3">
          <span className="h-serif text-2xl text-text">{EXCHANGE_TOPIC.topic}</span>
          <span className="text-sm text-text-dim">{EXCHANGE_TOPIC.course}</span>
        </span>
        <span data-testid="guardrails-class-intel" className={cn(TARGET_44, '@max-[520px]:ml-auto')}>
          <SharedContextToggle enabled={shared} onChange={onShared} />
        </span>
        <span className="ml-auto flex items-center gap-2.5 @max-[520px]:ml-0 @max-[520px]:w-full @max-[520px]:flex-wrap @max-[520px]:gap-y-1.5">
          <span className="whitespace-nowrap text-sm text-text-dim" data-testid="guardrails-replayed">
            <span className="@max-[520px]:hidden">{REPLAY_NOTE}</span>
            <span className="hidden @max-[520px]:inline">{REPLAY_NOTE_SHORT}</span>
          </span>
          {control}
          <Chip className="ml-auto hidden @max-[520px]:inline-flex" />
        </span>
      </div>
      <TutorModeRow
        mode="socratic"
        onMode={ignore}
        disabled
        className="items-center bg-bg-panel @max-[520px]:hidden"
        buttonClassName="disabled:cursor-default"
      >
        <Chip />
      </TutorModeRow>
    </>
  );
}
