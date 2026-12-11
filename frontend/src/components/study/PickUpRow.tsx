"use client";
/**
 * "Pick up where you left off" (design "Direction A"): three equal link cards,
 * quiz, guide and Clov chat, each what is open in that tool or else the next
 * thing to start there, with its tool's glyph, its title, a small progress bar
 * where there is progress to show, and an arrow. The whole card is the link,
 * through the hub's fade. Three across on a wide column, one per row under
 * that. What goes in it is ./pickUpModel.ts, which always fills it.
 */
import React from "react";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { ArrowGlyph, SegBar, TOOL_BAR, ToolBadge } from "./HubIcons";
import type { PickUpItem, PickUpKind } from "./pickUpModel";
import type { StudyToolId } from "./setup/types";

const TOOL_OF: Record<PickUpKind, StudyToolId> = { quiz: "quiz", guide: "guide", chat: "clov", cards: "cards" };
/** A bar has at most this many segments; a longer quiz is drawn to scale. */
const MAX_SEGMENTS = 12;

function scaled(done: number, total: number): { done: number; total: number } {
  if (total <= MAX_SEGMENTS) return { done, total };
  return { done: Math.round((done / total) * MAX_SEGMENTS), total: MAX_SEGMENTS };
}

function PickUpCard({ item, onNavigate }: { item: PickUpItem; onNavigate: (href: string) => void }) {
  const tool = TOOL_OF[item.kind];
  const bar = item.progress && scaled(item.progress.done, item.progress.total);
  return (
    <HandoffLink variant="plain" href={item.href} testId={item.testId} aria-label={item.label} onNavigate={onNavigate}
      className="flex min-w-0 items-center gap-3 rounded-md border border-border bg-bg-panel py-2.5 pr-3 pl-2.5 text-text no-underline transition-colors duration-(--dur-fast) hover:border-border-strong hover:bg-white hover:text-text">
      <ToolBadge tool={tool} size="md" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-md font-semibold">{item.title}</span>
        <span className="flex min-w-0 items-center gap-2">
          {bar && <SegBar done={bar.done} total={bar.total} fill={TOOL_BAR[tool]} track="bg-bg-soft" className="max-w-30 flex-1" />}
          <span className="truncate text-sm text-text-dim">{item.sub}</span>
        </span>
      </span>
      <span className="flex shrink-0 text-brand-forest"><ArrowGlyph size={16} /></span>
    </HandoffLink>
  );
}

export function PickUpRow({ items, onNavigate }: { items: PickUpItem[]; onNavigate: (href: string) => void }) {
  const headId = React.useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={headId} data-testid="study-pick-up" className="flex flex-col gap-2">
      <h2 id={headId} className="m-0 text-md font-semibold text-text-dim">Pick up where you left off</h2>
      <div className="grid grid-cols-1 gap-3 @3xl/main:grid-cols-3">
        {items.map(item => <PickUpCard key={item.kind} item={item} onNavigate={onNavigate} />)}
      </div>
    </section>
  );
}
