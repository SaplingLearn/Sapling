/**
 * How the rest of the app asks for a quiz (Phase 3 step 12; spec §9.1).
 *
 * Six surfaces link into the quiz — the Study hub's Up next card and its
 * resume card, the roadmap's "Quiz this concept", the knowledge map, the
 * study guide, the notetaker — and every one of them does it with a URL.
 * This is the one place that URL is read, so "what does `?start=1` mean"
 * has a single answer rather than one per screen.
 *
 * **Parsed, never trusted.** `return` is the only parameter that can move a
 * student somewhere we did not choose, so it is accepted only as a
 * same-origin path: anything carrying a scheme, a host, or a
 * protocol-relative `//` is DROPPED rather than cleaned up. A link with an
 * `?return=https://…` is an open redirect off a page a student has every
 * reason to trust, and sanitising such a value is a game we would lose
 * eventually.
 *
 * **`start=1` means "do not stop at the quiz home".** The student has
 * already said what they want somewhere else, so the quiz is opened on
 * arrival with the home's defaults.
 */

/** Where Back goes, by the `from` the link carried (§9.1). */
export interface BackTarget {
  label: string;
  href: string;
}

/** The label of a way back whose `from` names no page we know: it reads
 *  after "Back to". A button that shows the label alone says "Back". */
export const UNNAMED_BACK = "where you were";

const KNOWN_BACK: Record<string, BackTarget> = {
  hub: { label: "Study Hub", href: "/study" },
  guide: { label: "Study Guide", href: "/study-guide" },
  tree: { label: "Knowledge Tree", href: "/tree" },
  reviews: { label: "Reviews", href: "/study" },
  builder: { label: "Quiz", href: "/quiz" },
  dashboard: { label: "Dashboard", href: "/dashboard" },
  notes: { label: "Notes", href: "/notetaker" },
};

/**
 * A page whose name is known by its PATH, not by any `from`: it wins over the
 * `from`'s label. Graph Mode lives under `/dashboard`, and its links say
 * `from=dashboard` (the session's entry), so the label must come from where
 * Back actually goes.
 */
const LABEL_BY_RETURN: Record<string, string> = {
  "/dashboard/graph": "Graph Mode",
};

/**
 * A same-origin path we are willing to navigate to.
 *
 * One leading slash and no second one. `//evil.com` is protocol-relative
 * and leaves the site; a backslash is normalised to a slash by some
 * browsers, so it is refused too rather than reasoned about.
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const path = value.trim();
  if (!path.startsWith("/")) return null;
  if (path.startsWith("//") || path.startsWith("/\\")) return null;
  if (path.includes("://")) return null;
  return path;
}

/**
 * `from` as the SESSION's entry (§3.1), which is a different vocabulary.
 *
 * The URL's `from` is a back-link category — the app has been spelling it
 * `hub`, `link`, `nav`, `tree` since #537 — while `quiz_v2_sessions.entry`
 * is a CHECK constraint over eight values. Sending one where the other is
 * expected is not a cosmetic mismatch: the insert is refused and the
 * student's quiz fails to generate at all.
 *
 * `link` and `nav` are the generic ones the existing href builders emit, so
 * the return path decides those: a link back to `/study` came from the
 * Study hub whatever its `kind` said. Anything still unknown falls to
 * `builder`, the one entry that means "the quiz's own screens".
 */
const ENTRY_BY_FROM: Record<string, string> = {
  hub: "hub_up_next",
  guide: "study_guide",
  study_guide: "study_guide",
  tree: "tree",
  reviews: "quick_review",
  quick_review: "quick_review",
  builder: "builder",
  dashboard: "dashboard",
  notes: "notes",
  files: "files",
};

const ENTRY_BY_RETURN: [string, string][] = [
  ["/study-guide", "study_guide"],
  ["/study", "hub_up_next"],
  ["/dashboard", "dashboard"],
  ["/notetaker", "notes"],
  ["/tree", "tree"],
];

export const DEFAULT_ENTRY = "builder";

export function entryFor(from: string | null, returnTo: string | null): string {
  const known = from ? ENTRY_BY_FROM[from] : undefined;
  if (known) return known;
  const path = safeReturnPath(returnTo);
  if (path) {
    for (const [prefix, entry] of ENTRY_BY_RETURN) {
      if (path === prefix || path.startsWith(`${prefix}?`) || path.startsWith(`${prefix}/`)) {
        return entry;
      }
    }
  }
  return DEFAULT_ENTRY;
}

export interface QuizV2Entry {
  /** The concepts the quiz home opens on, in the order they were asked for. */
  concepts: string[];
  /** A session to walk back into (§9.6), from the hub's resume card. */
  sessionId: string | null;
  /** The course the quiz belongs to. */
  courseId: string | null;
  /** §9.1's `?from=`, as the URL spelled it. */
  from: string | null;
  /** The same thing in §3.1's vocabulary: what the session row records. */
  entry: string;
  /** Skip the quiz home: the student already chose, somewhere else. */
  start: boolean;
  /** §16: land on the quiz home's "Review what's due" card. */
  reviews: boolean;
  /** Where Back and Leave go. */
  back: BackTarget | null;
}

/**
 * Read a quiz entry off the URL.
 *
 * `concepts` takes both spellings because the app already speaks both: a
 * deep link from one concept sends `?concept=`, and a tray of several sends
 * `?concepts=a,b`. Rejecting one of them would mean auditing every caller
 * for a difference the student cannot see.
 */
export function readEntry(params: URLSearchParams | null): QuizV2Entry {
  const get = (key: string) => params?.get(key) ?? null;
  const single = (get("concept") ?? "").trim();
  const many = (get("concepts") ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
  const concepts: string[] = [];
  for (const id of single ? [single, ...many] : many) {
    if (!concepts.includes(id)) concepts.push(id);
  }
  const from = get("from");
  return {
    concepts,
    sessionId: (get("session") ?? "").trim() || null,
    courseId: (get("course") ?? "").trim() || null,
    from,
    entry: entryFor(from, get("return")),
    start: get("start") === "1",
    reviews: get("reviews") === "1",
    back: backTarget(from, get("return")),
  };
}

/**
 * Where Back goes.
 *
 * An explicit `?return=` wins, because the surface that sent the student
 * knows where they were better than their `from` label does — the Study
 * hub's quiz buttons already send `from=link&return=/study`. With neither,
 * there is no back link at all: one pointing somewhere the student has
 * never been is worse than none.
 */
export function backTarget(
  from: string | null,
  returnTo: string | null,
): BackTarget | null {
  const known = from ? KNOWN_BACK[from] : undefined;
  const path = safeReturnPath(returnTo);
  if (path) {
    const named = LABEL_BY_RETURN[path.split(/[?#]/)[0]];
    return { label: named ?? known?.label ?? UNNAMED_BACK, href: path };
  }
  return known ?? null;
}
