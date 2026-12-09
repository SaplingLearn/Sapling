/**
 * What the calendar would read for the sample student, worked out the app's
 * own way from the sample semester (lib/landing/sampleCourse) and handed to
 * the calendar as its recording (CalendarV2 `recording`), so it reads
 * nothing: Exam 2's readiness (the Tutor's milestone rule, learn/tutor/
 * milestones) and the concepts it covers, weakest first, each with the
 * calendar's word for its tier (calendar/v2/useCoverage).
 */
import type { CalendarRecording } from '@/components/calendar/v2/CalendarV2';
import { orderForStudy, type CoveredConcept } from '@/components/calendar/v2/useCoverage';
import { coveredConcepts, readinessOf } from '@/components/learn/tutor/milestones';
import { CALENDAR_COURSE_ID, EXAM_2_CONCEPTS, EXAM_2_ID } from '@/lib/landing/features/calendar';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { TIER_LABEL, tierOf } from '@/lib/mastery';

const conceptId = (name: string) => `${CALENDAR_COURSE_ID}:${name}`;

function examCoverage(): CoveredConcept[] {
  const nodes = new Map(SAMPLE_GRAPH.nodes.map((n) => [n.id, n]));
  return orderForStudy(
    EXAM_2_CONCEPTS.flatMap((name) => {
      const n = nodes.get(conceptId(name));
      if (!n) return [];
      const tier = tierOf(n.mastery_tier);
      return [{ id: n.id, name: n.name, tier, word: TIER_LABEL[tier] }];
    }),
  );
}

function examReadiness() {
  const concepts = coveredConcepts(EXAM_2_CONCEPTS.map(conceptId), SAMPLE_GRAPH.nodes);
  const { ready, total } = readinessOf(concepts);
  return { concepts, ready, total };
}

export const CALENDAR_SAMPLE: CalendarRecording = {
  readiness: new Map([[EXAM_2_ID, examReadiness()]]),
  coverage: { [EXAM_2_ID]: examCoverage() },
};
