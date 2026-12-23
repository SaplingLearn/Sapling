/**
 * Onboarding's answers as one object (the draft), what each screen needs
 * before Next, and how the draft moves between screens. Stored per account
 * through lib/onboardingDraft.ts.
 */
import type { OnboardingCourse } from "@/lib/api";
import { readOnboardingDraft } from "@/lib/onboardingDraft";
import { isCustom } from "./customCourses";
import { LAST, SCREENS, screenIndex, stepFrom, type ConnChoices, type ScreenId } from "./flow";

export type School = "" | "bu" | "other";

export interface Draft {
  /** The first name to call the student by. */
  name: string;
  /** Optional; prefilled from the Google account like the first name. */
  lastName: string;
  dobM: string;
  dobD: string;
  dobY: string;
  /** Boston University (the catalog), or another school the student names. */
  school: School;
  /** The school's name as typed, for `other`; kept while the student goes back and forth. */
  schoolName: string;
  year: string;
  /** Optional: a first-year may have neither. A field of the studies screen
   * each (two at most), "" for one left empty: studies.ts withSlot. */
  majors: string[];
  minors: string[];
  /** Catalog courses and typed ones (`custom`, customCourses.ts) alike. */
  courses: OnboardingCourse[];
  /** "I'll add my courses later": the save sends no courses. */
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
  screen: number;
  /** Finished chapter indexes; each one grows a cluster on the graph. */
  done: number[];
}

export const EMPTY_DRAFT: Draft = {
  name: "", lastName: "", dobM: "", dobD: "", dobY: "", school: "", schoolName: "", year: "", majors: [], minors: [],
  courses: [], coursesLater: false,
  termsEnd: false, termsOk: false, privEnd: false, privOk: false,
  conn: {}, screen: 0, done: [],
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
export const DRAFT_FLOW = 3;
/** Flow 2 had the same screens as this one; its school was "" or "bu" and it
 * had no typed courses, so its draft is read as it is (with no school name). */
const SAME_SCREENS_FLOWS = new Set<unknown>([2, DRAFT_FLOW]);
const SCHOOLS = new Set<unknown>(["", "bu", "other"]);

/** What is written to storage: the draft without its Terms and Privacy
 * answers, stamped with the flow its numbers count in. */
export function forStorage(d: Draft): Draft & { flow: number } {
  return { ...d, ...NOT_AGREED, flow: DRAFT_FLOW };
}

const isList = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === "string");

function resumable(d: Draft): boolean {
  return Number.isInteger(d.screen) && d.screen >= 0 && d.screen <= LAST
    && SCHOOLS.has(d.school) && typeof d.schoolName === "string"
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
  const d = SAME_SCREENS_FLOWS.has(saved.flow) ? merged : fromNineScreens(merged);
  // The stamp is storage's, and so were the versions older drafts kept beside those answers.
  delete d.flow;
  delete d.termsVersion;
  delete d.privacyVersion;
  return resumable(d) ? { ...d, screen: Math.min(d.screen, TERMS_SCREEN) } : null;
}

/** Whether the screen's answers let the student move on. */
export function canAdvance(id: ScreenId, d: Draft, age: number | null, blocked: boolean): boolean {
  switch (id) {
    case "name": return d.name.trim().length > 0;
    case "birthday": return !blocked && age !== null && age >= 13;
    case "school": return d.school === "bu" || (d.school === "other" && d.schoolName.trim().length > 0);
    // Majors and minors are optional: a year is enough.
    case "studies": return !!d.year;
    case "courses": return d.courses.length > 0 || d.coursesLater;
    case "terms": return d.termsOk;
    case "privacy": return d.privOk;
    default: return true;
  }
}

/**
 * The school answer. A student who is not at Boston University has no
 * catalog: the catalog courses they picked before changing it are dropped,
 * the courses they typed are kept.
 */
export function withSchool(d: Draft, school: School): Partial<Draft> {
  return school === "other" ? { school, courses: d.courses.filter(isCustom) } : { school };
}

function withChapter(done: number[], ch: number): number[] {
  return done.includes(ch) ? done : [...done, ch];
}

/** The flow's next screen (flow.ts stepFrom: the guided flow passes over the
 * explainer screens); leaving a chapter marks it finished. */
export function advance(d: Draft, guided = false): Draft {
  const ni = stepFrom(d.screen, 1, guided);
  const ch = SCREENS[d.screen].ch;
  return { ...d, screen: ni, done: SCREENS[ni].ch !== ch ? withChapter(d.done, ch) : d.done };
}

/** Finishing marks the last chapter done too (the graph grows its cluster). */
export function finished(d: Draft): Draft {
  return { ...d, done: withChapter(d.done, SCREENS[d.screen].ch) };
}
