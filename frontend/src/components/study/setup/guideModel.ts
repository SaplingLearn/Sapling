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
import type { Depth, Goal, GuideCard } from "@/lib/studyGuide/types";
import { peekCached } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";

import { guideFor, readingSpot } from "../../studyGuide/home/guideMatch";
import { DEFAULT_DEPTH, DEFAULT_GOAL, type MaterialPick } from "../../studyGuide/home/newGuideModel";
import type { GuideChoices } from "../../studyGuide/home/NewGuideModal";
import { DEPTH_LABEL, GOAL_LABEL, newLecturesText } from "../../studyGuide/shared/labels";
import { statusText } from "../../studyGuide/home/guidesModel";
import type { SetupChip, ToolContext } from "./types";

/** What a new guide is made with: the New study guide dialog's last choices. */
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

/** "Standard depth", "Cram sheet", "Deep review". */
const depthChip = (depth: Depth) => (depth === "standard" ? "Standard depth" : DEPTH_LABEL[depth]);

const MATERIALS_CHIP: Record<MaterialPick["mode"], string> = {
  suggested: "",
  all: "All materials",
  custom: "Your materials",
};

/**
 * The bar's chips. With a guide: which guide, where the student is in it, and
 * what it still needs (not finished, could not finish, new lectures). Without:
 * how the new guide will be made.
 */
export function guideChips(settings: GuideSettings, ctx: Pick<ToolContext, "courseId" | "exam">, guides: GuideCard[]): SetupChip[] {
  const guide = examGuide(guides, ctx);
  if (guide) {
    const name = guide.scope_kind === "course" ? "Whole course guide" : `${guide.scope_label || ctx.exam?.title || "Exam"} guide`;
    return [
      { key: "guide", label: name },
      { key: "progress", label: progressChip(guide) },
      { key: "status", label: statusText(guide.status) },
      { key: "new", label: newLecturesText(guide.new_materials) },
    ].filter(chip => chip.label);
  }
  return [
    { key: "goal", label: GOAL_LABEL[settings.goal] },
    { key: "depth", label: depthChip(settings.depth) },
    { key: "materials", label: MATERIALS_CHIP[settings.materials.mode] },
  ].filter(chip => chip.label);
}

/** "Continue reading", "Start reading", "Read again"; "Generate guide" with no guide yet. */
export function guideStartLabel(ctx: Pick<ToolContext, "courseId" | "exam">, guides: GuideCard[]): string {
  const guide = examGuide(guides, ctx);
  if (!guide) return "Generate guide";
  const spot = readingSpot(guide);
  if (spot.total > 0 && spot.next === null) return "Read again";
  return spot.done > 0 ? "Continue reading" : "Start reading";
}
