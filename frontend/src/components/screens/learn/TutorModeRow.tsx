/**
 * The tutor's three modes, and the row of pills the Tutor screen switches
 * them with (above the chat, beside the AI disclaimer and the model toggle,
 * which a host passes as `children`). A row of its own so every surface that
 * shows the tutor shows the same row.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type TutorMode = "socratic" | "expository" | "teachback";

export const TUTOR_MODES: { id: TutorMode; name: string; tip: string }[] = [
  { id: "socratic", name: "Socratic", tip: "Asks guiding questions" },
  { id: "expository", name: "Expository", tip: "Explains directly" },
  { id: "teachback", name: "Teach-back", tip: "You teach, AI listens" },
];

export interface TutorModeRowProps {
  mode: TutorMode;
  onMode: (mode: TutorMode) => void;
  /** The session is over: no mode to switch to. */
  disabled?: boolean;
  /** After the pills, pushed to the row's end. */
  children?: ReactNode;
  className?: string;
  /** Extra classes for each pill (a host's touch size). */
  buttonClassName?: string;
  /** Each pill's test id is `${testidPrefix}${mode}`. */
  testidPrefix?: string;
}

export function TutorModeRow({ mode, onMode, disabled, children, className, buttonClassName, testidPrefix }: TutorModeRowProps) {
  return (
    <div role="group" aria-label="Tutor mode" className={cn("flex gap-1.5 py-2.5 px-8 border-b border-b-border flex-wrap", className)}>
      {TUTOR_MODES.map(m => (
        <button
          key={m.id}
          type="button"
          aria-pressed={mode === m.id}
          data-testid={testidPrefix ? `${testidPrefix}${m.id}` : undefined}
          onClick={() => onMode(m.id)}
          disabled={disabled}
          className={cn("py-1.5 px-3.5 rounded-[var(--r-full)] text-sm font-medium", mode === m.id ? "bg-accent" : "bg-bg-subtle", mode === m.id ? "text-accent-fg" : "text-text-dim", mode === m.id ? "border border-accent" : "border border-border", buttonClassName)}
        >
          {m.name}
        </button>
      ))}
      {children && (
        <>
          <div className="flex-1" />
          {children}
        </>
      )}
    </div>
  );
}
