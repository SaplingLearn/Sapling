"use client";
/**
 * What the three Study tools boxes share: the box itself, its header (the
 * tool's glyph in its tinted square, its name as the heading, its links on
 * the right) and the links' two looks.
 *
 * Every link is a real one (`HandoffLink`, a next/link): a URL on hover and
 * cmd/middle click for a new tab. A plain click goes to `onNavigate`, which
 * the hub answers with its fade (`useToolNav.leaveTo`).
 */
import React from "react";
import { Button } from "@/components/ui/Button";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { cn } from "@/lib/cn";
import { Glyph, TOOL, type GlyphName } from "../hubUi";
import { scoreColor } from "../studyModel";
import type { ToolKey } from "../useToolNav";

/** A link of a box: where it goes and what it says. */
export type TileLinkSpec = { label: string; href: string };
/** An action of a box that opens something over the page (the Quiz box's
 *  Adjust): a button, not a link. */
export type TileButtonSpec = {
  label: string;
  onClick: () => void;
  /** As the pointer or focus reaches it: get ready for the press (Adjust reads its setup). */
  onPrepare?: () => void;
  testId?: string;
};
export type TileActionSpec = TileLinkSpec | TileButtonSpec;
export type Navigate = (href: string) => void;

/** The box: panel, hairline border, large radius, the full height of its grid cell. */
export function TileBox({ labelledBy, className, testId, children }: {
  /** The id of the heading that names the box. */
  labelledBy: string;
  className?: string;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={labelledBy} data-testid={testId}
      className={cn("flex h-full min-w-0 flex-col gap-2.5 rounded-lg border border-border bg-bg-panel p-4.5 shadow-sm", className)}>
      {children}
    </section>
  );
}

/** The header row. `children` are its links, pushed to the right. */
export function TileHeader({ tool, look: own, title, headingId, children }: {
  /** A tool's look (hubUi TOOL), or `look` for a box that is not a tool (Review). */
  tool?: ToolKey;
  look?: { icon: GlyphName; bg: string; fg: string };
  title: string;
  headingId: string;
  children?: React.ReactNode;
}) {
  const look = own ?? TOOL[tool ?? "quiz"];
  return (
    <div className="flex items-center gap-3">
      {/* The tool's own tint (hubUi TOOL): a value read at runtime, so a style.
          48px with a 28px glyph. */}
      <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-md" style={{ background: look.bg, color: look.fg }}>
        <Glyph name={look.icon} size={28} />
      </span>
      <h2 id={headingId} className="m-0 min-w-0 truncate font-sans text-xl font-semibold text-text">{title}</h2>
      {children && <span className="ml-auto flex shrink-0 gap-4">{children}</span>}
    </div>
  );
}

/** A header link: "All quizzes", "New guide". */
export function TileLink({ link, onNavigate }: { link: TileLinkSpec; onNavigate: Navigate }) {
  return (
    <HandoffLink variant="plain" href={link.href} onNavigate={onNavigate}
      className="text-sm font-semibold whitespace-nowrap text-brand-forest no-underline hover:underline">
      {link.label}
    </HandoffLink>
  );
}

/** A box's action, shaped like a button: the primary one filled. A link,
 *  unless it opens something over the page. */
export function TileAction({ link, primary = false, onNavigate }: { link: TileActionSpec; primary?: boolean; onNavigate: Navigate }) {
  if (!("href" in link)) {
    return (
      <Button variant={primary ? "primary" : "secondary"} onClick={link.onClick} onPointerEnter={link.onPrepare} onFocus={link.onPrepare}
        data-testid={link.testId} className="whitespace-nowrap">
        {link.label}
      </Button>
    );
  }
  return (
    <HandoffLink variant={primary ? "primary" : "secondary"} href={link.href} onNavigate={onNavigate} className="whitespace-nowrap no-underline">
      {link.label}
    </HandoffLink>
  );
}

const signed = (points: number) => `${points >= 0 ? "+" : "−"}${Math.abs(points)}%`;

/**
 * The figures at the end of the Quiz box's "Last quiz" row: the mastery
 * change, then the score, as Recent Activity shows them. Either may be
 * missing (a quiz that kept no score, or moved nothing); what is not recorded
 * is not shown.
 */
export function QuizFigures({ delta, deltaOf, score }: {
  /** Mastery change in percentage points; null when none was recorded. */
  delta: number | null;
  /** The concept that change is on. */
  deltaOf?: string;
  /** Score in whole percent; null when the quiz kept none. */
  score: number | null;
}) {
  return (
    <>
      {delta !== null && (
        <span className={delta >= 0 ? "text-sap-600" : "text-err"} title={deltaOf ? `Mastery change: ${deltaOf} ${signed(delta)}` : undefined}>
          <span className="sr-only">Mastery change </span>{signed(delta)}
        </span>
      )}
      {/* The score's colour is the hub's own rule (studyModel scoreColor), read at runtime. */}
      {score !== null && <span style={{ color: scoreColor(score) }}><span className="sr-only">Score </span>{score}%</span>}
    </>
  );
}
