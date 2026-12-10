// A plan's sessions as one bar (board 10's cards): a segment per session,
// done ones forest, today's tinted with a forest ring, the rest soft; under it
// where the plan stands ("**Session 3 of 4** · today").
import type React from "react";
import { cn } from "@/lib/cn";
import { fmtPlanDay, isPlanToday } from "@/lib/plans/usePlans";
import type { PlanSession } from "@/lib/plans/types";

export type Segment = "done" | "now" | "todo";

/** A session's segment: "now" only for the next session on its own day. */
export function segmentOf(s: Pick<PlanSession, "state" | "date">, today: Date): Segment {
  if (s.state === "done") return "done";
  return s.state === "next" && isPlanToday(s.date, today) ? "now" : "todo";
}

/** The caption's two parts: "Session 3 of 4" · "today"; "Not started" ·
 *  "session 1 whenever you're ready"; with none left, "4 of 4 done". */
export function segmentsCaption(sessions: readonly PlanSession[], today: Date): { lead: string; tail: string | null } {
  const total = sessions.length;
  const next = sessions.find((s) => s.state === "next") ?? sessions.find((s) => s.state !== "done");
  if (!next) return { lead: `${total} of ${total} done`, tail: null };
  const started = sessions.some((s) => s.state === "done" || !!s.session_id);
  const when = next.date ? fmtPlanDay(next.date, today) : null;
  const day = when === "Today" ? "today" : when;
  if (!started) return { lead: "Not started", tail: `session ${next.index} ${day ?? "whenever you’re ready"}` };
  return { lead: `Session ${next.index} of ${total}`, tail: day ?? "whenever you’re ready" };
}

const FILL: Record<Segment, string> = {
  done: "bg-brand-forest",
  now: "bg-brand-forest/35 shadow-[inset_0_0_0_--spacing(0.375)_var(--brand-forest)]",
  todo: "bg-bg-soft",
};

export function SessionSegments({ sessions, today = new Date(), caption, captionFirst = false, className, testId = "plan-segments" }: {
  sessions: readonly PlanSession[];
  today?: Date;
  /** In place of the caption the sessions make. */
  caption?: React.ReactNode;
  /** The caption over the bar (the plan sidebar's foot, board 13), not under it. */
  captionFirst?: boolean;
  className?: string;
  testId?: string;
}) {
  const said = segmentsCaption(sessions, today);
  return (
    <div data-testid={testId} className={cn("flex flex-col gap-1.5", captionFirst && "flex-col-reverse", className)}>
      <div aria-hidden="true" className="grid auto-cols-fr grid-flow-col gap-1">
        {sessions.map((s) => {
          const seg = segmentOf(s, today);
          return <span key={s.index} data-state={seg} className={cn("h-1.5 rounded-full transition-colors duration-[var(--dur-fast)] ease-[var(--ease)]", FILL[seg])} />;
        })}
      </div>
      <span className="text-sm text-text-muted">
        {caption ?? <><b className="font-semibold text-text">{said.lead}</b>{said.tail && ` · ${said.tail}`}</>}
      </span>
    </div>
  );
}
