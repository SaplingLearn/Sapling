/**
 * The onboarding flow's fixed shape: seven chapters over ten screens, the
 * choices on them, and the accounts the Connect step offers. Pure data, so
 * the screens, the draft and the tests share one definition.
 *
 * A stored draft keeps its place as numbers in these two lists: a change to
 * either one's order or length needs a new draft.ts DRAFT_FLOW and a rule for
 * the drafts saved before it.
 */

/** One pill each in the header's stepper, and one cluster each on the graph's plant. */
export const CHAPTERS = [
  "About you", "Your school", "Your studies", "Your courses", "Get to know Sapling", "Terms",
  "Connect your accounts",
] as const;

export const SCREENS = [
  { id: "name", ch: 0 }, { id: "birthday", ch: 0 }, { id: "school", ch: 1 }, { id: "studies", ch: 2 },
  { id: "courses", ch: 3 }, { id: "tour", ch: 4 }, { id: "features", ch: 4 }, { id: "terms", ch: 5 },
  { id: "privacy", ch: 5 }, { id: "connect", ch: 6 },
] as const;

export type ScreenId = (typeof SCREENS)[number]["id"];
export const LAST = SCREENS.length - 1;

export function screenIndex(id: ScreenId): number {
  return SCREENS.findIndex(s => s.id === id);
}

/**
 * The guided flow (flag `guided_onboarding`) has no "Get to know Sapling"
 * chapter: its two explainer screens are passed over, and the app shows the
 * student around once they are in it (the dashboard's Getting started card).
 * Every other screen keeps its number in SCREENS, so a stored draft's numbers
 * mean the same in either flow.
 */
const EXPLAINER_CHAPTER: number = CHAPTERS.indexOf("Get to know Sapling");

/** Whether a flow has the screen: the guided one has no explainer screens. */
export function inFlow(screen: number, guided: boolean): boolean {
  return !guided || SCREENS[screen].ch !== EXPLAINER_CHAPTER;
}

/** The flow's next screen after `from` (`by` 1) or the one before it (-1); `from` itself at either end. */
export function stepFrom(from: number, by: 1 | -1, guided: boolean): number {
  for (let i = from + by; i >= 0 && i <= LAST; i += by) {
    if (inFlow(i, guided)) return i;
  }
  return from;
}

/** A flow's chapters in order, as indexes into CHAPTERS: one pill each in the stepper. */
export function chaptersOf(guided: boolean): number[] {
  return CHAPTERS.map((_, ch) => ch).filter(ch => !guided || ch !== EXPLAINER_CHAPTER);
}

export const YEARS = [
  ["freshman", "Freshman"], ["sophomore", "Sophomore"], ["junior", "Junior"],
  ["senior", "Senior"], ["graduate", "Graduate"], ["other", "Other"],
] as const;

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Third field: logo height inside its tile, so logos match by visual area. */
export const OTHER_SCHOOLS = [
  ["Northeastern", "northeastern-t.png", "68%"], ["MIT", "mit-t.png", "56%"], ["Harvard", "harvard-t.png", "76%"],
  ["Boston College", "bc-t.png", "77%"], ["Tufts", "tufts-t.png", "51%"],
] as const;

/** Where a student can join the beta list (the landing's newsletter section). */
export const BETA_LIST_HREF = "/#newsletter";

export type ConnKey = "gradescope" | "gcal" | "blackboard" | "canvas" | "classroom";
export type ConnChoices = Partial<Record<ConnKey, boolean>>;

export interface Connection {
  key: ConnKey;
  name: string;
  icon: string;
  desc: string;
  /** The nav flag (#620) that hides the feature this account feeds. With it
   * on the option is left out (useHiddenConnections). */
  flag?: string;
  /**
   * What choosing it means, as [label, text] rows for the consent sheet.
   * Only the accounts Sapling can connect today have one; the rest are
   * "Coming soon". Nothing connects during onboarding itself: the choice is
   * carried out after the profile is saved (components/onboarding/profile.ts).
   */
  consent?: [string, string][];
}

export const CONNECTIONS: Connection[] = [
  {
    key: "gradescope", name: "Gradescope", icon: "gradescope.png", flag: "hide_grades",
    desc: "Sync assignment deadlines to Calendar and Learn.",
    consent: [
      ["How", "After setup, Connected accounts opens so you can sign in to Gradescope and sync matching courses."],
      ["Stores", "Assignment names and due dates. Scores are encrypted before they're saved."],
      ["Undo", "Disconnect any time in Settings → Connected accounts."],
    ],
  },
  {
    key: "gcal", name: "Google Calendar", icon: "gcal.webp", flag: "hide_calendar",
    desc: "Your events beside your deadlines.",
    consent: [
      ["How", "After setup, Google will ask for your permission. Nothing connects unless you allow it."],
      ["Uses", "Your events show on your Sapling calendar, and you can add your deadlines to Google Calendar."],
      ["Undo", "Disconnect any time on the Calendar page."],
    ],
  },
  { key: "blackboard", name: "Blackboard", icon: "blackboard.png", desc: "Materials, announcements and grades." },
  { key: "canvas", name: "Canvas", icon: "canvas.png", desc: "Materials, announcements and grades." },
  { key: "classroom", name: "Google Classroom", icon: "classroom.png", desc: "Materials, announcements and grades." },
];
