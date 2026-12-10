/**
 * The guided tours (flag `guided_onboarding`): the dashboard's welcome, and
 * one per Getting started step that opens a page. Each step points at ONE
 * thing on the page: an `explain` step says what it is and waits for Next, an
 * `act` step waits for the student to use it (the tour moves on when they
 * press it, or type in it).
 *
 * A tour can have variants, for a page that looks different by what the
 * student has (Quiz with or without concepts, an empty Calendar or not): the
 * first variant whose first target shows is the one that runs.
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

const GO = id("dashboard-getting-started-go");

const WELCOME: Tour = {
  id: "welcome",
  path: "/dashboard",
  anchor: id("dashboard-getting-started"),
  variants: [{
    steps: [
      {
        id: "hello",
        target: id("dashboard-getting-started"),
        title: "Welcome to Sapling",
        body: "Your course files become a map of concepts. Learn each one with the tutor, then quiz yourself so it sticks. Here's where to begin.",
        kind: "explain",
        center: true,
      },
      {
        id: "steps",
        target: id("dashboard-getting-started"),
        title: "Your first steps",
        body: "Do them in any order. Each one ticks itself off when you've done it.",
        kind: "explain",
        side: "left",
      },
      {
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
      },
    ],
  }],
};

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
        target: `${id("library-upload-where")} [role="radiogroup"]`,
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
          const picked = el.closest(id("library-upload-where"))?.querySelector<HTMLElement>(PICKED);
          const label = labelOf(el) || "Upload";
          const course = picked && firstLineOf(picked);
          return course
            ? `It goes in ${course}. Press “${label}”, and Sapling pulls out its concepts while you keep working.`
            : `Press “${label}”, and Sapling pulls out its concepts while you keep working.`;
        },
        kind: "act",
        backTo: "upload",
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
  body: "Type what you want to learn, like a topic from this week's lecture, and send it. The tutor teaches it one question at a time.",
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

const QUIZ: Tour = {
  id: "quiz",
  path: "/quiz",
  variants: [
    {
      steps: [
        {
          id: "proposal",
          target: id("quiz-proposal"),
          title: "A quiz picked for you",
          body: "Sapling chose a concept from your map. Pick another one on the graph, or press Adjust to change the quiz.",
          kind: "explain",
          side: "right",
          wait: "long",
        },
        {
          id: "start",
          target: id("quiz-start"),
          title: "Start when you're ready",
          body: "A few quick questions. Your answers update your map and decide what to review next.",
          kind: "act",
        },
      ],
    },
    {
      steps: [{
        id: "empty",
        target: id("quiz-empty-state"),
        title: "Quizzes come from your map",
        // The page's empty state says why (quiz/home/HomeStates.tsx), by where it sends the student.
        body: el => el.querySelector('a[href="/dashboard"]')
          ? "Add a course first. Its concepts go on your map, and quizzes are built from them."
          : el.querySelector('a[href="/library"]')
            ? "Add a file in your Library or learn a concept with the tutor first. Then come back here for a quiz."
            : "Every concept on your map is in good shape. Pick one from the list to quiz it anyway.",
        kind: "explain",
        wait: "long",
      }],
    },
  ],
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
    {
      steps: [{
        id: "import",
        target: id("calendar-import-syllabus"),
        title: "Import your syllabus",
        body: "Sapling finds every due date in it and adds them to your calendar.",
        kind: "act",
      }],
    },
  ],
};

export const TOURS: Record<TourId, Tour> = {
  welcome: WELCOME,
  file: FILE,
  tutor: TUTOR,
  quiz: QUIZ,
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
