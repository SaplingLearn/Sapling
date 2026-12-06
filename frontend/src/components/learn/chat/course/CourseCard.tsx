"use client";
// The course page's cards (design Chat.dc.html, Course page): a panel card with
// a small label (and an optional link-button on its right), and its rows, each
// a name, an optional second line and a muted note on the right, ruled between.
import React from "react";

// The page's rules and card outlines are the ink at 25% (owner, 2026-12-03:
// darker than --border's 10% and --border-strong's 18%).
export function CourseCard({ label, labelId, action, children, testId }: {
  label: string;
  labelId: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <section aria-labelledby={labelId} data-testid={testId}
      className="flex flex-col gap-3.5 rounded-lg border border-ink-700/25 bg-bg-panel px-6 py-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 id={labelId} className="m-0 font-sans text-md font-semibold text-text-muted">{label}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** An open section of the page's main column (owner, 2026-12-01: what is
 *  already a list or a grid of cards needs no card around it): a real heading,
 *  an optional action on its right, then the content on the page itself. */
export function CourseSection({ label, labelId, action, children }: {
  label: string;
  labelId: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={labelId} className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={labelId} className="h-serif m-0 text-2xl leading-[1.2]">{label}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The card head's link-button ("Upload", "Set up from syllabus"). */
/** The card head's text action ("All artifacts", "From the syllabus"): a
 *  ui/Button `link` with its own classes, so a <Link> can wear it too. */
export const CARD_LINK = "btn btn--link whitespace-nowrap";

export function CourseRows({ children }: { children: React.ReactNode }) {
  return <ul className="m-0 flex list-none flex-col p-0">{children}</ul>;
}

export function CourseRow({ name, sub, note, onClick, testId }: {
  name: string;
  sub?: string | null;
  note?: string | null;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <li className="group/row border-t border-ink-700/25 first:border-t-0">
      <button type="button" onClick={onClick} data-testid={testId}
        className="-mx-2.5 flex w-[calc(100%+var(--spacing)*5)] cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-2.5 py-[9px] text-left font-sans text-md text-text transition-colors hover:bg-bg-subtle">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="min-w-0 font-medium break-words transition-colors group-hover/row:text-accent">{name}</span>
          {sub && <span className="text-sm text-text-muted">{sub}</span>}
        </span>
        {note && <span className="flex-none text-sm whitespace-nowrap text-text-muted">{note}</span>}
      </button>
    </li>
  );
}

/** A card's empty line (the design's `.x-note`). */
export function CourseNote({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-sm leading-normal text-text-muted">{children}</p>;
}
