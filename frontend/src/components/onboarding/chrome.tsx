"use client";

/**
 * Everything onboarding draws around the current screen: the exits, the
 * action row, the chapter progress, the key hints, the intro and outro
 * moments and the hand-off into the app with its status line.
 */
import React from "react";
import { SAPLING_WORDMARK_SRC } from "@/components/SaplingWordmark";
import { Button } from "@/components/ui";
import { CHAPTERS, SCREENS, chaptersOf } from "./flow";
import { cn } from "@/lib/cn";

const fade = (on: boolean): React.CSSProperties => ({ opacity: on ? 1 : 0 });

/** Sign out, in the corner on every screen and at every width. On a phone it
 * keeps a finger's height (44px) without looking any larger. */
export function TopBar({ active, onSignOut }: { active: boolean; onSignOut: () => void }) {
  return (
    <div className="ob-topbar" style={fade(active)} aria-hidden={!active} inert={!active}>
      <Button
        data-testid="onboarding-sign-out"
        size="sm"
        className="max-[720px]:relative max-[720px]:after:absolute max-[720px]:after:-inset-y-2.5 max-[720px]:after:-inset-x-1 max-[720px]:after:content-['']"
        onClick={onSignOut}
      >
        Sign out
      </Button>
    </div>
  );
}

/** A secondary action on a phone: a real 48px button, not a line of text. */
const THUMB = "h-12 justify-center px-5 text-base";

/** The phone's action bar: Back beside a wide Next, in the thumb's reach at
 * the foot of the screen, and Skip (Connect only) as a line over them. In
 * this order in the markup too, so focus moves as the eye does. */
function ThumbActions({ label, canNext, canBack, onNext, onBack, onSkip, focus }: ActionProps & { focus: FocusHandlers }) {
  return (
    <div className="ob-actions flex flex-col gap-1 pt-3" {...focus}>
      {onSkip && (
        <Button data-testid="onboarding-skip" variant="link" className="h-11 self-center text-base [text-shadow:var(--ob-halo)]" onClick={onSkip}>
          Skip for now
        </Button>
      )}
      <div className="flex gap-2.5">
        {canBack && (
          <Button data-testid="onboarding-back" className={cn(THUMB, "flex-none bg-bg-panel")} onClick={onBack}>
            Back
          </Button>
        )}
        <Button
          data-testid="onboarding-continue"
          variant="primary"
          className={cn(THUMB, "min-w-0 flex-1 shadow-sm")}
          disabled={!canNext}
          onClick={onNext}
        >
          {label}
        </Button>
      </div>
    </div>
  );
}

interface FocusHandlers {
  onFocus: (e: React.FocusEvent<HTMLElement>) => void;
  onBlur: (e: React.FocusEvent<HTMLElement>) => void;
}

/**
 * Crossing the phone breakpoint swaps one action row for the other, and the
 * focused button goes with the old one. This remembers which action had focus
 * (by its testid) and gives it to the same action in the new row, but only
 * when focus fell to the page: a field being typed in keeps it.
 */
function useActionFocus(compact: boolean): FocusHandlers {
  const last = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    const id = last.current;
    if (!id) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.querySelector<HTMLElement>(`.ob-actions [data-testid="${id}"]`)?.focus();
  }, [compact]);
  return {
    onFocus: e => {
      last.current = e.target.dataset.testid ?? null;
    },
    onBlur: e => {
      if (e.relatedTarget) {
        last.current = null;
        return;
      }
      // Focus left for the page: forget the action, unless it left because
      // its row was taken away (then it is gone from the document).
      const target = e.target;
      queueMicrotask(() => {
        if (target.isConnected) last.current = null;
      });
    },
  };
}

interface ActionProps {
  label: string;
  canNext: boolean;
  canBack: boolean;
  onNext: () => void;
  onBack: () => void;
  /** Only on the Connect screen: finish without connecting anything. */
  onSkip?: () => void;
}

/** Next (or Finish), and under it Back and, on the last screen, Skip. Back is
 * a real button at every width: the Esc hint beside the progress strip is a
 * desktop extra and is hidden on phones, which get the thumb row instead. */
export function Actions({ compact = false, ...props }: ActionProps & { compact?: boolean }) {
  const focus = useActionFocus(compact);
  if (compact) return <ThumbActions {...props} focus={focus} />;
  const { label, canNext, canBack, onNext, onBack, onSkip } = props;
  return (
    <div className="ob-actions flex flex-col items-center gap-2.5 pt-4.5" {...focus}>
      <Button
        data-testid="onboarding-continue"
        variant="primary"
        size="lg"
        className="w-full max-w-75 justify-center py-3 shadow-sm"
        disabled={!canNext}
        onClick={onNext}
      >
        {label}
      </Button>
      <div className="flex min-h-5.5 flex-wrap justify-center gap-x-5 gap-y-1">
        {canBack && (
          <Button data-testid="onboarding-back" variant="link" className="text-base [text-shadow:var(--ob-halo)]" onClick={onBack}>
            Back
          </Button>
        )}
        {onSkip && (
          <Button data-testid="onboarding-skip" variant="link" className="text-base [text-shadow:var(--ob-halo)]" onClick={onSkip}>
            Skip for now
          </Button>
        )}
      </div>
    </div>
  );
}

const STEP_PILL = "h-1.5 overflow-hidden rounded-full bg-border-strong [transition:width_500ms_var(--ease-out)]";
const STEP_FILL = "h-full rounded-full bg-accent [transition:width_500ms_var(--ease-out)]";

/**
 * Where the student is, in the header between the mark and Sign out: a pill a
 * chapter (finished ones filled, the current one wider and filling as its
 * screens go by) over the chapter's name and number. What is drawn is hidden
 * from a screen reader, which is told "Step n of 7: name" instead. The
 * chapters, and so the count, are the flow's (flow.ts chaptersOf): the guided
 * flow has one fewer.
 */
export function Progress({ active, screen, done, guided = false }: {
  active: boolean;
  screen: number;
  done: number[];
  /** The guided flow (flag `guided_onboarding`). */
  guided?: boolean;
}) {
  const chapters = chaptersOf(guided);
  const current = SCREENS[screen].ch;
  const step = chapters.indexOf(current) + 1;
  return (
    <div className="ob-progress flex flex-col items-center gap-2" style={fade(active)} aria-hidden={!active}>
      <p className="sr-only" data-testid="onboarding-step">
        Step {step} of {chapters.length}: {CHAPTERS[current]}
      </p>
      {/* On a phone the strip spans the width under the header row (onboarding.css). */}
      <div className="flex items-center gap-1.5 max-[720px]:w-full">
        {chapters.map(ch => {
          const total = SCREENS.filter(s => s.ch === ch).length;
          const pos = SCREENS.slice(0, screen + 1).filter(s => s.ch === ch).length;
          const isCurrent = current === ch;
          const isDone = done.includes(ch);
          const fill = isCurrent ? Math.max(8, ((pos - 0.5) / total) * 100) : isDone ? 100 : 0;
          return (
            <div
              key={CHAPTERS[ch]}
              className={cn(
                STEP_PILL,
                isCurrent ? "w-10 max-[720px]:flex-[2]" : "w-5 max-[720px]:flex-1",
                "max-[720px]:w-auto",
              )}
              aria-current={isCurrent ? "step" : undefined}
              aria-hidden="true"
            >
              <div className={STEP_FILL} style={{ width: `${fill}%` }} />
            </div>
          );
        })}
      </div>
      <p className="m-0 whitespace-nowrap text-sm leading-none text-text-muted [text-shadow:var(--ob-halo)]" aria-hidden="true">
        <span className="font-medium text-text">{CHAPTERS[current]}</span> · {step} of {chapters.length}
      </p>
    </div>
  );
}

const KEY_HINT = "flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-sm leading-none text-text-muted hover:text-text";
/** The app's key cap (SearchField's shortcut, the Gradescope steps): flat. */
const KEY_CAP = "rounded-xs border border-border bg-bg-subtle px-1.5 py-0.5 font-sans text-xs font-medium leading-none text-text-muted";

/** The Enter / Esc hints, a footnote in the corner opposite the progress
 * strip, clickable with a mouse on wide screens. The real Next and Back
 * buttons are in the action row, so these stay out of the tab order and the
 * accessibility tree. */
export function KeyHints({ active, onNext, onBack }: { active: boolean; onNext: () => void; onBack: () => void }) {
  return (
    <div className="ob-keys" style={fade(active)} aria-hidden="true" inert={!active}>
      <button type="button" data-testid="onboarding-next-key" className={KEY_HINT} onClick={onNext} tabIndex={-1}>
        <kbd className={KEY_CAP}>Enter</kbd>Next
      </button>
      <button type="button" data-testid="onboarding-back-key" className={KEY_HINT} onClick={onBack} tabIndex={-1}>
        <kbd className={KEY_CAP}>Esc</kbd>Back
      </button>
    </div>
  );
}

/** "Let's Learn About You...": decorative, the first screen's heading takes
 * focus when it arrives. */
export function IntroMoment({ shown, started }: { shown: boolean; started: boolean }) {
  if (!started) return null;
  return (
    <div className="ob-moment ob-moment--intro" style={fade(shown)} aria-hidden="true">
      <p className="ob-intro-text">Let&apos;s Learn About You...</p>
    </div>
  );
}

/** "Welcome to Sapling". The live region is on the page from the start and
 * filled when the outro begins, so it is read out. */
export function OutroMoment({ shown, complete }: { shown: boolean; complete: boolean }) {
  return (
    <div className="ob-moment ob-moment--outro" style={fade(shown)} aria-live="polite">
      {complete && (
        <>
          <p className="ob-welcome">
            <span>Welcome to</span>
            <img src={SAPLING_WORDMARK_SRC} alt="Sapling" />
          </p>
        </>
      )}
    </div>
  );
}

/** The hand-off into the app: the page colour over everything. While it
 * waits on the save it says so. */
export function Whiteout({ on, settingUp }: { on: boolean; settingUp: boolean }) {
  return (
    <div className={cn("ob-whiteout", on ? "opacity-100" : "opacity-0", on ? "pointer-events-auto" : "pointer-events-none")}>
      <p className="m-0 text-lg font-medium text-text-dim" role="status" data-testid="onboarding-setting-up">
        {on && settingUp ? "Setting up…" : ""}
      </p>
    </div>
  );
}
