'use client';

/**
 * The proof's header, laid out as the Tutor screen lays out a session
 * (components/screens/Learn.tsx ChatColumn): the topic and course, then
 * the session's actions with the Class intel switch (chat/
 * SharedContextToggle) among them; under it the mode row (screens/learn/
 * TutorModeRow) with the AI disclaimer chip (chat/AIDisclaimerChip) at its
 * end. All three are the app's own components. The switch starts on, its
 * real default (`useSharedContext` and user_settings.share_class_context
 * both default to true), and flips here only: nothing is saved.
 *
 * "Replayed example" says what the panel holds at every width; `control`
 * (Show all, then Play again) sits beside it. The mode row is switched off:
 * the example is a Socratic session, the app's default mode.
 */
import type { ReactNode } from 'react';
import { AIDisclaimerChip } from '@/components/chat/AIDisclaimerChip';
import { SharedContextToggle } from '@/components/chat/SharedContextToggle';
import { TutorModeRow } from '@/components/screens/learn/TutorModeRow';
import { EXCHANGE_TOPIC, REPLAY_NOTE } from '@/lib/landing/slots/trust-a/guardrails';

const ignore = () => {};

export interface ProofHeaderProps {
  shared: boolean;
  onShared?: (v: boolean) => void;
  control: ReactNode;
  /** The unseen copy that holds the panel's height: no test ids. */
  ghost?: boolean;
}

export function ProofHeader({ shared, onShared, control, ghost = false }: ProofHeaderProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-bg-panel px-8 pb-1.5 pt-3.5 max-sm:px-5">
        <span className="flex items-baseline gap-3">
          <span className="h-serif text-[22px] text-text">{EXCHANGE_TOPIC.topic}</span>
          <span className="text-sm text-text-dim">{EXCHANGE_TOPIC.course}</span>
        </span>
        <span className="ml-auto flex items-center gap-3">
          <span className="text-sm text-text-dim" data-testid={ghost ? undefined : 'guardrails-replayed'}>
            {REPLAY_NOTE}
          </span>
          {control}
          <span data-testid={ghost ? undefined : 'guardrails-class-intel'} className="[@media(pointer:coarse)]:[&_button]:min-h-11">
            <SharedContextToggle enabled={shared} onChange={onShared ?? ignore} />
          </span>
        </span>
      </div>
      <TutorModeRow
        mode="socratic"
        onMode={ignore}
        disabled
        className="items-center bg-bg-panel max-sm:px-5"
        buttonClassName="disabled:cursor-default"
      >
        <span className="[@media(pointer:coarse)]:[&_button]:min-h-11">
          <AIDisclaimerChip />
        </span>
      </TutorModeRow>
    </>
  );
}
