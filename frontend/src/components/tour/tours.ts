/**
 * The guided tours (flag `guided_onboarding`): the dashboard's pointer and
 * its welcome, and one per Getting started step that opens a page. Each step
 * points at ONE thing on the page: an `explain` step says what it is and
 * waits for Next, an `act` step waits for the student to use it (the tour
 * moves on when they press it, or type in it).
 *
 * A tour can have variants, for a page that looks different by what the
 * student has (Study with or without a course, an empty Calendar or not, a
 * Google Calendar connected or not): the first variant whose first target
 * shows is the one that runs, so a tour's steps are decided up front.
 *
 * Targets are the pages' own `data-testid`s (docs/frontend-testids.md), so a
 * renamed anchor fails the page's tests, not silently here. A step whose
 * target never shows is skipped; a tour whose every step is skipped ends
 * without having drawn anything.
 */
import type { TourId } from "./tourStore";

const id = (testId: string) => `[data-testid="${testId}"]`;

export interface TourStep {
  /** Unique within its tour. */
  id: string;
  /** CSS selector list: the first visible match is the target. */
  target: string;
  title: string;
  /** What to do or notice; given the target, for copy that names its label. */
  body: string | ((target: HTMLElement) => string);
  kind: "explain" | "act";
  /** A welcome drawn in the middle of the screen, over the whole page, with
   *  no spotlight. Its target only says the page is ready. */
  center?: boolean;
  /** For an `act` step: the control to press, inside the target. The
   *  spotlight frames the whole target (so the card never covers what it
   *  explains) and the focal point rings this. Default: the target itself. */
  press?: string;
  /** For an `act` step: a selector, inside the target, that means the page
   *  has already done it (a course it picked itself). The step is passed
   *  over: the student has nothing to do there. */
  doneWhen?: string;
  /** A step to go back to when this one's target has gone and that step's
   *  is ready again: the student backed out (closed the menu, cancelled the
   *  file picker or the dialog), so the tour picks up where they are. */
  backTo?: string;
  /** A selector still on the page while it loads (a skeleton): the step waits for it to go. */
  waitWhile?: string;
  /** How long to wait for the target before skipping the step. `long` is for a
   *  step reached after something outside the page (the system's file
   *  picker) or a notice the student must answer first. */
  wait?: "page" | "long";
  /** What the target comes out of (an upload dialog, while it reads the
   *  file): as long as this is on the page the step waits for its target
   *  with no time limit, and once it has gone without the target showing,
   *  the step is passed over at once. */
  pending?: string;
  /** For an `act` step: the page the app opens once the student has used the
   *  control. The control's own handler has run by then, and the tour has
   *  moved on (or ended). */
  thenGo?: string;
  /** The side the card prefers. Default: below, then above, right, left. */
  side?: "bottom" | "top" | "right" | "left";
  /** The card keeps to `side`: with no room there it is pinned to the
   *  screen's edge under the target, never moved round to another side
   *  (where it would land on the navigation). */
  sideOnly?: boolean;
}

export interface TourVariant {
  steps: readonly TourStep[];
}

export interface Tour {
  id: TourId;
  /** The page the tour runs on; leaving it ends the tour. */
  path: string;
  /** What the whole tour is about: once it leaves the page (the student
   *  closed it), the tour ends rather than waiting for steps inside it. */
  anchor?: string;
  variants: readonly TourVariant[];
}

export const WAIT_MS = { page: 20_000, long: 180_000 } as const;

/** The button's own words, so the copy never drifts from the label. */
const labelOf = (el: HTMLElement) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
/** A choice's first line as drawn: a course's code, without its title under it. */
const firstLineOf = (el: HTMLElement) =>
  (el.innerText || el.textContent || "").split("\n").map(t => t.trim()).find(Boolean) ?? "";

/** A course already picked in the upload dialog's course list. */
const PICKED = '[role="radio"][aria-checked="true"]';

const CARD = id("dashboard-getting-started");
const GO = id("dashboard-getting-started-go");

/** The Getting started card's next step, and the one button to press on it. */
const GO_STEP: TourStep = {
  id: "go",
  target: `[data-testid^="dashboard-getting-started-step-"][data-state="next"]`,
  press: GO,
  title: "Start here",
  body: el => {
    const go = el.querySelector<HTMLElement>(GO);
    const label = (go && labelOf(go)) || "Start";
    // Adding courses opens a dialog here, not a page with a tour of its own.
    return el.matches(id("dashboard-getting-started-step-courses"))
      ? `Press “${label}”. Pick this term's classes, so Sapling knows what you're studying.`
      : `Press “${label}”. We'll show you the rest on the next page.`;
  },
  kind: "act",
  side: "left",
};

/** What runs by itself the first time the card shows: one pointer, nothing to read through. */
const START: Tour = {
  id: "start",
  path: "/dashboard",
  anchor: CARD,
  variants: [{ steps: [GO_STEP] }],
};

/** The whole walk-through, for a student who asks for it ("Show me around"). */
const WELCOME: Tour = {
  id: "welcome",
  path: "/dashboard",
  anchor: CARD,
  variants: [{
    steps: [
      {
        id: "hello",
        target: CARD,
        title: "Welcome to Sapling",
        body: "Your course files become a map of concepts. Learn each one with the tutor, then quiz yourself so it sticks. Here's where to begin.",
        kind: "explain",
        center: true,
      },
      {
        id: "steps",
        target: CARD,
        title: "Your first steps",
        body: "Do them in any order. Each one ticks itself off when you've done it.",
        kind: "explain",
        side: "left",
      },
      GO_STEP,
    ],
  }],
};

/** The Library's upload dialog (library/UploadWhereModal.tsx). */
const UPLOAD_DIALOG = id("library-upload-where");

const FILE: Tour = {
  id: "file",
  path: "/library",
  variants: [{
    steps: [
      {
        id: "upload",
        target: id("library-upload"),
        title: "Add your first file",
        body: "Press Upload. A syllabus, lecture slides or your notes all work.",
        kind: "act",
        waitWhile: id("library-skeleton"),
      },
      {
        id: "documents",
        target: id("library-upload-documents"),
        title: "Choose a file",
        body: "Pick a PDF, Word, PowerPoint or Excel file from your computer.",
        kind: "act",
        backTo: "upload",
      },
      // Inside the dialog the whole dialog stays usable (its Cancel and folder
      // picker): TourOverlay opens the click-through hole to a modal's box.
      {
        id: "course",
        target: `${UPLOAD_DIALOG} [role="radiogroup"]`,
        title: "Pick its course",
        body: "Choose the course it's for. Sapling files it there and adds what it finds to that course's map.",
        kind: "act",
        // A course Sapling picked itself (from the file's name): nothing to do here.
        doneWhen: PICKED,
        wait: "long",
        backTo: "upload",
      },
      {
        id: "confirm",
        target: id("library-upload-confirm"),
        title: "Upload it",
        body: el => {
          const picked = el.closest(UPLOAD_DIALOG)?.querySelector<HTMLElement>(PICKED);
          const label = labelOf(el) || "Upload";
          const course = picked && firstLineOf(picked);
          return course
            ? `It goes in ${course}. Press “${label}”, and Sapling pulls out its concepts while you keep working.`
            : `Press “${label}”, and Sapling pulls out its concepts while you keep working.`;
        },
        kind: "act",
        backTo: "upload",
      },
      {
        id: "done",
        // Only once a file is in (the dialog's `data-upload`): while it reads,
        // and when every file failed, there is nothing to point at. The step
        // waits for as long as the dialog is open, and is passed over if the
        // dialog closes first.
        target: `${UPLOAD_DIALOG}[data-upload="done"] ${id("library-upload-done")}`,
        pending: UPLOAD_DIALOG,
        title: "Your file is in",
        body: "Sapling read it and added its concepts to your map. Press Done to see them.",
        kind: "act",
        // Back to the map, where the file's concepts now are.
        thenGo: "/dashboard",
      },
    ],
  }],
};

const ASK: TourStep = {
  id: "ask",
  target: id("chat-home-box"),
  // Only the message field: the course chip and "+" are not asking yet.
  press: id("chat-home-box-input"),
  title: "Ask about any concept",
  // The tour ends at the first key pressed, so it doesn't say to send.
  body: "Type what you want to learn, like a topic from this week's lecture. The tutor teaches it one question at a time.",
  kind: "act",
  // Below: above it is the page's greeting, which the card would cover.
  side: "bottom",
  wait: "long",
};

const TUTOR: Tour = {
  id: "tutor",
  path: "/learn",
  variants: [
    // Two or more courses: the course is a menu, so it is worth a step.
    {
      steps: [
        {
          id: "course",
          target: `button${id("chat-home-box-course")}`,
          title: "Pick a course",
          body: "The tutor teaches from that course's files and knows what you've already learned.",
          kind: "explain",
          side: "bottom",
          wait: "long",
        },
        ASK,
      ],
    },
    { steps: [ASK] },
  ],
};

const STUDY: Tour = {
  id: "study",
  path: "/study",
  variants: [
    {
      steps: [{
        id: "tools",
        // The three tool buttons: pressing any of them is the step done.
        target: id("study-tools"),
        title: "Pick a course and practice",
        body: "Choose a course, then open a study tool such as Flashcards.",
        kind: "act",
      }],
    },
    // No course this term: the page is its empty state, with no tools to open.
    {
      steps: [{
        id: "empty",
        target: id("study-empty"),
        title: "Add a course to start studying",
        body: "Your course unlocks a roadmap and targeted practice.",
        kind: "explain",
      }],
    },
  ],
};

/**
 * The Agenda's dates, on a calendar that has some. The step's words depend on
 * whether a date on show came from a syllabus (`data-syllabus` on the list),
 * and the tour's length on Google Calendar (`data-google` on the screen, set
 * once that is known): each is told apart here, by the first step's target,
 * so the tour never waits on a step the page doesn't have.
 */
function datesStep(google: "off" | "connected", syllabus: boolean): TourStep {
  const list = `${id("calendar-agenda")}${syllabus ? "[data-syllabus]" : ":not([data-syllabus])"}`;
  return {
    id: "dates",
    target: `${id("calendar-screen")}[data-google="${google}"] ${list}`,
    title: syllabus ? "Your syllabus dates are in" : "Your deadlines are here",
    body: syllabus
      ? "Sapling found these in your syllabus. Fix any date that looks off."
      : "Every due date shows up on this page. Fix any date that looks off.",
    kind: "explain",
  };
}

const GOOGLE_STEP: TourStep = {
  id: "google",
  target: id("calendar-google-connect"),
  title: "Sync with Google Calendar",
  body: "Connect it to see your events beside these dates, and to send your deadlines to Google.",
  kind: "explain",
};

const DEADLINES: Tour = {
  id: "deadlines",
  path: "/calendar",
  variants: [
    {
      steps: [{
        id: "import",
        // The whole empty state is framed, so the card sits below it and
        // never covers the page's own three steps.
        target: id("calendar-empty"),
        press: id("calendar-empty-import"),
        title: "Import your syllabus",
        // Short: the page's own three steps above already say how it works.
        body: "Press “Import a syllabus”. Sapling finds every due date in it.",
        kind: "act",
        side: "bottom",
        sideOnly: true,
      }],
    },
    // A quick look: the dates, then Google Calendar unless it is already connected.
    { steps: [datesStep("off", true), GOOGLE_STEP] },
    { steps: [datesStep("off", false), GOOGLE_STEP] },
    { steps: [datesStep("connected", true)] },
    { steps: [datesStep("connected", false)] },
  ],
};

export const TOURS: Record<TourId, Tour> = {
  start: START,
  welcome: WELCOME,
  file: FILE,
  tutor: TUTOR,
  study: STUDY,
  deadlines: DEADLINES,
};

/** `/library` and `/library/…` are the Library's page; `/libraryx` is not. */
export function onTourPage(pathname: string | null, tour: Tour): boolean {
  if (!pathname) return false;
  return pathname === tour.path || pathname.startsWith(`${tour.path}/`);
}

/** The control an `act` step waits for: its `press` inside the target, or the target. */
export function controlOf(step: TourStep, target: HTMLElement): HTMLElement {
  return (step.press && target.querySelector<HTMLElement>(step.press)) || target;
}

/** An `act` step the page has already done for the student: passed over. */
export function alreadyDone(step: TourStep, target: HTMLElement): boolean {
  return step.kind === "act" && !!step.doneWhen && !!target.querySelector(step.doneWhen);
}

export function bodyFor(step: TourStep, target: HTMLElement): string {
  return typeof step.body === "function" ? step.body(target) : step.body;
}
