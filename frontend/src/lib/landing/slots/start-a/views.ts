/**
 * Each stop's real component, fed: what the app's own models make of the
 * sample semester (./term, ./history) on that stop's day. Nothing here is
 * fetched; every derivation is the app's (calendar/v2/calendarModel,
 * study/studyModel and hubModel, studyGuide, flashcards/home/
 * flashcardsModel), so the frames show what the app would.
 */
import {
  agendaOf,
  busiestWeek,
  courseColors,
  semesterLanes,
  semesterStart,
  toItems,
  weekLoads,
} from '@/components/calendar/v2/calendarModel';
import { assessmentsForCourse, dueThisWeek, examTabs, prerequisitesOf, recentActivity, upcomingOf } from '@/components/study/hubModel';
import { conceptsForCourse, examQueue, examScope, readiness, readinessBand, type Concept } from '@/components/study/studyModel';
import { tierFor } from '@/lib/graph/nodeStyle';
import { STAGE_GUIDE } from '@/lib/landing/bodies/stage/guide';
import { attemptsBy, courseEdges, courseNodesOn, FINALS_MASTERY, graphOn } from './history';
import { COURSES, MA242, MAP_WEEKS, STOP_DAY, SYLLABUS_DATES } from './term';

// ── syllabus in: the calendar ────────────────────────────────────────────────

/** The calendar's Semester view's span, as the app sets it: eight weeks. */
export const SEMESTER_WEEKS = 8;

const ITEMS = toItems(SYLLABUS_DATES, COURSES);

/** The Semester view on the first class's day, the props the calendar
 *  screen hands it: its span from the week before today's. */
export function semesterView() {
  const today = STOP_DAY.syllabus;
  const start = semesterStart(today);
  return {
    weeks: SEMESTER_WEEKS,
    loads: weekLoads(start, SEMESTER_WEEKS, ITEMS),
    lanes: semesterLanes(ITEMS, start, SEMESTER_WEEKS),
    today,
    heavyStart: busiestWeek(ITEMS, today)?.start ?? null,
  };
}

/** On a phone: the Agenda (the calendar's default view) for MA 242's
 *  syllabus, the course the page follows, through September: its problem
 *  sets and Exam 1, in the order they come (a phone's frame holds five rows,
 *  and a later span would put October's 20 under September's 29). */
export function agendaView() {
  const today = STOP_DAY.syllabus;
  const shown = ITEMS.filter((i) => i.courseId === MA242 && i.day.getMonth() === 8);
  return { ...agendaOf(shown, today), today };
}

// ── weekly quizzes: the Study hub ────────────────────────────────────────────

const MA242_COURSE = COURSES.find((c) => c.course_id === MA242)!;
const MA242_LABEL = MA242_COURSE.course_code;

/** What Exam 2 covers, as MA 242's topic outline links it: the four
 *  concepts its study guide is written over. */
const EXAM_2_OUTLINE = STAGE_GUIDE.content.sections.map((s) => ({
  node_id: `${MA242}:${s.concept}`,
  assessment_ids: ['ma-exam2'],
}));

/** MA 242 in the Study hub on the Friday of week 5: the exam tabs (Exam 2,
 *  the next ahead, selected), the readiness band over Exam 2's concepts,
 *  and the recent quizzes with the mastery each moved. */
export function hubView() {
  const today = STOP_DAY.quizzes;
  const topics = conceptsForCourse(courseNodesOn(today, MA242), courseEdges(MA242), MA242, today);
  const list = assessmentsForCourse(SYLLABUS_DATES, MA242);
  const { exams, exam } = examTabs(list, today, null);
  const upcoming = upcomingOf(list, today);
  const band = readinessBand(topics, EXAM_2_OUTLINE, exam, MA242_LABEL, today);
  return {
    today,
    courseLabel: MA242_LABEL,
    exams,
    exam,
    upcoming,
    soon: dueThisWeek(upcoming, today),
    band,
    ready: readiness(band.concepts),
    ...upNext(topics, exam),
    recent: recentActivity({ attempts: attemptsBy(today), cards: [], guides: [], topics, course: MA242_COURSE, today }),
  };
}

/** The hub's Up Next block beside the band: the head of Exam 2's study
 *  queue (as useHubView picks it, nothing clicked) and what it rests on. */
function upNext(topics: Concept[], exam: { id: string; title: string } | null) {
  const scope = examScope(topics, EXAM_2_OUTLINE, exam);
  const { queue, fallback } = examQueue(topics, scope);
  const byId = new Map(topics.map((t) => [t.id, t]));
  const focus = queue[0] ?? null;
  return { focus, prereqs: prerequisitesOf(focus, byId), masteredExam: fallback && scope ? scope.title : null };
}

// ── the map fills in: the graph at the end of each of the first weeks ───────

export { MAP_WEEKS } from './term';

/** The map at the end of week `i` (0..2), drawn on week 3's layout: week 3's
 *  nodes and edges throughout, each concept at its mastery then, and the
 *  ones no lecture had added yet in `hidden` (not drawn). With `course`,
 *  that course's part alone. */
export function mapWeek(i: number, course?: string) {
  const all = graphOn(STOP_DAY.map, course);
  const then = graphOn(MAP_WEEKS[i], course);
  const on = new Map(then.nodes.map((n) => [n.id, n]));
  const concepts = then.nodes.filter((n) => !n.is_subject_root).length;
  return {
    nodes: all.nodes.map((n) => on.get(n.id) ?? n),
    edges: all.edges,
    hidden: new Set(all.nodes.filter((n) => !on.has(n.id)).map((n) => n.id)),
    concepts,
    courses: then.nodes.length - concepts,
  };
}

// ── finals: the concepts at the end of term ──────────────────────────────────

/** MA 242's concepts at finals, in the Study hub's shape. */
export function finalsConcepts(): Concept[] {
  const nodes = courseNodesOn(STOP_DAY.finals, MA242).map((n) => {
    const m = FINALS_MASTERY[n.concept_name] ?? n.mastery_score;
    return { ...n, mastery_score: m, mastery_tier: tierFor(m), week_delta: 0 };
  });
  return conceptsForCourse(nodes, courseEdges(MA242), MA242, STOP_DAY.finals);
}

/** Each course's colour, as the app gives it (its own, else paletteFor). */
export const COURSE_COLORS = courseColors(COURSES);
