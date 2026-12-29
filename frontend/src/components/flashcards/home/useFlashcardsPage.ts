"use client";
/**
 * The Flashcards page's state: which course it is on, what it has loaded, and
 * which of its states (the list, the set dialog over it, a review) is open. screens/Flashcards.tsx
 * renders what this returns; the rules are pure functions in pageModel.ts.
 *
 * One hook per concern, composed by `useFlashcardsPage` at the bottom:
 *
 *   useTermCourses ..... the student's courses, scoped to the active term
 *   useArrival ......... what the URL asked for, read once
 *   useCourse .......... the course the page is on (the URL's `?course=`)
 *   usePageData ........ the page's reads, the dialog's draft, the home model
 *   useSetDialog ....... the New flashcard set dialog over the list
 *   useOpenReview ...... the open review, and what leaving it refreshes
 *   useStarts .......... starting a review: from the dialog, a deck, the link
 *   useStartOnArrival .. the `start=1` deep link, acted on once
 */
import React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse } from "@/lib/api";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { CONCEPTS_PARAM, consumeStartParam } from "@/lib/toolHrefs";
import { courseInTerm, useActiveSemester } from "@/lib/useActiveSemester";
import { useReviewSession } from "../review/reviewSession";
import { useBuildSession } from "./buildSession";
import { namesInSets } from "./decksModel";
import { firstScope } from "./newSetModel";
import { useOtherCourses } from "./useOtherCourses";
import {
  deckTitle,
  draftReducer,
  homeModel,
  orderNames,
  type Card,
} from "./flashcardsModel";
import {
  arrivalDraft,
  courseAccent,
  courseLabel,
  headerPlace,
  importTopic,
  opensBuilder,
  pageGates,
  pageView,
  parseArrival,
  startBlocked,
  type Arrival,
  type OpenBuild,
  type OpenReview,
  type ReviewFrom,
} from "./pageModel";
import { useCards, useCourseConcepts, useCourseExams, useFlashcardSets } from "./useFlashcardsData";
import { useStart, type StartPlan } from "./useStart";

// ── the student's courses ────────────────────────────────────────────────────

export interface TermCourses {
  /** The student's courses in the active term (all of them when there is none). */
  courses: EnrolledCourse[];
  /** The (term-scoped) list is final: an empty one now means "no courses". */
  coursesReady: boolean;
  /** The list could not be read: `courses` is not the student's real list. */
  coursesFailed: boolean;
  reloadCourses: () => void;
  // "" = All semesters (unscoped); fetches gate on semesterReady so a stored
  // term never double-fetches (#141).
  semester: string;
  semesterReady: boolean;
}

/** The page loads the courses itself and scopes them to the active term. */
export function useTermCourses(): TermCourses {
  const { userId, userReady } = useUser();
  const [semester, , semesterReady] = useActiveSemester();
  const read = useRead(userReady && userId ? reads.courses(userId) : null);
  const all = React.useMemo(() => read.data?.courses ?? [], [read.data]);
  const failed = read.data === undefined && read.error !== undefined;
  const { reload } = read;
  const reloadCourses = React.useCallback(() => { void reload(); }, [reload]);

  const courses = React.useMemo(
    () => (semester ? all.filter(c => courseInTerm(c, semester)) : all),
    [all, semester],
  );
  return {
    courses,
    coursesReady: read.data !== undefined && semesterReady,
    coursesFailed: failed,
    reloadCourses,
    semester,
    semesterReady,
  };
}

// ── the URL, and the course ──────────────────────────────────────────────────

/** What the URL asked for on arrival. Read once: it seeds the page. From the
 *  router's params, never the address bar (see `parseArrival`). */
function useArrival(): Arrival {
  const searchParams = useSearchParams();
  const [arrival] = React.useState(() => parseArrival(searchParams));
  return arrival;
}

/**
 * The course the page is on: the URL's `?course=` (the one picked, or named in
 * the link), else the first. There is no "all courses" here, because the
 * concept map is one course's. Until the list is in, the URL's id stands, so
 * its reads can start.
 *
 * `pick` rewrites `?course=` in place, as the Study list pages' course picker
 * does (study/shell/useListShell.ts), and drops a `concepts=` selection: it
 * named the course that was left, and a reload would open the builder on it.
 */
function useCourse(courses: EnrolledCourse[], coursesReady: boolean) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const wanted = params.get("course") || "";
  const fallback = coursesReady ? courses[0] : undefined;
  const course = courses.find(c => c.course_id === wanted) ?? fallback;
  const pending = coursesReady ? "" : wanted;
  const pick = React.useCallback((id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("course", id);
    next.delete(CONCEPTS_PARAM);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }, [params, pathname, router]);
  return { course, courseId: course ? course.course_id : pending, pick };
}

/** Runs `onSwitch` when the page moves from one course to another (not when
 *  the first one arrives). */
function useOnCourseSwitch(courseId: string, onSwitch: () => void) {
  const last = React.useRef(courseId);
  const run = React.useRef(onSwitch);
  React.useEffect(() => { run.current = onSwitch; });
  React.useEffect(() => {
    const left = last.current;
    last.current = courseId;
    if (left && left !== courseId) run.current();
  }, [courseId]);
}

// ── what the page has loaded ─────────────────────────────────────────────────

interface DataInput {
  userId: string;
  courseId: string;
  courseName?: string;
  semester: string;
  semesterReady: boolean;
  now?: Date;
  /** What the URL named: the draft starts with its concepts ticked and its
   *  options set. */
  arrival: Arrival;
}

function usePageData({ userId, courseId, courseName, semester, semesterReady, now, arrival }: DataInput) {
  const today = React.useMemo(() => now ?? new Date(), [now]);
  const cards = useCards(userId, semester, semesterReady, now);
  const map = useCourseConcepts(userId, courseId, semester, semesterReady, today);
  const exams = useCourseExams(userId, courseId);
  const sets = useFlashcardSets(userId, courseId);
  const [draft, dispatch] = React.useReducer(draftReducer, arrival, arrivalDraft);
  const inSets = React.useMemo(() => namesInSets(sets.sets), [sets.sets]);
  const model = React.useMemo(
    () => homeModel({ cards: cards.cards, courseId, courseName, concepts: map.concepts, custom: draft.custom, known: inSets, now: cards.now }),
    [cards.cards, cards.now, courseId, courseName, map.concepts, draft.custom, inSets],
  );
  const conceptNames = React.useMemo(() => map.concepts.map(c => c.name), [map.concepts]);
  return { today, cards, map, exams, sets, draft, dispatch, model, conceptNames };
}

type PageData = ReturnType<typeof usePageData>;

// ── the open review ──────────────────────────────────────────────────────────

function useOpenReview(reloadCards: () => Promise<unknown>) {
  const [review, setReview] = React.useState<OpenReview | null>(null);
  /** A rating was saved in the review: the home's due counts are stale. */
  const reviewed = React.useRef(false);
  const markReviewed = React.useCallback(() => { reviewed.current = true; }, []);

  // A review started from the dialog without saving returns to it (the
  // selection is still there); any other returns to the list.
  const leaveReview = () => {
    setReview(null);
    if (!reviewed.current) return;
    reviewed.current = false;
    void reloadCards();
  };

  const removeFromDeck = (cardId: string) => {
    setReview(prev => (prev ? { ...prev, deck: prev.deck.filter(c => c.id !== cardId) } : prev));
    void reloadCards();
  };

  return { review, setReview, markReviewed, leaveReview, removeFromDeck };
}

// ── starting a review ────────────────────────────────────────────────────────

interface StartsInput {
  userId: string;
  courseId: string;
  courseName?: string;
  semester: string;
  random: () => number;
  data: PageData;
  onReview: (review: OpenReview) => void;
}

function useStarts({ userId, courseId, courseName, semester, random, data, onReview }: StartsInput) {
  const { cards, conceptNames, draft, model } = data;
  /** The deck on the home a review is being started from. */
  const [playing, setPlaying] = React.useState<string | null>(null);
  /** Where the run in flight was asked from. */
  const origin = React.useRef<ReviewFrom>("home");
  const onDeck = React.useCallback(
    (deck: Card[], title: string) => onReview({ deck, title, from: origin.current }),
    [onReview],
  );
  const starter = useStart({ userId, courseId, courseName, semester, cards, conceptNames, random, onDeck });
  const { start } = starter;

  /** The dialog's start (or the link's): the draft's selection. `title`: the
   *  name it was just saved under. */
  const startSelection = (from: ReviewFrom = "build", title?: string) => {
    origin.current = from;
    return start({
      names: orderNames(draft.selected, model.columns),
      onlyDue: model.index.showDue && draft.onlyDue,
      shuffle: draft.shuffle,
      perConcept: draft.perConcept,
      title: title ?? deckTitle(draft),
    });
  };

  /** A deck (or a mix of decks) played from the home. */
  const playFromHome = (plan: StartPlan, deckId: string | null) => {
    origin.current = "home";
    setPlaying(deckId);
    void start(plan).finally(() => setPlaying(null));
  };

  // #866 K53: GET /api/flashcards lists the due cards first in FSRS review
  // order (most at risk first), and the home keeps that order: never
  // shuffled, so stopping partway leaves the least urgent cards, not a random set.
  const playDue = () => {
    const deck = [...model.dueCards];
    if (deck.length) onReview({ deck, title: "Due today", from: "home" });
  };

  return { ...starter, playing, startSelection, playFromHome, playDue };
}

/**
 * `start=1`: once the first card load has answered (and the course list, which
 * scopes generation to the course's documents, is in), go straight to the
 * review of what the hub asked for. Once only: the marker leaves the URL
 * either way. What it starts is rebuilt every render, so the effect reaches
 * the current one by ref.
 */
function useStartOnArrival(input: {
  requested: boolean;
  ready: boolean;
  /** Nothing may be started (pageModel's `startBlocked`). */
  blocked: boolean;
  start: () => Promise<boolean>;
  /** The arrival is over: in the review, or on the home with the reason
   *  nothing started. */
  onSettled: () => void;
}) {
  const live = React.useRef(input);
  React.useEffect(() => { live.current = input; });
  const requested = React.useRef(input.requested);
  const { ready } = input;
  React.useEffect(() => {
    if (!requested.current || !ready) return;
    requested.current = false;
    consumeStartParam();
    const { blocked, start, onSettled } = live.current;
    if (blocked) { onSettled(); return; }
    start()
      .catch(err => console.error("flashcards start failed", err))
      .finally(onSettled);
  }, [ready]);
}

// ── the set dialog ───────────────────────────────────────────────────────────

/**
 * The New flashcard set dialog's state. Opened fresh, the draft takes the
 * course's own suggestion (the next exam's concepts, else the whole course's)
 * as soon as the course's concepts are in; `pickCourse` moves the page to
 * another course and keeps the dialog open for it.
 */
function useSetDialog(input: { arrival: Arrival; courseId: string; data: PageData; ready: boolean; pick: (courseId: string) => void }) {
  const { arrival, courseId, data, ready, pick } = input;
  const { dispatch, exams, map, today } = data;
  const [build, setBuild] = React.useState<OpenBuild | null>(() => (opensBuilder(arrival) ? { note: "" } : null));
  /** The next course switch is the dialog's own. */
  const staysOpen = React.useRef(false);

  const fresh = build?.fresh === true;
  React.useEffect(() => {
    if (!fresh || !ready) return;
    dispatch({ type: "scope", ...firstScope({ exams, links: map.links, concepts: map.concepts, today }) });
    setBuild({ note: "" });
  }, [fresh, ready, dispatch, exams, map.links, map.concepts, today]);

  const openNew = () => {
    dispatch({ type: "reset" });
    setBuild({ note: "", fresh: true });
  };
  const pickCourse = (id: string) => {
    if (id === courseId) return;
    staysOpen.current = true;
    pick(id);
  };
  /** The page moved to another course: what was chosen belonged to the last one. */
  const courseSwitched = () => {
    dispatch({ type: "reset" });
    setBuild(staysOpen.current ? { note: "", fresh: true } : null);
    staysOpen.current = false;
  };
  return { build, setBuild, openNew, pickCourse, courseSwitched };
}

// ── the page ─────────────────────────────────────────────────────────────────

export interface PageInput extends TermCourses {
  /** Test seam: a fixed "now" for due dates and exam countdowns. */
  now?: Date;
  /** Test seam: the shuffle's random source. */
  random: () => number;
}

export function useFlashcardsPage(input: PageInput) {
  const { courses, coursesReady, coursesFailed, reloadCourses, semester, semesterReady, random } = input;
  const { userId } = useUser();
  const arrival = useArrival();
  const { course, courseId, pick } = useCourse(courses, coursesReady);
  const courseName = course?.course_name;
  const data = usePageData({ userId, courseId, courseName, semester, semesterReady, now: input.now, arrival });
  const { cards, map, sets, draft, dispatch } = data;
  const others = useOtherCourses({ userId, courseId, courses, semester, semesterReady, cards, today: data.today });

  /** Arrived with `start=1`: nothing is shown as the home until it resolves. */
  const [arriving, setArriving] = React.useState(arrival.start);
  const { review, setReview, markReviewed, leaveReview, removeFromDeck } = useOpenReview(cards.reload);
  const starts = useStarts({ userId, courseId, courseName, semester, random, data, onReview: setReview });
  const { cancel, clearNotice, startSelection } = starts;

  // "Why nothing started" is about the selection it was said of (saving it,
  // or naming it, changes nothing about that).
  const { selected, onlyDue } = draft;
  React.useEffect(() => { clearNotice(); }, [selected, onlyDue, clearNotice]);

  const gates = pageGates(arrival, {
    cardsLoaded: cards.loaded,
    cardsLoading: cards.loading,
    cardsFailed: cards.failed,
    coursesReady,
    coursesFailed,
    mapReady: map.ready,
    setsSettled: sets.settled,
  });
  const dialog = useSetDialog({ arrival, courseId, data, ready: gates.home, pick });
  const { build, setBuild } = dialog;

  // A different course is a different map: the selection, a run in flight and
  // an open review all belong to the one that was left.
  useOnCourseSwitch(courseId, () => {
    cancel();
    dialog.courseSwitched();
    setReview(null);
    setArriving(false);
  });

  useStartOnArrival({
    requested: arrival.start,
    ready: gates.start,
    blocked: startBlocked(arrival, courseId, cards.failed),
    start: () => startSelection("link"),
    onSettled: () => setArriving(false),
  });

  const openBuild = (note = "") => {
    clearNotice();
    setBuild({ note });
  };
  /** Closes the dialog. A selection that was not saved is let go. */
  const closeBuild = () => {
    cancel();
    dispatch({ type: "reset" });
    setBuild(null);
  };
  /** The dialog's start. `title`: the set it was saved as, so the dialog is
   *  done and the review's way back is the list; null: nothing was saved, and
   *  the way back is the dialog with the selection as it was. */
  const startSet = async (title: string | null) => {
    if (title === null) await startSelection("build");
    else if (await startSelection("home", title)) closeBuild();
  };

  // A review survives a reload: it is kept while open and read back here.
  const session = useReviewSession({
    userId, courseId, requested: gates.wantsReview, ready: gates.restoreReview, cards: cards.cards, review,
    // Started from the dialog, and the dialog is coming back too: Back
    // returns to it, as before the reload.
    onRestore: (deck, title) => setReview({ deck, title, from: arrival.build ? "build" : "home" }),
    onLeave: leaveReview,
  });
  useBuildSession({
    userId, courseId, requested: gates.wantsBuild, build, draft, dispatch,
    onRestore: note => setBuild({ note }),
    onLeave: closeBuild,
  });

  const view = pageView({ review, failed: gates.failed, arriving: arriving || session.pending, ready: gates.home, build });

  return {
    ...data,
    ...starts,
    courseId,
    courseLabel: courseLabel(course),
    accent: courseAccent(course),
    pick,
    view,
    place: headerPlace(view),
    /** The set dialog, or null while it is closed. */
    build,
    openNew: () => { clearNotice(); dialog.openNew(); },
    pickCourse: dialog.pickCourse,
    others,
    /** The list's reads are in. */
    ready: gates.home,
    importTopic: importTopic(draft),
    session,
    markReviewed,
    removeFromDeck,
    leaveReview,
    openBuild,
    closeBuild,
    startSet: (title: string | null) => { void startSet(title); },
    reloadCards: () => { void cards.reload(); },
    /** "Try again" on the page that could not load. */
    retry: () => {
      if (coursesFailed) reloadCourses();
      if (cards.failed) void cards.reload();
    },
  };
}

export type FlashcardsPageState = ReturnType<typeof useFlashcardsPage>;
