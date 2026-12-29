/**
 * The Dashboard's "what to study next" read (W8.6/W8.7). ONE learner-next read
 * (`GET /api/study/{id}/next`) feeds both Learn-next and the Today plan's quiz
 * item, so neither ranks the graph on its own. When that read fails, the graph
 * mastery-tier recommendations, and `next` stays null so the Today plan keeps
 * its tier pick (the same fallback Study Hub Focus takes).
 */
import { getRecommendations } from "@/lib/api";
import { recommendationsFromNext } from "@/lib/learnerNext";
import { getStudyNext, type StudyNext } from "@/lib/studyApi";

/** One Learn-next row: a learner-next concept from `GET /api/study/{id}/next`
 *  (W8.7), or graph `/recommendations` when that read failed. `node_id` and
 *  `course_id` name the concept (#866 K05); an older server / legacy row may
 *  send neither. */
export type Recommendation = { concept_name: string; reason?: string; node_id?: string | null; course_id?: string | null };

export type LearnNext = {
  recommendations: Recommendation[];
  /** The learner-next buckets; null when the read failed. */
  next: StudyNext | null;
};

async function graphRecommendations(userId: string, activeSemester: string): Promise<Recommendation[]> {
  try {
    const r = await getRecommendations(userId, activeSemester || undefined);
    return r.recommendations || [];
  } catch {
    return [];
  }
}

export async function fetchLearnNext(
  userId: string,
  activeSemester: string,
): Promise<LearnNext> {
  try {
    const next = await getStudyNext(userId);
    return { recommendations: recommendationsFromNext(next), next };
  } catch {
    // The server could not vouch for the plan (a 503): fall back to the
    // graph's recommendations rather than an empty card.
  }
  return { recommendations: await graphRecommendations(userId, activeSemester), next: null };
}
