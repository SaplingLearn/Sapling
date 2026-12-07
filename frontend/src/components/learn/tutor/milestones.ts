"use client";
// Milestones in the Tutor (Tutor redesign): a course's
// dated exams, quizzes and homework, each with the concepts it covers and how
// ready the student is. No new data: the same reads and rules as the Study
// hub's exam tabs (components/study/hubModel.ts, studyModel.ts):
//   - the dates are the calendar's assignments (getAllAssignments), typed by
//     `classifyAssessment`; undated ones have nowhere to go;
//   - an exam's concepts are the course's topic checklist's links
//     (`assessment_concepts`, read through `conceptIdsForExam`);
//   - ready means Proficient on the skill ladder (or the map's mastered tier
//     where the graph carries no skill), each concept's level as the rest of
//     the Tutor reads it.
import { useEffect, useState } from "react";
import { getAllAssignments, type Assignment } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { carriesSkill, LEVEL_TIER, type SkillLevel } from "@/lib/levels";
import { getTopicChecklist, type AssessmentConcepts } from "@/lib/topicChecklistApi";
import { useUser } from "@/context/UserContext";
import { assessmentsForCourse } from "../../study/hubModel";
import { conceptIdsForExam } from "../../study/studyModel";
import { meterTier } from "./TutorPages";

type MilestoneType = "Exam" | "Quiz" | "Homework";
type Milestone = { id: string; courseId: string; title: string; iso: string; days: number; type: MilestoneType };

const DAY_MS = 86_400_000;

/** Whole days from today to a `YYYY-MM-DD` date, local. */
export function daysUntil(iso: string, today: Date = new Date()): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const day = new Date(y, (m || 1) - 1, d || 1).getTime();
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((day - now) / DAY_MS);
}

/** Every course's dated work still ahead (today counts), soonest first. */
export function milestonesOf(assignments: Assignment[], today: Date = new Date()): Milestone[] {
  const courseIds = [...new Set(assignments.map((a) => a.course_id).filter((c): c is string => !!c))];
  return courseIds
    .flatMap((courseId) => assessmentsForCourse(assignments, courseId).map((a) => ({
      id: a.id, courseId, title: a.title, iso: a.iso, days: daysUntil(a.iso, today), type: a.type as MilestoneType,
    })))
    .filter((m) => m.days >= 0)
    .sort((a, b) => a.iso.localeCompare(b.iso) || a.title.localeCompare(b.title));
}

// One read for the whole Tutor (New session and the course page both ask):
// shared per student, kept a minute.
const KEEP_MS = 60_000;
let cache: { userId: string; at: number; data: Promise<Assignment[]> } | null = null;
function readAssignments(userId: string): Promise<Assignment[]> {
  if (cache && cache.userId === userId && Date.now() - cache.at < KEEP_MS) return cache.data;
  const data = getAllAssignments(userId).then((r) => r.assignments ?? []);
  cache = { userId, at: Date.now(), data };
  data.catch(() => { if (cache?.data === data) cache = null; });
  return data;
}
/** Test seam. */
export function __resetMilestonesForTests() { cache = null; }

/** The student's upcoming milestones, every course; null while loading or
 *  when the read fails (Prepare is then not offered). */
export function useMilestones(enabled: boolean) {
  const { userId } = useUser();
  const [items, setItems] = useState<Milestone[] | null>(null);
  useEffect(() => {
    if (!enabled || !userId) return;
    let live = true;
    readAssignments(userId)
      .then((a) => { if (live) setItems(milestonesOf(a)); })
      .catch(() => { if (live) setItems(null); });
    return () => { live = false; };
  }, [enabled, userId]);
  return { items };
}

/** Which concepts each of a course's milestones covers (the topic checklist's
 *  links), keyed by milestone id; null while loading, empty when the course
 *  has no outline. */
export function useMilestoneConcepts(courseId: string | null, milestones: readonly Milestone[] | null, enabled: boolean) {
  const { userId } = useUser();
  const [outline, setOutline] = useState<{ courseId: string; links: AssessmentConcepts } | null>(null);
  useEffect(() => {
    if (!enabled || !userId || !courseId) return;
    let live = true;
    getTopicChecklist(userId, courseId)
      .then((r) => { if (live) setOutline({ courseId, links: r.assessment_concepts ?? {} }); })
      .catch(() => { if (live) setOutline({ courseId, links: {} }); });
    return () => { live = false; };
  }, [enabled, userId, courseId]);
  if (!outline || outline.courseId !== courseId || !milestones) return null;
  return new Map(milestones.filter((m) => m.courseId === courseId).map((m) => [m.id, [...conceptIdsForExam(outline.links, m.id)]]));
}

export type ConceptState = { id: string; name: string; score: number | null; level: SkillLevel; ready: boolean };

const TIER_ORDER: SkillLevel[] = ["not_started", "novice", "develop", "profic"];

/** Each covered concept's level, as the rest of the Tutor reads it. */
export function coveredConcepts(ids: readonly string[], nodes: readonly GraphNode[]): ConceptState[] {
  const ladder = nodes.some(carriesSkill);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return ids.flatMap((id) => {
    const n = byId.get(id);
    if (!n) return [];
    const score = n.mastery_tier === "unexplored" ? null : n.mastery_score;
    const tier = meterTier(score, ladder);
    const level = TIER_ORDER.find((l) => LEVEL_TIER[l] === tier) ?? "not_started";
    return [{ id, name: n.name, score, level, ready: level === "profic" }];
  });
}

/** "3 of 8 concepts are exam-ready" and the count per level. */
export function readinessOf(concepts: readonly ConceptState[]) {
  const counts: Record<SkillLevel, number> = { not_started: 0, novice: 0, develop: 0, profic: 0 };
  for (const c of concepts) counts[c.level] += 1;
  return { ready: counts.profic, total: concepts.length, counts };
}
