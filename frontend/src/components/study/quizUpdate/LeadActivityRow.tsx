"use client";
/**
 * The finished session as Recent activity's first row (§8.6): title "<scope>
 * quiz", "12 questions · 14 min", the result, and one chip per concept.
 *
 * It slides in at 0.6s with the rows below easing down (the wrapper's height
 * opens from nothing). Shown with no motion when the update is already over —
 * a reload, a skip, reduced motion — which is the "final state with static
 * delta chips".
 */

import React from "react";
import { useSearchParams } from "next/navigation";

import { cn } from "@/lib/cn";
import { scoreColor } from "../studyModel";
import { Glyph, TOOL } from "../hubUi";
import { DeltaChip } from "./DeltaChip";
import { useQuizUpdate } from "./QuizUpdateContext";
import { conceptMove } from "./timeline";
import s from "./QuizUpdate.module.css";

/** True when the update has a row to show: the empty-state sentence gives way. */
export const useHasLeadRow = (): boolean => useQuizUpdate() !== null;

/**
 * The Recent activity key (`hubModel.ts`'s `v<session id>`) of the session
 * this row stands for, so the list below does not show it a second time.
 *
 * Read off `?after=`, as the update itself is, and not off the loaded update:
 * the quiz history usually lands first, and the session's own row would show
 * for a moment and then give way to this one sliding in.
 */
export const useLeadSessionKey = (): string | null => {
  const sessionId = useSearchParams()?.get("after");
  return sessionId ? `v${sessionId}` : null;
};

export function LeadActivityRow() {
  const update = useQuizUpdate();
  // Whether the row arrived by animation: decided once, when it first shows.
  const [slid, setSlid] = React.useState(false);
  const shown = !!update && (update.step >= 2 || update.finished);
  const animated = !!update && update.step >= 2;
  React.useEffect(() => {
    if (shown && animated) setSlid(true);
  }, [shown, animated]);
  if (!update || !shown) return null;

  const { activity, concepts } = update.delta;
  const look = TOOL.quiz;
  const pct = activity.answered > 0 ? Math.round((activity.correct / activity.answered) * 100) : null;
  const motion = animated && !update.finished ? "transition-[grid-template-rows] duration-[400ms]" : "";
  return (
    <div className={cn("grid grid-rows-[1fr]", motion)} data-testid="quiz-update-row">
      <div className="min-h-0 overflow-hidden">
        <div className={cn("grid grid-cols-[28px_minmax(0,_1fr)] gap-x-2.5 px-0 py-2", slid && !update.finished && cn(s.up, "[animation-duration:400ms]"))}>
          <span className="flex h-7 w-7 items-center justify-center rounded-[7px]" style={{ background: look.bg, color: look.fg }}><Glyph name={look.icon} size={13} /></span>
          <div className="min-w-0 flex items-start gap-2.5">
            <span className="min-w-0 flex-1">
              <span className="block overflow-hidden text-ellipsis whitespace-nowrap text-md font-semibold">{activity.title}</span>
              <span className="block text-sm text-text-muted">
                {activity.questions} {activity.questions === 1 ? "question" : "questions"} · {activity.minutes} min
              </span>
              {concepts.length > 0 && (
                <span className="mt-1 flex flex-wrap gap-1">
                  {concepts.map(c => (
                    <span key={c.concept_id} className="inline-flex items-center gap-1 text-xs text-text-muted" title={c.name}>
                      <span className="max-w-36 truncate">{c.name}</span>
                      <DeltaChip move={conceptMove(c)} testId={`quiz-update-row-chip-${c.concept_id}`} />
                    </span>
                  ))}
                </span>
              )}
            </span>
            {pct !== null && <span className="whitespace-nowrap text-md font-semibold" style={{ color: scoreColor(pct) }}>{pct}%</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
