/**
 * The Study guide tool's rules for the Study hub, as pure functions: its
 * settings, the guide the hub's exam already has, the bar's chips and the
 * Start label.
 *
 * When the selected exam (or, with none, the whole course) has a guide, Start
 * carries on reading it; otherwise Start makes a new one from the settings.
 * The guide is matched by `studyGuide/home/guideMatch.ts` (its `scope_id`,
 * else its label), the rule the Study Guides page and the New study guide
 * dialog's banner use too.
 */
import { PenLine, RefreshCw, Target } from "lucide-react";
import type { Depth, Goal, GuideCard } from "@/lib/studyGuide/types";
import { peekCached } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";

import { guideFor, readingSpot } from "../../studyGuide/home/guideMatch";
import { DEFAULT_DEPTH, DEFAULT_GOAL, type MaterialPick } from "../../studyGuide/home/newGuideModel";
import type { GuideChoices } from "../../studyGuide/home/NewGuideModal";
import { GOAL_LABEL, newLecturesText } from "../../studyGuide/shared/labels";
import { statusText } from "../../studyGuide/home/guidesModel";
import type { ToolContext, ToolRows } from "./types";

/** What a new guide is made with: the bar's goal, depth and materials, and
 *  Study guide options' history switch and hand pick of materials. */
export type GuideSettings = GuideChoices;

export const guideDefaults = (): GuideSettings => ({
  goal: DEFAULT_GOAL,
  depth: DEFAULT_DEPTH,
  useHistory: true,
  materials: { mode: "suggested" },
});

const GOALS: readonly Goal[] = ["practice", "review", "exam_prep"];
const DEPTHS: readonly Depth[] = ["cram", "standard", "deep"];

function readPick(raw: unknown): MaterialPick {
  const pick = raw as Partial<{ mode: string; scope: unknown; ids: unknown }> | null;
  if (pick?.mode === "all") return { mode: "all" };
  if (pick?.mode === "custom" && typeof pick.scope === "string" && Array.isArray(pick.ids)) {
    const ids = pick.ids.filter((id): id is string => typeof id === "string");
    if (ids.length) return { mode: "custom", scope: pick.scope, ids };
  }
  return { mode: "suggested" };
}

/** Saved settings, each field checked; anything unreadable is its default. */
export function normalizeGuide(saved: unknown): GuideSettings | null {
  if (!saved || typeof saved !== "object") return null;
  const s = saved as Partial<Record<keyof GuideSettings, unknown>>;
  const base = guideDefaults();
  return {
    goal: GOALS.includes(s.goal as Goal) ? (s.goal as Goal) : base.goal,
    depth: DEPTHS.includes(s.depth as Depth) ? (s.depth as Depth) : base.depth,
    useHistory: typeof s.useHistory === "boolean" ? s.useHistory : base.useHistory,
    materials: readPick(s.materials),
  };
}

/** The hub's exam as a guide target; the whole course with none. */
export const examTarget = (ctx: Pick<ToolContext, "exam">) =>
  ctx.exam ? { id: ctx.exam.id, title: ctx.exam.title } : { id: null, title: "" };

/** The newest guide made for the hub's exam (or the whole course); null when none. */
export const examGuide = (guides: GuideCard[], ctx: Pick<ToolContext, "courseId" | "exam">): GuideCard | null =>
  guideFor(guides, ctx.courseId, examTarget(ctx));

/** The student's guides as the hub last read them (the read cache), [] before. */
export function cachedGuides(userId: string): GuideCard[] {
  if (!userId) return [];
  return peekCached<{ guides: GuideCard[] }>(reads.guides(userId).key)?.guides ?? [];
}

/** "Section 2 of 3", "Read through"; "" while the guide has no sections. */
function progressChip(guide: GuideCard): string {
  const spot = readingSpot(guide);
  if (spot.total === 0) return "";
  return spot.next === null ? "Read through" : `Section ${spot.next + 1} of ${spot.total}`;
}

/** The guide's name on the bar: "Midterm 2 guide", "Whole course guide". */
function guideName(guide: GuideCard, ctx: Pick<ToolContext, "exam">): string {
  return guide.scope_kind === "course" ? "Whole course guide" : `${guide.scope_label || ctx.exam?.title || "Exam"} guide`;
}

/** What the hub's pick is called: the exam, else the course. */
const scopeLabel = (ctx: Pick<ToolContext, "exam" | "courseLabel">): string =>
  ctx.exam?.title || (ctx.courseLabel ? `All of ${ctx.courseLabel}` : "Whole course");

/** The goals as the bar orders them: the exam first. */
const BAR_GOALS: readonly Goal[] = ["exam_prep", "review", "practice"];
const GOAL_ICON = { exam_prep: Target, review: RefreshCw, practice: PenLine } as const;
/** The depths in a word each (the bar's tiles are small). */
const DEPTH_SHORT: Record<Depth, string> = { cram: "Cram", standard: "Standard", deep: "Deep" };

/**
 * The bar's rows. With a guide for the hub's pick, Start carries on reading
 * it, so the rows say where the student is in it rather than offer settings
 * Start would not use (More options, "New guide", makes another). Without
 * one: the goal, then the depth beside what it is written from. A hand pick
 * of materials is More options' (no tile is picked then).
 */
export function guideRows(settings: GuideSettings, ctx: Pick<ToolContext, "courseId" | "exam">, guides: GuideCard[]): ToolRows<GuideSettings> {
  const guide = examGuide(guides, ctx);
  if (guide) {
    const state = [statusText(guide.status), newLecturesText(guide.new_materials)].filter(Boolean).join(" · ");
    return {
      first: { kind: "note", key: "guide", label: "Your guide", note: [guideName(guide, ctx), progressChip(guide)].filter(Boolean).join(" · ") },
      second: [{ kind: "note", key: "state", label: "Start", note: state ? `Carries on reading · ${state}` : "Carries on reading where you left off" }],
    };
  }
  return {
    first: {
      kind: "choice",
      key: "goal",
      label: "Goal",
      choices: BAR_GOALS.map(goal => ({ key: goal, label: GOAL_LABEL[goal], icon: GOAL_ICON[goal] })),
      value: settings.goal,
      pick: (s, goal) => ({ ...s, goal: goal as Goal }),
    },
    second: [
      {
        kind: "choice",
        key: "depth",
        label: "Depth",
        choices: DEPTHS.map(depth => ({ key: depth, label: DEPTH_SHORT[depth] })),
        value: settings.depth,
        pick: (s, depth) => ({ ...s, depth: depth as Depth }),
      },
      {
        kind: "choice",
        key: "materials",
        label: "Written from",
        choices: [{ key: "suggested", label: "Suggested" }, { key: "all", label: "All files" }],
        value: settings.materials.mode === "custom" ? null : settings.materials.mode,
        pick: (s, mode) => ({ ...s, materials: mode === "all" ? { mode: "all" } : { mode: "suggested" } }),
      },
    ],
  };
}

const MATERIALS_PHRASE: Record<MaterialPick["mode"], string> = {
  suggested: "from the suggested materials",
  all: "from all your materials",
  custom: "from the materials you picked",
};

/** The line under the bar's title: the guide and where the student is in it,
 *  or what a new one is for and what it is written from. */
export function guideSummary(settings: GuideSettings, ctx: Pick<ToolContext, "courseId" | "exam" | "courseLabel">, guides: GuideCard[]): string {
  const guide = examGuide(guides, ctx);
  if (guide) return [guideName(guide, ctx), progressChip(guide)].filter(Boolean).join(" · ");
  return `${scopeLabel(ctx)} · ${MATERIALS_PHRASE[settings.materials.mode]}`;
}

/** "Continue reading", "Start reading", "Read again"; "Generate guide" with no guide yet. */
export function guideStartLabel(ctx: Pick<ToolContext, "courseId" | "exam">, guides: GuideCard[]): string {
  const guide = examGuide(guides, ctx);
  if (!guide) return "Generate guide";
  const spot = readingSpot(guide);
  if (spot.total > 0 && spot.next === null) return "Read again";
  return spot.done > 0 ? "Continue reading" : "Start reading";
}
