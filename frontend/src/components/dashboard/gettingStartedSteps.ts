/**
 * The dashboard's "Getting started" card (flag `guided_onboarding`): the
 * first things a new student does, in the order the app is meant to be used.
 * Each is ticked from the student's own data, never from a click, except the
 * Calendar's, which is a look: its tick is the student having opened it from
 * here.
 *
 * Pure, so every rule is tested without the page: which steps a student gets
 * (a hidden feature's step is left out), which are done, which one is next,
 * who the card is for, and what this device remembers about it.
 */

/** One step, named by what the student does. */
export type StepId = "courses" | "file" | "tutor" | "study" | "deadlines";

/**
 * What the dashboard knows about the student. `null` = not known (its read
 * failed or hasn't answered): a step is never shown as done or not done on a
 * guess, so a step whose fact is unknown is left out.
 */
export interface StepFacts {
  /** Courses this term (the dashboard's own courses read). */
  courses: number | null;
  /** Documents in the Library (GET /api/documents/user). */
  documents: number | null;
  /** Tutor sessions (the dashboard's own sessions read). */
  sessions: number | null;
  /** Completed quiz attempts (GET /api/quiz/attempts). */
  quizzes: number | null;
  /** The student has opened the Calendar from its step (CardMemory.calendarSeen). */
  calendarSeen: boolean;
}

export interface Step {
  id: StepId;
  /** The nav path whose `hide_*` flag removes the step; none = always offered. */
  path: string | null;
  /** A second nav path the step can't be done without. */
  needs?: string;
  title: string;
  /** What doing it gets the student, shown while it is the next step. */
  body: string;
  /** The button on the next step, and where it goes: a page, or the
   *  dashboard's own Courses dialog. */
  cta: string;
  href: string | null;
  /** The line under a step the moment it is first seen done. */
  doneLine: string;
  /** The nav's own icon for the step's page (lib/navFeatures.ts). */
  icon: string;
  done: boolean;
}

type StepCopy = Omit<Step, "done">;

/** The four stops, in order: bring material in, learn it, practice it, see
 * what is due. Before them, the courses, for a student who put them off at
 * setup: a step only while there are none (gettingStartedSteps). */
const STEPS: readonly StepCopy[] = [
  {
    id: "courses",
    path: null,
    title: "Add your courses",
    body: "Pick this term's classes so Sapling knows what you're studying.",
    cta: "Add courses",
    href: null,
    // Never shown: the step leaves the list once the courses are in.
    doneLine: "",
    icon: "book",
  },
  {
    id: "file",
    path: "/library",
    title: "Add your first file",
    body: "Drop in a syllabus, slides or notes. Sapling turns them into concepts on your map.",
    cta: "Go to Library",
    href: "/library",
    doneLine: "Your first file is in, and its concepts are on your map.",
    icon: "library",
  },
  {
    id: "tutor",
    path: "/learn",
    title: "Learn a concept with the tutor",
    body: "The tutor teaches from your course material, one question at a time.",
    cta: "Start a session",
    href: "/learn",
    doneLine: "First session done. Your map shows what you learned.",
    icon: "clover",
  },
  {
    id: "study",
    path: "/study",
    // Its tick is a finished quiz, so with Quiz hidden it could never be done.
    needs: "/quiz",
    title: "Practice in Study",
    body: "Pick a course and practice with a quiz, flashcards or a study guide.",
    cta: "Open Study",
    href: "/study",
    doneLine: "First quiz done. Your results shape what comes next.",
    icon: "study",
  },
  {
    id: "deadlines",
    path: "/calendar",
    title: "Check your deadlines",
    body: "See your due dates in one place, and sync them with Google Calendar.",
    cta: "Open Calendar",
    href: "/calendar",
    doneLine: "You've seen your calendar.",
    icon: "calendar",
  },
];

function doneFor(id: StepId, f: StepFacts): boolean | null {
  switch (id) {
    case "courses":
      return f.courses === null ? null : f.courses > 0;
    case "file":
      return f.documents === null ? null : f.documents > 0;
    case "tutor":
      return f.sessions === null ? null : f.sessions > 0;
    case "study":
      return f.quizzes === null ? null : f.quizzes > 0;
    case "deadlines":
      // Not from data: a syllabus upload already lists deadlines, and the
      // page would then never be shown. Opening it from here is the step.
      return f.calendarSeen;
  }
}

/**
 * The student's steps, in order: hidden features and unknown facts left out,
 * and the courses step too once there are courses (most students add them at
 * setup, and a step they never had to take is not progress to count).
 */
export function gettingStartedSteps(facts: StepFacts, isHidden: (path: string) => boolean): Step[] {
  const steps: Step[] = [];
  for (const copy of STEPS) {
    if (copy.path !== null && isHidden(copy.path)) continue;
    if (copy.needs && isHidden(copy.needs)) continue;
    const done = doneFor(copy.id, facts);
    if (done === null || (copy.id === "courses" && done)) continue;
    steps.push({ ...copy, done });
  }
  return steps;
}

/** The step to do next: the first one not done, in order. */
export function nextStep(steps: readonly Step[]): Step | null {
  return steps.find(s => !s.done) ?? null;
}

/**
 * Who the card starts for: a student who hasn't learned with the tutor or
 * finished a quiz yet. That is everyone fresh out of onboarding (a file added
 * there doesn't count against it), on whichever device they open first.
 * `null` while either fact is unknown.
 */
export function isNewStudent(facts: Pick<StepFacts, "sessions" | "quizzes">): boolean | null {
  if (facts.sessions === null || facts.quizzes === null) return null;
  return facts.sessions === 0 && facts.quizzes === 0;
}

/** What this device remembers about the card, per student. */
export interface CardMemory {
  /** The card started for this student here (it then stays until closed). */
  started: boolean;
  /** Closed: hidden for good, done or not. */
  closed: boolean;
  /** Steps already seen done, so each is celebrated once. */
  celebrated: StepId[];
  /** The Calendar was opened from its step: that step's tick. */
  calendarSeen: boolean;
}

export const EMPTY_MEMORY: CardMemory = { started: false, closed: false, celebrated: [], calendarSeen: false };

const KEY_PREFIX = "sapling.getting-started.v1:";

export function memoryKey(userId: string): string {
  return `${KEY_PREFIX}${userId}`;
}

const STEP_IDS = new Set<string>(STEPS.map(s => s.id));

/** A stored memory, or the empty one when there is none or it can't be read. */
export function parseMemory(raw: string | null): CardMemory {
  if (!raw) return EMPTY_MEMORY;
  try {
    const v = JSON.parse(raw) as Partial<CardMemory>;
    return {
      started: v.started === true,
      closed: v.closed === true,
      celebrated: Array.isArray(v.celebrated)
        ? v.celebrated.filter((id): id is StepId => typeof id === "string" && STEP_IDS.has(id))
        : [],
      calendarSeen: v.calendarSeen === true,
    };
  } catch {
    return EMPTY_MEMORY;
  }
}

/** The card shows while it has started, is not closed, and has steps. */
export function cardShows(memory: CardMemory, steps: readonly Step[]): boolean {
  return memory.started && !memory.closed && steps.length > 0;
}
