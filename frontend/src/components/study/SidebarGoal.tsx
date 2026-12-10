"use client";
/**
 * The day's goal at the foot of the Study sidebar: "Daily goal", today's
 * minutes of the goal, and a thin bar. It is a button: the full card (the
 * week, today by activity, and the goal's own in-place editor) opens in a
 * dialog (`GoalDialog`), so the goal stays editable without the card taking
 * a column.
 *
 * The dialog is the frame's (shell/StudyFrame.tsx), not the sidebar's: on a
 * phone the sidebar is a drawer that closes as the dialog opens, and a dialog
 * inside it would close with it (and fight its focus trap while open).
 */
import React from "react";
import Dialog from "@/components/Dialog";
import type { StudyDaily } from "@/lib/studyApi";
import { DailyGoalCard } from "./DailyGoalCard";
import { goalStats } from "./dailyGoalModel";

export function SidebarGoal({ daily, onOpen }: {
  daily: StudyDaily | null;
  /** Opens the goal's dialog. */
  onOpen: () => void;
}) {
  const stats = goalStats(daily);
  return (
    <div className="shrink-0 border-t border-border px-3 pt-2 pb-3">
      <button type="button" data-testid="daily-goal-compact" aria-haspopup="dialog" title="Open your daily goal" onClick={onOpen}
        className="flex w-full cursor-pointer flex-col gap-2 rounded-sm border-0 bg-transparent px-2 pt-1.5 pb-2 text-left transition-colors duration-(--dur-fast) hover:bg-bg-soft">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-text-dim">Daily goal</span>
          <span className="text-sm text-text-dim"><span className="font-bold text-text">{stats.done}</span> of {stats.goal} min</span>
        </span>
        {/* The words above say it; the bar is their picture. */}
        <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-border">
          {/* Runtime: today's share of the goal. */}
          <span className="block h-full rounded-full bg-brand-forest" style={{ width: `${stats.pct}%` }} />
        </span>
      </button>
    </div>
  );
}

/** The full daily goal card in a dialog. */
export function GoalDialog({ open, onClose, daily, onSave }: {
  open: boolean;
  onClose: () => void;
  daily: StudyDaily | null;
  /** Persist a new goal; resolves true when it saved. */
  onSave: (minutes: number) => Promise<boolean>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="Daily goal" size="sm">
      <DailyGoalCard daily={daily} onSave={onSave} bare />
    </Dialog>
  );
}
