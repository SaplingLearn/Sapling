"use client";
// What a calendar item covers: the concepts its course's topic outline links
// to it (the study hub's own rule, studyModel.conceptIdsForExam), each with
// the student's mastery from the knowledge graph. Read when an item's card
// opens; the two reads are kept for a minute, so opening one card after
// another does not read them again.
import React from "react";
import { getGraph } from "@/lib/api";
import { getTopicChecklist } from "@/lib/topicChecklistApi";
import type { GraphNode } from "@/lib/types";
import { TIER_LABEL, TIER_ORDER, tierOf, type MasteryTier } from "@/lib/mastery";
import { graphUsesSkill, tierWord } from "@/lib/levels";
import { conceptIdsForExam, type ExamTopic } from "../../study/studyModel";
import type { CalItem } from "./calendarModel";

/** `word` is the tier's word: the skill ladder's on a graph that carries the
 *  learner model ("Proficient", lib/levels.tierWord), else the calendar's own
 *  (lib/mastery's "Needs work"). */
export type CoveredConcept = { id: string; name: string; tier: MasteryTier; word: string };

const KEEP_MS = 60_000;
const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, read: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as Promise<T>;
  const value = read();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}
/** Forget what was read (a test's reset, or after the student's data changed). */
export function clearCoverageCache() { cache.clear(); }

/** Weakest first: what is worth studying leads. */
const WEAKEST_FIRST = [...TIER_ORDER].reverse();
export function orderForStudy(concepts: CoveredConcept[]): CoveredConcept[] {
  return [...concepts].sort((a, b) => WEAKEST_FIRST.indexOf(a.tier) - WEAKEST_FIRST.indexOf(b.tier) || a.name.localeCompare(b.name));
}

/** null while reading (or with no course); [] when the item covers nothing known. */
export function useCoverage(userId: string, item: CalItem): CoveredConcept[] | null {
  const courseId = item.courseId;
  const [concepts, setConcepts] = React.useState<CoveredConcept[] | null>(null);
  React.useEffect(() => {
    if (!userId || !courseId) return;
    let live = true;
    Promise.all([
      cached(`outline:${userId}:${courseId}`, () => getTopicChecklist(userId, courseId)),
      cached(`graph:${userId}`, () => getGraph(userId)),
    ]).then(([outline, graph]) => {
      if (!live) return;
      const ids = conceptIdsForExam((outline.topics ?? []) as ExamTopic[], item.id);
      const all = (graph.nodes ?? []) as GraphNode[];
      const skill = graphUsesSkill(all);
      const nodes = new Map(all.map((n) => [n.id, n]));
      const found: CoveredConcept[] = [];
      for (const id of ids) {
        const n = nodes.get(id);
        if (!n) continue;
        const tier = tierOf(n.mastery_tier);
        found.push({ id, name: n.concept_name, tier, word: skill ? tierWord(tier, true) : TIER_LABEL[tier] });
      }
      setConcepts(orderForStudy(found));
    }).catch(() => { if (live) setConcepts([]); });
    return () => { live = false; };
  }, [userId, courseId, item.id]);
  return concepts;
}
