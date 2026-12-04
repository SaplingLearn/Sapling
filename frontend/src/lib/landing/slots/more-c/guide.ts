/**
 * The study guide crop of the 'more' slot's variant C: a guide for STAT
 * 101's Quiz 4 (the calendar crop's Friday 23 October, ./calendar), in the
 * study-guide contract's own shape (lib/studyGuide/types), read on the
 * calendar's today, Saturday 17 October. Nothing is fetched or written.
 *
 * Its own guide, not the kit's (lib/landing/guide, which GuideStrip shows):
 * the line beside it says "More room where you're weakest", so the space bar
 * is worked out the way the planner works it out, never typed in:
 *
 *   - each section's tier is the sample semester's mastery of its concept
 *     (lib/landing/sampleCourse, the graph's own numbers), so the guide
 *     never disagrees with the graph;
 *   - each section's weight is `weights(tiers)`, a port of
 *     backend/services/study_guides/plan.py `weights` (TIER_ROOM: struggling
 *     5, learning 3, unexplored 3, mastered 1; largest remainder, earlier
 *     sections first on a tie; sums to 100).
 *
 * STAT 101 is the sample semester's course with two struggling concepts, so
 * the bar visibly gives them the most room (36, 36, 21, 7).
 */
import { tierFor } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import type { GuideDetail, Section, Source, Tier } from '@/lib/studyGuide/types';

/** plan.py TIER_ROOM: the weaker the concept, the more space. */
export const TIER_ROOM: Record<Tier, number> = { struggling: 5, learning: 3, unexplored: 3, mastered: 1 };

/** plan.py `weights` with history on (the default): whole shares that sum to
 *  exactly 100, none below 1. */
export function weights(tiers: readonly Tier[]): number[] {
  if (tiers.length === 0) return [];
  const room = tiers.map((t) => TIER_ROOM[t]);
  const total = room.reduce((a, b) => a + b, 0);
  const shares = room.map((r) => Math.floor((100 * r) / total));
  // Array.prototype.sort is stable, as Python's sorted is.
  const byRemainder = room.map((_, i) => i).sort((a, b) => ((100 * room[b]) % total) - ((100 * room[a]) % total));
  const left = 100 - shares.reduce((a, b) => a + b, 0);
  for (const i of byRemainder.slice(0, left)) shares[i] += 1;
  shares.forEach((share, i) => {
    if (share === 0) {
      shares[shares.indexOf(Math.max(...shares))] -= 1;
      shares[i] = 1;
    }
  });
  return shares;
}

export const GUIDE_COURSE_ID = 'sample-stat101';

/** The quiz's date (the calendar crop's Quiz 4) and the day it is read. */
export const QUIZ_DAY_ISO = '2026-10-23';
export const GUIDE_READ_ON = new Date(2026, 9, 17, 10, 0, 0);
/** Days from reading to the quiz, as the reader's countdown counts them. */
export const GUIDE_DAYS = Math.round((Date.UTC(2026, 9, 23) - Date.UTC(2026, 9, 17)) / 86_400_000);

/** The sample semester's tier for one STAT 101 concept. */
function tierOf(concept: string): Tier {
  const node = SAMPLE_GRAPH.nodes.find((n) => n.id === `${GUIDE_COURSE_ID}:${concept}`);
  if (!node) throw new Error(`The sample semester has no ${concept} in STAT 101`);
  return tierFor(node.mastery_score);
}

/** The quiz's concepts, in the order its materials name them. */
const OUTLINE: { id: string; concept: string; oneLine: string }[] = [
  { id: 'probability', concept: 'Probability', oneLine: 'P(A or B) = P(A) + P(B) − P(A and B).' },
  { id: 'normal', concept: 'Normal distribution', oneLine: 'About 95% of values fall within two standard deviations of the mean.' },
  { id: 'sampling', concept: 'Sampling', oneLine: 'A sample mean varies less than single values: its spread is σ/√n.' },
  { id: 'intervals', concept: 'Confidence intervals', oneLine: 'An estimate, plus or minus its margin of error.' },
];

export const GUIDE_TIERS: Tier[] = OUTLINE.map((o) => tierOf(o.concept));
const WEIGHTS = weights(GUIDE_TIERS);

const SECTIONS: Section[] = OUTLINE.map((o, i) => ({
  id: o.id,
  title: o.concept,
  concept: o.concept,
  tier: GUIDE_TIERS[i],
  weight: WEIGHTS[i],
  one_line: o.oneLine,
  status: 'written',
  items: [],
}));

const SOURCES: Source[] = [
  { id: 'document:stat101-chapter-6', name: 'Chapter 6 slides', kind: 'PDF' },
  { id: 'document:stat101-chapter-7', name: 'Chapter 7 slides', kind: 'PDF' },
  { id: 'quiz-history', name: 'Your quiz history', kind: 'Sapling' },
];

const TITLE = 'Quiz 4: sampling and confidence intervals';
const MADE = new Date(2026, 9, 17, 9, 30, 0).toISOString();

/** The guide, as the reader receives it. */
export const CROP_GUIDE: GuideDetail = {
  id: 'sample-guide-stat101-quiz-4',
  title: TITLE,
  course_id: GUIDE_COURSE_ID,
  course_name: 'Statistics',
  course_code: 'STAT 101',
  semester: null,
  scope_kind: 'exam',
  scope_label: 'Quiz 4',
  goal: 'exam_prep',
  depth: 'standard',
  status: 'ready',
  generated_at: MADE,
  created_at: MADE,
  saved_at: null,
  new_materials: 0,
  bars: SECTIONS.map(({ title, tier, weight }) => ({ title, tier, weight })),
  // plan.py MINUTES_PER_SECTION: 5 a section at standard depth.
  counts: { sections: SECTIONS.length, blocks: 4, practice: 2, minutes: 5 * SECTIONS.length },
  content: {
    title: TITLE,
    deck: 'What the quiz covers, with the most room for what you have not got yet.',
    takeaways: [],
    sections: SECTIONS,
    sources: SOURCES,
    scope_label: 'Quiz 4',
  },
  scope_id: 'sample-stat101-quiz-4',
  due_date: QUIZ_DAY_ISO,
  use_history: true,
  read_sections: [],
  answers: {},
  feedback: null,
  mastery: Object.fromEntries(SECTIONS.map((s) => [s.concept ?? s.title, s.tier])),
};
