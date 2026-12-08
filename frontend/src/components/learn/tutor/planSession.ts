// What a plan session's sidebar (board 13) and a chat's plan line (board 6)
// read off the loop and the plans, kept pure so they test without rendering.
import type { LoopPanelConcept } from "@/lib/api";
import { activePlan, nextSession } from "@/lib/plans/usePlans";
import type { Plan, PlanSession } from "@/lib/plans/types";
import { planRows } from "../chat/artifacts/session";
import type { TodayRow } from "./PlanSidebar";
import type { PlanSwitch } from "./usePlanSwitch";

/** Today's concepts as the plan sidebar ticks them. Once the session's plan is
 *  approved, the loop's own rows (done ✓ — practised or passed —, the current
 *  one ◉, or ◐ while its check is open, the rest ○); before that (the check-in,
 *  the proposal), the plan session's planned concepts, all still to do. */
export function todayRowsOf({ plan, cursor, currentNodeId, checked, checking, planned, nameOf }: {
  /** The loop's plan (`panelPlanOf`); null before one is proposed. */
  plan: LoopPanelConcept[] | null;
  /** The approved plan's cursor; undefined before approval. */
  cursor: number | undefined;
  currentNodeId: string | null;
  checked: readonly string[];
  /** A check is open on the current concept. */
  checking: boolean;
  /** The plan session's own concepts (the plan's `sessions[i].concept_ids`). */
  planned: readonly string[];
  /** A concept's name; "" for one the graph no longer has, which is left out. */
  nameOf: (id: string) => string;
}): TodayRow[] {
  if (!plan || plan.length === 0 || cursor === undefined) {
    return planned.map((id): TodayRow => ({ nodeId: id, name: nameOf(id), state: "todo" })).filter((r) => r.name);
  }
  const at = currentNodeId ?? plan[cursor]?.node_id ?? null; // between turns, the cursor's concept is the current one
  return planRows({ plan, currentNodeId: at, cursor, checked, skills: [], closed: false }).map((r): TodayRow => ({
    nodeId: r.id,
    name: r.name || nameOf(r.id),
    state: r.state === "now" ? (checking ? "checking" : "current") : r.state === "next" ? "todo" : "done",
  })).filter((r) => r.name);
}

/** A chat's line under its log (board 6): "<Concept> is on today's plan" —
 *  when the concept the chat is about is in the course's active plan's next
 *  session. Its "Practice it there" starts that session. */
export function chatPlanLine(plans: readonly Plan[] | null, courseId: string | null, conceptId: string | null): { plan: Plan; session: PlanSession } | null {
  if (!conceptId) return null;
  const plan = activePlan(plans, courseId);
  const session = plan ? nextSession(plan) : null;
  return plan && session && session.concept_ids.includes(conceptId) ? { plan, session } : null;
}

/** What the screen shows of plans for the session on screen: a plan session's
 *  plan and its session number (its sidebar and title, desktop and phone
 *  alike; the sidebar only beside a desktop), and a chat's plan line. A
 *  finished plan session's transcript (opened from that sidebar) keeps them,
 *  and so does a switch between the plan's sessions while the screen is empty
 *  (`switching`, tutor/usePlanSwitch.ts): the plan, the asked-for session raised.
 *  `live`: the raised session is going on (false: a finished one's transcript). */
export function planShellOf({ kind, live, transcript = false, isMobile, plan, context, plans, courseId, chatTarget, switching = null }: {
  kind: "plan" | "chat" | "session";
  /** A live session is on screen (not a start, a transcript or an error). */
  live: boolean;
  /** A read-only transcript is on screen (`plan` is its plan when a plan ran it). */
  transcript?: boolean;
  isMobile: boolean;
  /** The plan the session belongs to, and its context (useSessionPlan's `plan`, `context`). */
  plan: Plan | null;
  context: { session: { index: number } } | null;
  plans: readonly Plan[] | null;
  courseId: string | null;
  /** The concept a chat is about (tutor/quickCheck.ts). */
  chatTarget: { id: string } | null;
  /** A switch between the plan's sessions under way (nothing on screen meanwhile). */
  switching?: PlanSwitch | null;
}) {
  const held = !live && !transcript ? switching : null;
  const onScreen = held?.plan ?? ((kind === "plan" && live) || transcript ? plan : null);
  return {
    plan: onScreen,
    /** The plan sidebar stands in for the Tutor sidebar. */
    side: !!onScreen && !isMobile,
    sessionIndex: held?.index ?? (onScreen ? context?.session.index ?? null : null),
    live: held?.live ?? !transcript,
    line: kind === "chat" && live ? chatPlanLine(plans, courseId, chatTarget?.id ?? null) : null,
  };
}

/** A session bar's breadcrumb for a plan session (owner, 2026-12-06, reversing
 *  2026-12-05's bare bar): "<course> › <plan>". Beside its sidebar, which
 *  marks the session, "Session n of N" is the h1 for screen readers only and
 *  the bar has no Plan pill; without it (a phone) the session is shown last,
 *  after the pill. Any other session: `title` alone after the course. */
export function planBarOf(plan: Plan | null, index: number | null, side: boolean, title: string): { title: string; trail?: string[]; titleHidden?: boolean; pill?: boolean } {
  if (!plan || !index) return { title };
  const bar = { title: `Session ${index} of ${plan.sessions.length}`, trail: [plan.target.title] };
  return side ? { ...bar, titleHidden: true, pill: false } : bar;
}
