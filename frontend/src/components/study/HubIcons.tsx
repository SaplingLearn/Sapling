/**
 * The Study hub's tool glyphs and tints (design "Direction A"): one glyph per
 * tool (Quiz, Flashcards, Study guide, Ask Clov), drawn in `currentColor` on
 * the tool's tint, plus the small marks the hero, the Pick up row and the
 * tool picker share (play, arrow, tick). The repo's Icon set carries none of
 * these shapes, so they live here, beside the only surfaces that use them.
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { StudyToolId } from "./setup/types";

/** Each tool's tint, as classes: the tile's fill and the glyph's colour. */
export const TOOL_TINT: Record<StudyToolId, string> = {
  quiz: "bg-tool-quiz-soft text-tool-quiz",
  cards: "bg-info-soft text-c-sky",
  guide: "bg-warn-soft text-warn",
  clov: "bg-sap-100 text-brand-forest",
};

/** Each tool's bar colour on a Pick up card (the same hue as its glyph). */
export const TOOL_BAR: Record<StudyToolId, string> = {
  quiz: "bg-tool-quiz",
  cards: "bg-c-sky",
  guide: "bg-warn",
  clov: "bg-brand-forest",
};

const STROKE = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round" } as const;

function ToolPaths({ tool }: { tool: StudyToolId }) {
  switch (tool) {
    case "quiz":
      return <><circle cx="12" cy="12" r="8" /><path d="M10 10a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.6M12 16.5v.5" /></>;
    case "cards":
      return <><rect x="4" y="7" width="13" height="13" rx="2" /><path d="M8 4h10a2 2 0 0 1 2 2v10" /></>;
    case "guide":
      return <path d="M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z" />;
    default:
      return <><circle cx="9" cy="9" r="3.5" /><circle cx="15" cy="9" r="3.5" /><circle cx="9" cy="15" r="3.5" /><circle cx="15" cy="15" r="3.5" /></>;
  }
}

/** A tool's glyph alone. */
export function ToolGlyph({ tool, size }: { tool: StudyToolId; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={1.9} aria-hidden="true" {...STROKE}>
      <ToolPaths tool={tool} />
    </svg>
  );
}

/** A tool's glyph on its tint: `lg` on a picker card, `md` on a Pick up card, `sm` in the bar. */
export function ToolBadge({ tool, size }: { tool: StudyToolId; size: "sm" | "md" | "lg" }) {
  const box = { sm: "size-7 rounded-sm", md: "size-9 rounded-md", lg: "size-11 rounded-md" }[size];
  const glyph = { sm: 15, md: 18, lg: 22 }[size];
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center", box, TOOL_TINT[tool])}>
      <ToolGlyph tool={tool} size={glyph} />
    </span>
  );
}

export function PlayGlyph({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={1.7} aria-hidden="true" {...STROKE}><path d="M8 5l11 7-11 7z" /></svg>;
}

export function ArrowGlyph({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={2} aria-hidden="true" {...STROKE}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

export function TickGlyph({ size = 13 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={2.6} aria-hidden="true" {...STROKE}><path d="M5 12l5 5 9-10" /></svg>;
}

export function PlusGlyph({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={1.7} aria-hidden="true" {...STROKE}><path d="M12 5v14M5 12h14" /></svg>;
}

export function HomeworkGlyph({ size = 16 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={1.7} aria-hidden="true" {...STROKE}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /></svg>;
}

/** A row of `total` short bars, the first `done` filled: a Pick up card's
 *  or the hero's progress, drawn rather than said (the words beside it say it). */
export function SegBar({ done, total, fill, track, className }: {
  done: number;
  total: number;
  /** The filled bars' classes. */
  fill: string;
  /** The rest's classes. */
  track: string;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={cn("flex gap-0.5", className)}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={cn("h-1 flex-1 rounded-full", i < done ? fill : track)} />)}
    </span>
  );
}
