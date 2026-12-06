"use client";
// A session's one slim bar (boards 3, 11 `.sb-bar`, 52px): on the left a
// breadcrumb, "CS101 › Midterm 2" for a plan session beside its sidebar and
// "CS101 › [Chat] <title>" for a chat (owner, 2026-12-06, reversing 2026-12-05's
// bare bar beside the plan sidebar: the bar was empty on the left). The course
// goes back to the course page; the plan's title is plain text and shrinks
// first. The title is the page's h1, `aria-current="page"`; a plan session's
// ("Session 2 of 4") is for screen readers only beside its sidebar, which
// marks the session (owner, 2026-12-06), so the plan's title is the current
// segment there. The kind's pill (an outlined Chat; an older plan-less
// session has none, nor does a plan session beside its sidebar) leads the
// title. On the right Artifacts n, a divider and Wrap up, or the chat's ⋯ menu.
import React from "react";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import { ChatGlyph, LayersGlyph, PlanGlyph } from "./TutorIcons";

export type SessionKind = "plan" | "chat" | "session";

export type SessionTopBarProps = {
  kind: SessionKind;
  /** The breadcrumb's first segment, "CS 112": back to the course page; null, none. */
  back: { label: string; onClick: () => void } | null;
  /** Plain segments between the course and the title (a plan session: the plan's title). */
  trail?: readonly string[];
  /** The last segment, the page's h1 ("Session 2 of 4", a chat's title). */
  title: string;
  /** The h1 is for screen readers only (a plan session beside its sidebar): the last trail segment is the current one. */
  titleHidden?: boolean;
  /** The kind's pill (false: a plan session beside its sidebar, which says it is one). */
  pill?: boolean;
  /** "Artifacts n": opens and closes the artifacts window beside the session. */
  artifacts?: { count: number; open: boolean; onToggle: () => void };
  /** "Wrap up" ("Wrapping up…" while it runs). */
  wrapUp?: { label: string; disabled: boolean; onClick: () => void };
  /** The chat's ⋯ menu (a `ui/Menu`), or anything else on the right. */
  menu?: React.ReactNode;
  /** Before the back control: the sidebar's Show button while it is hidden. */
  lead?: React.ReactNode;
};

// The bar's actions are bare text, no box (owner, 2026-12-06): the `link`
// button, whose hover is the ink darkening and whose pressed state (Artifacts
// open) is the accent underline.
const BAR_ACTION = "btn btn--link shrink-0 font-medium";

const DIVIDER = <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border-strong" />;
const SEP = <span aria-hidden="true" className="shrink-0 px-1.5 text-text-muted">›</span>;

function KindPill({ kind }: { kind: SessionKind }) {
  if (kind === "session") return null;
  const plan = kind === "plan";
  return (
    <Chip data-testid="tutor-session-kind" data-kind={kind} icon={plan ? <PlanGlyph /> : <ChatGlyph />}
      className={cn("shrink-0 font-semibold whitespace-nowrap",
        plan ? "border-brand-forest bg-brand-forest text-accent-fg" : "border-border-strong bg-bg-panel text-text-dim")}>
      {plan ? "Plan" : "Chat"}
    </Chip>
  );
}

/** The breadcrumb: the course (a bare link that darkens on hover), the plain
 *  middle segments (which shrink first), and the title, the page's h1 (or,
 *  `titleHidden`, an sr-only h1 after the last segment, which is then current). */
function Crumbs({ kind, back, trail = [], title, titleHidden = false, pill }: Pick<SessionTopBarProps, "kind" | "back" | "trail" | "title" | "titleHidden"> & { pill: boolean }) {
  const h1 = (
    <h1 data-testid="tutor-session-title" aria-current={titleHidden ? undefined : "page"} title={titleHidden ? undefined : title}
      className={cn("m-0 min-w-0 truncate font-sans text-base font-semibold text-text", titleHidden && "sr-only")}>{title}</h1>
  );
  const lastTrail = titleHidden ? trail.length - 1 : -1;
  return (
    // pl-1.5: the boards' `.sb-back` inset (6px) inside the bar's 10px, so the
    // crumb's first word starts 16px in, where the board's back link does
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1 pl-1.5">
      <ol className="m-0 flex min-w-0 list-none items-center p-0 font-sans text-base">
        {back && (
          <li className="flex shrink-0 items-center">
            <button type="button" data-testid="tutor-crumb-course" onClick={back.onClick}
              className="cursor-pointer rounded-sm border-0 bg-transparent p-0 font-sans text-base font-medium text-text-dim transition-colors hover:text-text">
              {back.label}
            </button>
            {(trail.length > 0 || !titleHidden) && SEP}
          </li>
        )}
        {trail.map((t, i) => i === lastTrail ? (
          <li key={i} title={t} className="flex min-w-0 items-center">
            <span aria-current="page" className="min-w-0 truncate font-semibold text-text">{t}</span>
            {h1}
          </li>
        ) : (
          <li key={i} title={t} className="flex min-w-12 shrink-9 items-center">
            <span className="min-w-0 truncate text-text-dim">{t}</span>
            {SEP}
          </li>
        ))}
        {lastTrail < 0 && (
          <li className="flex min-w-0 items-center gap-2">
            {pill && <KindPill kind={kind} />}
            {h1}
          </li>
        )}
      </ol>
    </nav>
  );
}

export function SessionTopBar({ kind, back, trail, title, titleHidden, pill = true, artifacts, wrapUp, menu, lead }: SessionTopBarProps) {
  return (
    // Below md (a phone: Show sidebar, the crumb, Wrap up, Map and + New are
    // wider than the screen) the bar wraps onto a second row rather than push
    // its actions off the right edge (learn-loop.spec.ts' 320px journey).
    <header data-testid="tutor-topbar" data-kind={kind}
      className="box-border flex h-13 shrink-0 items-center gap-3 border-b border-b-border bg-bg pr-4 pl-2.5 max-md:h-auto max-md:min-h-13 max-md:flex-wrap max-md:gap-y-1.5 max-md:py-2">
      {lead}
      <Crumbs kind={kind} back={back} trail={trail} title={title} titleHidden={titleHidden} pill={pill} />
      {artifacts && (
        <button type="button" data-testid="tutor-panel-toggle" className={cn(BAR_ACTION, "gap-1.5")} aria-pressed={artifacts.open} onClick={artifacts.onToggle}>
          <LayersGlyph /> Artifacts
          {artifacts.count > 0 && (
            <span className="text-sm font-semibold text-text-muted tabular-nums">{artifacts.count}</span>
          )}
        </button>
      )}
      {artifacts && wrapUp && DIVIDER}
      {wrapUp && (
        <button type="button" data-testid="loop-close-button" className={cn(BAR_ACTION, "font-semibold text-text")} onClick={wrapUp.onClick} disabled={wrapUp.disabled}
          title="Wrap up this session">
          {wrapUp.label}
        </button>
      )}
      {menu}
    </header>
  );
}
