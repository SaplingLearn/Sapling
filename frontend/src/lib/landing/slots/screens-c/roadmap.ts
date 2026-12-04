/**
 * The Study hub's roadmap for the screens rail (variant c): MA 242 scoped to
 * Exam 2, as the hub lays it out (components/study/hubModel
 * `roadmapColumns`) with Eigenvalues clicked. The hub then marks what the
 * concept rests on ("Needed First": Determinants, Vector spaces) and what it
 * opens ("Unlocks": Diagonalization), from the graph's prerequisite links,
 * and dims the rest. The columns are the hub's prerequisite layers (the
 * sample course has no topic outline with categories).
 */
import { roadmapColumns, type RoadmapColumn } from '@/components/study/hubModel';
import type { ExamScope } from '@/components/study/studyModel';
import { THREAD_CONCEPT_ID, THREAD_COURSE_ID } from '@/lib/landing/thread';
import { courseConcepts, examTwoScope } from './study';

export interface ExamRoadmap {
  columns: RoadmapColumn[];
  scope: ExamScope | null;
}

export function examRoadmap(store: number): ExamRoadmap {
  const topics = courseConcepts(store);
  const scope = examTwoScope(topics);
  const picked = topics.find((t) => t.id === THREAD_CONCEPT_ID) ?? null;
  // Clicked, not hovered: `hot` is the hovered concept, else the clicked one.
  const marks = { sel: picked, rec: null, hot: picked, lvl: null, covered: scope?.ids ?? null };
  return { columns: roadmapColumns(topics, marks, THREAD_COURSE_ID, {}), scope };
}
