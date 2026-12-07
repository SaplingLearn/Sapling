// New plan's small pieces: the page's grid, a numbered step of the form, the
// board's line icons and the tag that rides a card's or a tile's top edge (the
// roadmap's `.tag`: "Next exam", "Needed first").
import React, { useId } from "react";
import { cn } from "@/lib/cn";
import type { PlanTargetKind } from "@/lib/plans/types";
import { SECTION_HINT, SECTION_LABEL } from "../../tutor/sectionLabel";

/** The page's columns, the course page's (`ChatCourse`): the steps, then
 *  "Your plan" beside them once the page is wide enough, else under them. */
export const PAGE_GRID = "grid w-full grid-cols-1 items-start gap-10 @5xl:grid-cols-[minmax(0,1fr)_--spacing(80)] @7xl:grid-cols-[minmax(0,1fr)_--spacing(95)]";

/** One numbered step of the form (1 Studying for, 2 Concepts, 3 Sessions, 4
 *  Anything else?): its number, the Tutor's section label, a quiet hint, the
 *  step's small actions at the row's end, then the step. */
export function PlanField({ step, label, hint, hintTestId, actions, children }: {
  step: number;
  label: string;
  hint?: string;
  hintTestId?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-sap-100 text-sm font-semibold text-sap-700 tabular-nums">
          {step}
        </span>
        <h2 id={id} className={SECTION_LABEL}>{label}</h2>
        {hint && <span className={SECTION_HINT} data-testid={hintTestId}>{hint}</span>}
        {actions && <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-1.5">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

function Line({ size = 14, width = 1.8, children, className }: { size?: number; width?: number; children: React.ReactNode; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" className={cn("shrink-0", className)}>
      {children}
    </svg>
  );
}

export const FlagIcon = ({ className }: { className?: string }) => (
  <Line className={className}><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></Line>
);

const DocIcon = ({ className }: { className?: string }) => (
  <Line className={className}><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /></Line>
);

const GraphIcon = ({ className }: { className?: string }) => (
  <Line size={13} className={className}>
    <circle cx="6" cy="7" r="2.2" /><circle cx="18" cy="7" r="2.2" /><circle cx="12" cy="17" r="2.2" />
    <path d="M7.4 8.8l3.4 6.3M16.6 8.8l-3.4 6.3M8.2 7h7.6" />
  </Line>
);

const ListIcon = ({ className }: { className?: string }) => (
  <Line size={13} className={className}><path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" /></Line>
);

/** A target's icon: a flag for an exam, a page for an assignment, the map for the course, a list for one's own pick. */
export function TargetIcon({ kind, className }: { kind: PlanTargetKind; className?: string }) {
  if (kind === "assignment") return <DocIcon className={className} />;
  if (kind === "course") return <GraphIcon className={className} />;
  if (kind === "custom") return <ListIcon className={className} />;
  return <FlagIcon className={className} />;
}

export const CheckIcon = () => (
  <Line size={10} width={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></Line>
);

/** A small tag on a card's or tile's top edge, ringed in the page colour. */
export function EdgeTag({ tone, children, testId }: { tone: "next" | "needed"; children: React.ReactNode; testId?: string }) {
  return (
    <span data-testid={testId}
      className={cn(
        "pointer-events-none absolute -top-1.75 right-2 inline-flex h-3.75 items-center rounded-full px-1.5 font-sans text-xs font-semibold whitespace-nowrap shadow-[0_0_0_var(--sp-1)_var(--bg)]",
        tone === "next" ? "bg-brand-forest text-text-on-fill" : "bg-warn-soft text-warn",
      )}>
      {children}
    </span>
  );
}
