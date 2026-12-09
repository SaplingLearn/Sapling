/**
 * Onboarding's answers as one object (the draft), what each screen needs
 * before Next, and how the draft moves between screens. Stored per account
 * through lib/onboardingDraft.ts.
 */
import type { OnboardingCourse } from "@/lib/api";
import { readOnboardingDraft } from "@/lib/onboardingDraft";
import { LAST, SCREENS, screenIndex, type ConnChoices, type ScreenId } from "./flow";
import { GOAL_OPTIONS } from "./goal";

export interface Draft {
  /** The first name to call the student by. */
  name: string;
  /** Optional; prefilled from the Google account like the first name. */
  lastName: string;
  dobM: string;
  dobD: string;
  dobY: string;
  school: "" | "bu";
  year: string;
  /** Optional: a first-year may have neither. A field of the studies screen
   * each (two at most), "" for one left empty: studies.ts withSlot. */
  majors: string[];
  minors: string[];
  courses: OnboardingCourse[];
  /** "My courses aren't listed": the save sends no courses. */
  coursesLater: boolean;
  /** The Terms and Privacy answers live only as long as the page: they are
   * never stored (forStorage), so they always belong to the text this page
   * shows, which is the version Finish sends. */
  termsEnd: boolean;
  termsOk: boolean;
  privEnd: boolean;
  privOk: boolean;
  /** Accounts to connect once the profile is saved. */
  conn: ConnChoices;
  /** The guided flow's daily goal in minutes (goal.ts); 0 = not chosen. */
  goal: number;
  screen: number;
  /** Finished chapter indexes; each one grows a cluster on the graph. */
  done: number[];
}

export const EMPTY_DRAFT: Draft = {
  name: "", lastName: "", dobM: "", dobD: "", dobY: "", school: "", year: "", majors: [], minors: [],
  courses: [], coursesLater: false,
  termsEnd: false, termsOk: false, privEnd: false, privOk: false,
  conn: {}, goal: 0, screen: 0, done: [],
};

const TERMS_SCREEN = screenIndex("terms");
const STUDIES_SCREEN = screenIndex("studies");
const NOT_AGREED = { termsEnd: false, termsOk: false, privEnd: false, privOk: false } as const;

/**
 * Which flow a stored draft's `screen` and `done` numbers count in, kept
 * beside it in storage (`flow`). A draft with no stamp is from the flow
 * before the studies screen: nine screens over six chapters, the year asked
 * for with the courses. This one is ten over seven, so from the courses on
 * every screen and chapter number means something else now.
 */
export const DRAFT_FLOW = 2;

/** What is written to storage: the draft without its Terms and Privacy
 * answers, stamped with the flow its numbers count in. */
export function forStorage(d: Draft): Draft & { flow: number } {
  return { ...d, ...NOT_AGREED, flow: DRAFT_FLOW };
}

const isList = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === "string");

function resumable(d: Draft): boolean {
  return Number.isInteger(d.screen) && d.screen >= 0 && d.screen <= LAST
    && Array.isArray(d.courses) && Array.isArray(d.done) && isList(d.majors) && isList(d.minors);
}

/**
 * A draft from the flow before the studies screen, in this one's numbers. Its
 * answers are kept. The name, birthday and school screens (and their two
 * chapters) are numbered as they were; a draft that had reached the courses or
 * gone past them resumes on the studies screen, which it has never seen, and
 * its later chapters are marked finished again as the student passes them.
 */
function fromNineScreens<T extends Draft>(d: T): T {
  if (!Number.isInteger(d.screen) || !Array.isArray(d.done)) return d;
  const studies = SCREENS[STUDIES_SCREEN].ch;
  return { ...d, screen: Math.min(d.screen, STUDIES_SCREEN), done: d.done.filter(ch => ch < studies) };
}

/** The account's saved draft, or null: none, expired, or from an older
 * onboarding shape (step/first_name), which is not resumable. One from the
 * nine-screen flow is renumbered (fromNineScreens). The Terms and Privacy are
 * agreed to again on every visit, so a draft saved past them resumes at the
 * Terms (and one saved with answers, before they stopped being stored, has
 * them dropped). */
export function loadDraft(userId: string): Draft | null {
  const saved = readOnboardingDraft(userId);
  if (!saved) return null;
  const merged = { ...EMPTY_DRAFT, ...saved, ...NOT_AGREED } as Draft & Record<string, unknown>;
  const d = saved.flow === DRAFT_FLOW ? merged : fromNineScreens(merged);
  // Only a goal the screen offers; anything else is asked again.
  d.goal = GOAL_OPTIONS.some(o => o.minutes === d.goal) ? d.goal : 0;
  // The stamp is storage's, and so were the versions older drafts kept beside those answers.
  delete d.flow;
  delete d.termsVersion;
  delete d.privacyVersion;
  return resumable(d) ? { ...d, screen: Math.min(d.screen, TERMS_SCREEN) } : null;
}

/** Whether the screen's answers let the student move on. `goal`: the guided
 * flow asks for a daily goal in the tour's place (goal.ts asksGoal). */
export function canAdvance(id: ScreenId, d: Draft, age: number | null, blocked: boolean, goal = false): boolean {
  switch (id) {
    case "tour": return !goal || d.goal > 0;
    case "name": return d.name.trim().length > 0;
    case "birthday": return !blocked && age !== null && age >= 13;
    case "school": return d.school === "bu";
    // Majors and minors are optional: a year is enough.
    case "studies": return !!d.year;
    case "courses": return d.courses.length > 0 || d.coursesLater;
    case "terms": return d.termsOk;
    case "privacy": return d.privOk;
    default: return true;
  }
}

function withChapter(done: number[], ch: number): number[] {
  return done.includes(ch) ? done : [...done, ch];
}

/** The next screen; leaving a chapter marks it finished. */
export function advance(d: Draft): Draft {
  const ni = Math.min(d.screen + 1, LAST);
  const ch = SCREENS[d.screen].ch;
  return { ...d, screen: ni, done: SCREENS[ni].ch !== ch ? withChapter(d.done, ch) : d.done };
}

/** Finishing marks the last chapter done too (the graph grows its cluster). */
export function finished(d: Draft): Draft {
  return { ...d, done: withChapter(d.done, SCREENS[d.screen].ch) };
}
