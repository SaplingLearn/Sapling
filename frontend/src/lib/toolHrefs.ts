/**
 * Where the Study tools live, in one place.
 *
 * Study Guide, Flashcards and Quiz are pages of their own, opened from the
 * Study hub (the retired `?mode=guide` / `?mode=cards` panes redirect to
 * them) — these builders
 * are what keep the hub, the Dashboard and the `?mode=` redirects pointing
 * at the same URLs.
 */

/** The Study hub, optionally opened on one course. The tools' back buttons use
 *  this, so leaving a tool returns to the course it was opened from rather
 *  than to whichever course the hub lists first. `exam` opens the hub with
 *  that exam or quiz selected in its sidebar (a Study list page's sidebar
 *  links there); it needs the course it belongs to. */
export function studyHref(courseId?: string | null, opts?: { exam?: string | null }): string {
  if (!courseId) return "/study";
  const exam = opts?.exam ? `&exam=${encodeURIComponent(opts.exam)}` : "";
  return `/study?course=${encodeURIComponent(courseId)}${exam}`;
}

/**
 * `?saved=1` opens the Study Guides home on the guides saved to the Library
 * only: where the reader's "Saved to Library" leads, since the rebuilt
 * Library (#717) lists documents alone.
 */
export const SAVED_GUIDES_PARAM = "saved";

/**
 * Where "Study Guide" goes: the Study Guides home (/study/guide), which lists
 * every class's guides. Under /study, so it is auth-gated, flag-gated
 * (hide_study) and keeps Study lit in the nav with no list of its own to
 * maintain (unlike /flashcards: see `flashcardsHref`).
 *
 * Optional `concept` / `course` mirror Quiz/Teach deep links (W8.2): Tree
 * Guide actions stamp the same concept id so the spine stays concept-scoped
 * even though Guides home does not yet open a per-concept create flow.
 */
export function studyGuideHref(opts?: {
  concept?: string | null;
  course?: string | null;
  assignment?: string | null;
  semester?: string | null;
  /** The home opens on the saved guides only. */
  saved?: boolean;
}): string {
  const p = new URLSearchParams();
  if (opts?.course) p.set("course", opts.course);
  if (opts?.concept) p.set("concept", opts.concept);
  if (opts?.assignment) p.set("assignment", opts.assignment);
  if (opts?.semester) p.set("semester", opts.semester);
  if (opts?.saved) p.set(SAVED_GUIDES_PARAM, "1");
  return p.size ? `/study/guide?${p.toString()}` : "/study/guide";
}

/** The reader's "open at the first section not read yet" marker: `?at=next`. */
export const READER_AT_PARAM = "at";
export const READER_AT_NEXT = "next";

/** One guide, in the reader; `next`: scrolled to the first section the
 *  student has not marked read (carrying on where they left off). */
export function studyGuideReaderHref(guideId: string, opts?: { next?: boolean }): string {
  const path = `/study/guide/${encodeURIComponent(guideId)}`;
  return opts?.next ? `${path}?${READER_AT_PARAM}=${READER_AT_NEXT}` : path;
}

/**
 * The deep-link marker for "START this, don't just open the tool" (the Study
 * hub's Quiz / Flashcards buttons). /quiz starts the named concept or course
 * queue; /flashcards generates cards when the named deck is empty. Each page
 * drops it from the URL once it has acted (`consumeStartParam`), so a reload
 * or a Back into the page never starts a second session.
 */
export const START_PARAM = "start";

/** The Flashcards link's concept selection: `concepts=A|B`. */
export const CONCEPTS_PARAM = "concepts";

/**
 * Concept names as one `concepts=` value: joined with "|". A "|" or a "\"
 * INSIDE a name is written with a "\" before it, so the list reads back
 * exactly (a name may hold either; "&", "," and "%" are the URL encoding's
 * to carry). A name with neither is written as it always was, so links made
 * before the escape still read the same.
 */
export function encodeConcepts(names: string[]): string {
  return names.map(name => name.replace(/[\\|]/g, "\\$&")).join("|");
}

/** The names in a `concepts=` value (see `encodeConcepts`), trimmed, blanks dropped. */
export function decodeConcepts(value: string | null | undefined): string[] {
  const text = value ?? "";
  const names: string[] = [];
  let name = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === "\\" && (next === "|" || next === "\\")) {
      // An escaped "|" or "\": part of the name.
      name += next;
      i++;
    } else if (ch === "|") {
      names.push(name);
      name = "";
    } else {
      name += ch;
    }
  }
  names.push(name);
  return names.map(x => x.trim()).filter(Boolean);
}

/**
 * How a Flashcards link that starts a review asks for its options (the Study
 * hub's Flashcards setup): `due=1` only the cards due now, `shuffle=0` in the
 * map's order, `per=3|10` new cards per concept with none, `title=` what the
 * review is called (a saved set's name). Each is written only when it is not
 * the page's own default (all cards, shuffled, 5 per concept, a title made
 * from the concepts), so a link without them reads as it always did.
 */
export const CARDS_OPTION_PARAMS = { onlyDue: "due", shuffle: "shuffle", perConcept: "per", title: "title" } as const;

export interface FlashcardsLinkOptions {
  start?: boolean;
  onlyDue?: boolean;
  shuffle?: boolean;
  perConcept?: number;
  title?: string;
}

/** Flashcards, optionally seeded with a course and a concept selection;
 *  `start` asks the page to begin (see `START_PARAM`), with the options in
 *  `CARDS_OPTION_PARAMS`.
 *
 *  /flashcards is NOT under /study, so nothing comes with the prefix: it is
 *  auth-gated by its own entry in lib/appRoutes.ts SHELL_PREFIXES (and the
 *  middleware matcher), flag-gated (hide_study) by lib/navFeatures.ts
 *  NAV_PATH_ALIASES, and keeps Study lit through `STUDY_TOOL_PATHS` below. */
export function flashcardsHref(
  courseId?: string | null,
  concepts: string[] = [],
  opts: FlashcardsLinkOptions = {},
): string {
  const p = new URLSearchParams();
  if (courseId) p.set("course", courseId);
  if (concepts.length) p.set(CONCEPTS_PARAM, encodeConcepts(concepts));
  if (opts.start) p.set(START_PARAM, "1");
  if (opts.onlyDue) p.set(CARDS_OPTION_PARAMS.onlyDue, "1");
  if (opts.shuffle === false) p.set(CARDS_OPTION_PARAMS.shuffle, "0");
  if (opts.perConcept && opts.perConcept !== 5) p.set(CARDS_OPTION_PARAMS.perConcept, String(opts.perConcept));
  if (opts.title?.trim()) p.set(CARDS_OPTION_PARAMS.title, opts.title.trim());
  return p.size ? `/flashcards?${p.toString()}` : "/flashcards";
}

/**
 * Change the current URL's query in place, with no navigation, and tell the
 * router: a NEW history entry when `push`, else the current one rewritten.
 *
 * The state argument must be null. Next patches `history.pushState` /
 * `replaceState` so that a URL edited this way reaches `useSearchParams`, but
 * it skips its own hook when handed the state it wrote itself (`__NA`), and
 * `window.history.state` is exactly that: the address bar changes while the
 * router keeps the old URL. Two things then go wrong. A page that renders
 * again from the router's params sees a `start` that was already acted on;
 * and the router writes ITS url back over the address bar on its next state
 * change, undoing the edit. Nothing is lost by passing null: Next copies its
 * own state onto the entry. (lib/quiz/useQuizSession.ts `goTo` documents the
 * same trap.)
 */
export function editUrlInPlace(url: URL, how: "push" | "replace" = "replace"): void {
  if (how === "push") window.history.pushState(null, "", url.toString());
  else window.history.replaceState(null, "", url.toString());
}

/** Drop `START_PARAM` from the current URL without a navigation. */
export function consumeStartParam(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has(START_PARAM)) return;
  url.searchParams.delete(START_PARAM);
  editUrlInPlace(url);
}

/** Pages that are Study tools rather than destinations of their own: the nav
 *  keeps Study selected while a student is in one of them. This is selection
 *  only; which flag hides each page is lib/navFeatures.ts (Quiz has its own,
 *  hide_quiz; Flashcards follows Study through NAV_PATH_ALIASES). */
export const STUDY_TOOL_PATHS = ["/quiz", "/flashcards"];
