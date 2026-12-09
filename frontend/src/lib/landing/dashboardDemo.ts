/**
 * Maya's dashboard: the sample student the landing page's recording of the
 * dashboard plays (components/landing-v5/bodies/stage/reel/
 * DashboardRecording). Four courses, 51 concepts, a seven-day streak, a
 * plan for today with two things done and a deadline coming, and the quiz
 * and tutor history behind one concept's card, and the plans and chats the
 * Tutor's own sidebar lists. Fixture data, never a real
 * account; typed as the dashboard's own components take it.
 *
 * Dates are kept as days before today and turned into timestamps against
 * the visitor's own clock (`dashboardDemo(now)`), so the page always reads
 * as today's: "Studied today", the week strip up to today, a deadline two
 * days out.
 */
import type { Assignment, EnrolledCourse, Session } from '@/lib/api';
import type { GraphEdge, GraphNode } from '@/lib/data';
import { tierFor } from '@/lib/graph/nodeStyle';
import type { Plan, PlanSession } from '@/lib/plans/types';
import type { AttemptSummary } from '@/lib/quiz/types';

export const DEMO_STUDENT = 'Maya';

/** The greeting the recording types (one of the app's own lines). */
export const DEMO_GREETING = `Welcome back, ${DEMO_STUDENT}`;

/** One of the dashboard's quotes, without its attribution (the app writes
 *  it after a dash, and the landing page keeps to plain punctuation). */
export const DEMO_QUOTE = 'The beautiful thing about learning is that no one can take it away from you.';

type Code = 'cs101' | 'math210' | 'bio110' | 'eng150';

interface DemoCourse {
  code: string;
  title: string;
  color: string;
}

/** The colours the app gave these courses on the recorded account. */
const COURSES: Record<Code, DemoCourse> = {
  cs101: { code: 'CS101', title: 'Introduction to Computer Science', color: '#4f86f7' },
  math210: { code: 'MATH210', title: 'Linear Algebra', color: '#f7724f' },
  bio110: { code: 'BIO110', title: 'Cell Biology', color: '#5fbf6b' },
  eng150: { code: 'ENG150', title: 'College Writing', color: '#c084fc' },
};

/** A concept: its id within the course, its name, its mastery (0..1; the
 *  tier is the app's for the score, `tierFor`) and the days since it was
 *  last studied (null: never). */
type Concept = [slug: string, name: string, mastery: number, studied: number | null];

const CONCEPTS: Record<Code, Concept[]> = {
  cs101: [
    ['variables', 'Variables and Types', 0.984, 12],
    ['controlflow', 'Control Flow', 0.6, 3],
    ['functions', 'Functions', 0.972, 6],
    ['scope', 'Scope and Lifetime', 0.956, 15],
    ['pointers', 'Pointers and Memory', 0.21, 2],
    ['arrays', 'Arrays and Strings', 0.64, 4],
    ['structs', 'Structs', 0.48, 9],
    ['dynamic', 'Dynamic Memory', 0.15, 8],
    ['files', 'File Input and Output', 0, null],
    ['recursion', 'Recursion', 0.19, 0],
    ['algorithms', 'Algorithms', 0.96, 10],
    ['complexity', 'Big-O Analysis', 0.28, 1],
    ['sorting', 'Sorting and Searching', 0.55, 5],
    ['linkedlists', 'Linked Lists', 0.52, 6],
    ['stacks', 'Stacks and Queues', 0.11, 11],
    ['hashtables', 'Hash Tables', 0, null],
    ['trees', 'Trees', 0, null],
    ['graphs', 'Graphs', 0, null],
  ],
  math210: [
    ['vectors', 'Vectors', 0.976, 14],
    ['dot', 'Dot Product and Orthogonality', 0.952, 9],
    ['systems', 'Systems of Linear Equations', 0.964, 20],
    ['elimination', 'Gaussian Elimination', 0.58, 4],
    ['matrices', 'Matrices', 0.66, 3],
    ['multiplication', 'Matrix Multiplication', 0.47, 2],
    ['inverses', 'Matrix Inverses', 0.25, 1],
    ['determinants', 'Determinants', 0.17, 0],
    ['independence', 'Linear Independence', 0.52, 5],
    ['span', 'Span and Basis', 0.27, 6],
    ['subspaces', 'Subspaces', 0.13, 7],
    ['rank', 'Rank and Nullity', 0, null],
    ['transformations', 'Linear Transformations', 0.5, 8],
    ['eigenvalues', 'Eigenvalues', 0.16, 2],
    ['eigenvectors', 'Eigenvectors', 0, null],
    ['diagonalization', 'Diagonalization', 0, null],
    ['projections', 'Orthogonal Projections', 0, null],
  ],
  bio110: [
    ['membrane', 'Cell Membrane', 0.968, 13],
    ['organelles', 'Organelles', 0.98, 18],
    ['transport', 'Membrane Transport', 0.62, 5],
    ['cytoskeleton', 'Cytoskeleton', 0.46, 16],
    ['atp', 'ATP and Energy Coupling', 0.954, 11],
    ['enzymes', 'Enzymes', 0.7, 2],
    ['mitochondria', 'Mitochondria', 0.55, 4],
    ['respiration', 'Cellular Respiration', 0.23, 1],
    ['photosynthesis', 'Photosynthesis', 0.11, 9],
    ['dna', 'DNA Replication', 0.13, 3],
    ['transcription', 'Transcription', 0.26, 0],
    ['translation', 'Translation', 0, null],
    ['regulation', 'Gene Regulation', 0, null],
    ['cellcycle', 'Cell Cycle', 0.5, 7],
    ['mitosis', 'Mitosis', 0.2, 6],
    ['meiosis', 'Meiosis', 0, null],
  ],
  // A course just added: its node, nothing in it yet.
  eng150: [],
};

/** How concepts lead into one another, within a course (the backend also
 *  sends a spoke from each course to every concept in it, added below). */
const LINKS: [Code, string, string, number, NonNullable<GraphEdge['relationship_type']>][] = [
  ['cs101', 'controlflow', 'recursion', 0.8, 'builds_on'],
  ['cs101', 'recursion', 'algorithms', 0.6, 'related'],
  ['bio110', 'membrane', 'mitochondria', 0.5, 'related'],
  ['bio110', 'mitochondria', 'dna', 0.55, 'builds_on'],
  ['cs101', 'variables', 'controlflow', 0.8, 'prerequisite'],
  ['cs101', 'controlflow', 'functions', 0.8, 'prerequisite'],
  ['cs101', 'functions', 'scope', 0.8, 'prerequisite'],
  ['cs101', 'variables', 'pointers', 0.8, 'prerequisite'],
  ['cs101', 'variables', 'arrays', 0.8, 'prerequisite'],
  ['cs101', 'pointers', 'structs', 0.8, 'prerequisite'],
  ['cs101', 'pointers', 'dynamic', 0.8, 'prerequisite'],
  ['cs101', 'arrays', 'dynamic', 0.8, 'prerequisite'],
  ['cs101', 'arrays', 'files', 0.8, 'prerequisite'],
  ['cs101', 'functions', 'recursion', 0.8, 'prerequisite'],
  ['cs101', 'controlflow', 'algorithms', 0.8, 'prerequisite'],
  ['cs101', 'algorithms', 'complexity', 0.8, 'prerequisite'],
  ['cs101', 'arrays', 'sorting', 0.8, 'prerequisite'],
  ['cs101', 'complexity', 'sorting', 0.8, 'prerequisite'],
  ['cs101', 'structs', 'linkedlists', 0.8, 'prerequisite'],
  ['cs101', 'dynamic', 'linkedlists', 0.8, 'prerequisite'],
  ['cs101', 'linkedlists', 'stacks', 0.8, 'prerequisite'],
  ['cs101', 'arrays', 'hashtables', 0.8, 'prerequisite'],
  ['cs101', 'linkedlists', 'trees', 0.8, 'prerequisite'],
  ['cs101', 'recursion', 'trees', 0.8, 'prerequisite'],
  ['cs101', 'trees', 'graphs', 0.8, 'prerequisite'],
  ['math210', 'vectors', 'dot', 0.8, 'prerequisite'],
  ['math210', 'vectors', 'systems', 0.8, 'prerequisite'],
  ['math210', 'systems', 'elimination', 0.8, 'prerequisite'],
  ['math210', 'vectors', 'matrices', 0.8, 'prerequisite'],
  ['math210', 'matrices', 'multiplication', 0.8, 'prerequisite'],
  ['math210', 'multiplication', 'inverses', 0.8, 'prerequisite'],
  ['math210', 'elimination', 'inverses', 0.8, 'prerequisite'],
  ['math210', 'multiplication', 'determinants', 0.8, 'prerequisite'],
  ['math210', 'vectors', 'independence', 0.8, 'prerequisite'],
  ['math210', 'elimination', 'independence', 0.8, 'prerequisite'],
  ['math210', 'independence', 'span', 0.8, 'prerequisite'],
  ['math210', 'span', 'subspaces', 0.8, 'prerequisite'],
  ['math210', 'subspaces', 'rank', 0.8, 'prerequisite'],
  ['math210', 'elimination', 'rank', 0.8, 'prerequisite'],
  ['math210', 'multiplication', 'transformations', 0.8, 'prerequisite'],
  ['math210', 'matrices', 'eigenvalues', 0.8, 'prerequisite'],
  ['math210', 'determinants', 'eigenvalues', 0.8, 'prerequisite'],
  ['math210', 'eigenvalues', 'eigenvectors', 0.8, 'prerequisite'],
  ['math210', 'eigenvectors', 'diagonalization', 0.8, 'prerequisite'],
  ['math210', 'dot', 'projections', 0.8, 'prerequisite'],
  ['math210', 'span', 'projections', 0.8, 'prerequisite'],
  ['bio110', 'organelles', 'membrane', 0.8, 'prerequisite'],
  ['bio110', 'membrane', 'transport', 0.8, 'prerequisite'],
  ['bio110', 'organelles', 'cytoskeleton', 0.8, 'prerequisite'],
  ['bio110', 'atp', 'enzymes', 0.8, 'prerequisite'],
  ['bio110', 'organelles', 'mitochondria', 0.8, 'prerequisite'],
  ['bio110', 'enzymes', 'respiration', 0.8, 'prerequisite'],
  ['bio110', 'atp', 'respiration', 0.8, 'prerequisite'],
  ['bio110', 'mitochondria', 'respiration', 0.8, 'prerequisite'],
  ['bio110', 'enzymes', 'photosynthesis', 0.8, 'prerequisite'],
  ['bio110', 'atp', 'photosynthesis', 0.8, 'prerequisite'],
  ['bio110', 'dna', 'transcription', 0.8, 'prerequisite'],
  ['bio110', 'transcription', 'translation', 0.8, 'prerequisite'],
  ['bio110', 'transcription', 'regulation', 0.8, 'prerequisite'],
  ['bio110', 'dna', 'cellcycle', 0.8, 'prerequisite'],
  ['bio110', 'cellcycle', 'mitosis', 0.8, 'prerequisite'],
  ['bio110', 'cytoskeleton', 'mitosis', 0.8, 'prerequisite'],
  ['bio110', 'mitosis', 'meiosis', 0.8, 'prerequisite'],
];

const DAY = 86_400_000;
const courseId = (code: Code) => `demo-course-${code}`;
const rootId = (code: Code) => `subject_root__${courseId(code)}`;
const nodeId = (code: Code, slug: string) => `demo-${code}-${slug}`;
const codes = Object.keys(COURSES) as Code[];

/** The visitor's clock, as the dashboard's dates are read against it. */
interface Clock {
  nowMs: number;
  /** Local midnight today. */
  midnight: number;
}

function clockAt(nowMs: number): Clock {
  const d = new Date(nowMs);
  d.setHours(0, 0, 0, 0);
  return { nowMs, midnight: d.getTime() };
}

/** `minutes` ago, but never before today began: today's work stays today's
 *  just after midnight too. */
const earlierToday = (c: Clock, minutes: number) => new Date(Math.max(c.midnight, c.nowMs - minutes * 60_000)).toISOString();

/** Late afternoon `days` days ago (local); today's is earlier today. */
function daysAgo(c: Clock, days: number): string {
  if (days === 0) return earlierToday(c, 150);
  const d = new Date(c.midnight);
  d.setDate(d.getDate() - days);
  d.setHours(17, 20, 0, 0);
  return d.toISOString();
}

/** Local YYYY-MM-DD, the week strip's key. */
function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function graphAt(c: Clock): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  for (const code of codes) {
    const { code: label, title, color } = COURSES[code];
    const concepts = CONCEPTS[code];
    const average = concepts.length ? concepts.reduce((sum, [, , m]) => sum + m, 0) / concepts.length : 0;
    nodes.push({
      id: rootId(code), name: `${label} - ${title}`, subject: title, color, is_subject_root: true,
      mastery_tier: 'mastered', mastery_score: average, course_id: courseId(code),
    });
    for (const [slug, name, mastery, studied] of concepts) {
      const tier = tierFor(mastery);
      nodes.push({
        id: nodeId(code, slug), name, subject: title, color, mastery_tier: tier, mastery_score: mastery,
        course_id: courseId(code), last_studied_at: studied === null ? undefined : daysAgo(c, studied),
        // The learning loop's skill graph, as the app draws it today.
        skill: tier === 'unexplored' ? null : mastery, skill_mastered: tier === 'mastered',
      });
      edges.push({ source: rootId(code), target: nodeId(code, slug), strength: 0.7, relationship_type: 'related' });
    }
  }
  for (const [code, from, to, strength, relationship_type] of LINKS) {
    edges.push({ source: nodeId(code, from), target: nodeId(code, to), strength, relationship_type });
  }
  return { nodes, edges };
}

const course = (code: Code, i: number): EnrolledCourse => ({
  enrollment_id: `demo-enrollment-${code}`, course_id: courseId(code), course_code: COURSES[code].code,
  course_name: COURSES[code].title, school: 'Sapling', department: '', color: COURSES[code].color,
  nickname: null, node_count: CONCEPTS[code].length, enrolled_at: new Date(Date.UTC(2026, 7, 20 + i)).toISOString(),
  term: 'Fall 2026',
});

function sessionsAt(c: Clock): Session[] {
  const session = (id: string, code: Code, topic: string, mode: string, started: string, ended: string, messages: number): Session => ({
    id: `demo-session-${id}`, topic, mode, course_id: courseId(code), started_at: started, ended_at: ended,
    message_count: messages, is_active: false,
  });
  return [
    session('vectors', 'math210', 'Vectors', 'expository', earlierToday(c, 55), earlierToday(c, 30), 18),
    session('recursion-today', 'cs101', 'Recursion', 'socratic', earlierToday(c, 170), earlierToday(c, 150), 14),
    session('recursion-before', 'cs101', 'Recursion', 'socratic', daysAgo(c, 3), daysAgo(c, 3), 22),
    session('eigenvalues', 'math210', 'Eigenvalues', 'socratic', daysAgo(c, 2), daysAgo(c, 2), 16),
  ];
}

function attemptsAt(c: Clock): AttemptSummary[] {
  const attempt = (id: string, code: Code, slug: string, name: string, days: number, score: number, before: number, after: number): AttemptSummary => ({
    quiz_id: `demo-quiz-${id}`, status: 'completed', concept_node_id: nodeId(code, slug), concept_name: name,
    course_id: courseId(code), score, total: 5, difficulty: 'medium', mastery_before: before, mastery_after: after,
    p_delta: Math.round((after - before) * 100) / 100, created_at: daysAgo(c, days), completed_at: daysAgo(c, days),
  });
  return [
    attempt('recursion-2', 'cs101', 'recursion', 'Recursion', 1, 3, 0.12, 0.19),
    attempt('recursion-1', 'cs101', 'recursion', 'Recursion', 4, 2, 0.08, 0.12),
    attempt('determinants', 'math210', 'determinants', 'Determinants', 0, 3, 0.11, 0.17),
    attempt('eigenvalues', 'math210', 'eigenvalues', 'Eigenvalues', 2, 2, 0.1, 0.16),
  ];
}

/** A chat as the Tutor's sidebar lists it (components/learn/tutor/
 *  sidebarModel `SidebarChat`). */
export interface DemoChat {
  id: string;
  title: string;
  courseId: string;
  when: string;
}

/** The chat the recording opens from the Eigenvalues card. */
export const DEMO_OPENED_CHAT = 'demo-chat-eigenvalues-now';

/** The plans in progress: Midterm 2 in Linear Algebra, two sessions in and
 *  on its third (Eigenvalues is in it), and the homework that is due. */
function plansAt(c: Clock): Plan[] {
  const day = (offset: number) => dayKey(c.midnight + offset * DAY + DAY / 2);
  const session = (index: number, done: boolean, next: boolean, offset: number, code: Code, slugs: string[], kind: PlanSession['kind'] = 'learn'): PlanSession => ({
    index, kind, state: done ? 'done' : next ? 'next' : 'upcoming', date: day(offset),
    concept_ids: slugs.map((s) => nodeId(code, s)), check_in: index === 1,
    session_id: done ? `demo-plan-session-${code}-${index}` : null, finished_at: done ? daysAgo(c, -offset) : null,
  });
  const plan = (id: string, code: Code, kind: Plan['target']['kind'], title: string, due: number, sessions: PlanSession[]): Plan => {
    const ids = [...new Set(sessions.flatMap((s) => s.concept_ids))];
    return {
      id: `demo-plan-${id}`, course_id: courseId(code), status: 'active', concept_ids: ids, prerequisite_ids: [], note: '',
      target: { kind, ref_id: `demo-${id}`, title, date: day(due), concept_ids: ids }, sessions,
      readiness_start: {}, readiness_end: null, created_at: daysAgo(c, 6), ended_at: null,
    };
  };
  return [
    plan('midterm-2', 'math210', 'exam', 'Midterm 2', 6, [
      session(1, true, false, -5, 'math210', ['matrices', 'multiplication']),
      session(2, true, false, -3, 'math210', ['inverses', 'determinants']),
      session(3, false, true, 0, 'math210', ['eigenvalues', 'eigenvectors']),
      session(4, false, false, 3, 'math210', ['determinants', 'eigenvalues'], 'practice_exam'),
    ]),
    plan('homework-6', 'cs101', 'assignment', 'Homework 6: Recursion', 2, [
      session(1, true, false, -3, 'cs101', ['functions', 'recursion']),
      session(2, false, true, 0, 'cs101', ['recursion']),
    ]),
  ];
}

/** The Tutor's recent chats, newest first: the one just opened, then the
 *  sessions the dashboard already shows. */
function chatsAt(c: Clock, sessions: Session[]): DemoChat[] {
  const earlier = [...sessions]
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .map((s) => ({ id: s.id, title: s.topic, courseId: s.course_id as string, when: s.started_at }));
  return [{ id: DEMO_OPENED_CHAT, title: 'Eigenvalues', courseId: courseId('math210'), when: new Date(c.nowMs).toISOString() }, ...earlier];
}

export interface DashboardDemo {
  nodes: GraphNode[];
  edges: GraphEdge[];
  courses: EnrolledCourse[];
  /** The tutor sessions: today's plan and the cards read them. */
  sessions: Session[];
  assignments: (Assignment & { due_date: string })[];
  stats: { streak: number; mastered: number; total: number; learning: number; struggling: number; unexplored: number };
  /** Days with XP this week: the streak runs through today. */
  xpDays: Set<string>;
  /** Finished quizzes, as the concept cards list them. */
  attempts: AttemptSummary[];
  /** The Tutor's own sidebar: the plans in progress and the recent chats. */
  tutor: { plans: Plan[]; chats: DemoChat[] };
}

export const DEMO_STREAK = 7;

/** Maya's dashboard against the clock at `nowMs`. */
export function dashboardDemo(nowMs: number): DashboardDemo {
  const c = clockAt(nowMs);
  const { nodes, edges } = graphAt(c);
  const concepts = nodes.filter((n) => !n.is_subject_root);
  const count = (tier: GraphNode['mastery_tier']) => concepts.filter((n) => n.mastery_tier === tier).length;
  const sessions = sessionsAt(c);
  return {
    nodes,
    edges,
    courses: codes.map(course),
    sessions,
    tutor: { plans: plansAt(c), chats: chatsAt(c, sessions) },
    assignments: [
      {
        id: 'demo-homework-6', user_id: 'demo', title: 'Homework 6: Recursion', assignment_type: 'homework',
        // Just under two days out, whatever the hour: a "2D" deadline.
        due_date: new Date(nowMs + 2 * DAY - 3_600_000).toISOString(),
        course_id: courseId('cs101'), course_code: COURSES.cs101.code, course_name: COURSES.cs101.title,
      },
    ],
    stats: {
      streak: DEMO_STREAK, total: concepts.length, mastered: count('mastered'), learning: count('learning'),
      struggling: count('struggling'), unexplored: count('unexplored'),
    },
    xpDays: new Set(Array.from({ length: DEMO_STREAK }, (_, i) => dayKey(c.midnight - i * DAY + DAY / 2))),
    attempts: attemptsAt(c),
  };
}

/** The concept the recording's pointer opens and takes to the tutor, the
 *  course code the tutor's title row names for it, and the concept today's
 *  homework is about. */
export const DEMO_OPENED = nodeId('math210', 'eigenvalues');
export const DEMO_OPENED_COURSE = COURSES.math210.code;
export const DEMO_HOMEWORK = nodeId('cs101', 'recursion');
