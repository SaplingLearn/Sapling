"use client";
/**
 * The day's goal at the foot of the Study sidebar: "Daily goal", today's
 * minutes of the goal, and a thin bar. It is a button: the full card (the
 * week, today by activity, and the goal's own in-place editor) opens in a
 * dialog, so the goal stays editable without the card taking a column.
 */
import React from "react";
import Dialog from "@/components/Dialog";
import type { StudyDaily } from "@/lib/studyApi";
import { DailyGoalCard } from "./DailyGoalCard";
import { goalStats } from "./dailyGoalModel";

export function SidebarGoal({ daily, onSave }: {
  daily: StudyDaily | null;
  /** Persist a new goal; resolves true when it saved. */
  onSave: (minutes: number) => Promise<boolean>;
}) {
  const [open, setOpen] = React.useState(false);
  const stats = goalStats(daily);
  return (
    <div className="mt-3.5 border-t border-border pt-2 @4xl/hub:mt-auto">
      <button type="button" data-testid="daily-goal-compact" aria-haspopup="dialog" title="Open your daily goal" onClick={() => setOpen(true)}
        className="flex w-full cursor-pointer flex-col gap-2 rounded-md border-0 bg-transparent px-2.5 pt-1.5 pb-2 text-left transition-colors duration-(--dur-fast) hover:bg-bg-subtle">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-text-muted">Daily goal</span>
          <span className="text-sm text-text-dim"><span className="font-bold text-text">{stats.done}</span> of {stats.goal} min</span>
        </span>
        {/* The words above say it; the bar is their picture. */}
        <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-bg-soft">
          {/* Runtime: today's share of the goal. */}
          <span className="block h-full rounded-full bg-brand-forest" style={{ width: `${stats.pct}%` }} />
        </span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Daily goal" size="sm">
        <DailyGoalCard daily={daily} onSave={onSave} bare />
      </Dialog>
    </div>
  );
}
