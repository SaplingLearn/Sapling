"use client";

/**
 * The courses screen: a catalog search, the courses the student picked (listed
 * under the term they will be enrolled into), a form to type a course that
 * isn't in the catalog, and a way on for a student who will add them later.
 * A student not at Boston University has no catalog: the form is all they get,
 * and the courses they type are private to them (customCourses.ts).
 *
 * On a wide window it is two columns that start level under the heading: the
 * search on the left, what the student has picked on the right, so a long
 * list of courses has the height of the page instead of pushing the search
 * off it. Narrower, they stack.
 */
import React, { useEffect, useId, useState } from "react";
import { onboardingCoursesSearch, type OnboardingCourse } from "@/lib/api";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { Button, Chip, SearchField } from "@/components/ui";
import { CustomCourseForm } from "@/components/CustomCourseForm";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { GROUP_LABEL, PANEL, Screen, ScreenHead } from "./ScreenHead";
import { onboardingCourseTerm, type CourseTermLoader } from "./term";
import { MAX_COURSES, courseTitle, customCourse, hasCustom, isCustom } from "./customCourses";

/** A line in the results box when there are no results to list. */
const LIST_NOTE = "p-4.5 text-center text-base leading-normal text-text-muted";
/** A course's code and name: the same two columns in the results and in the picked list. */
const COURSE_CODE = "mono min-w-23 text-sm font-semibold text-brand-forest";
const COURSE_NAME = "min-w-0 flex-1 text-base font-medium leading-snug text-text";
/** The line where the picked list will be, while there is nothing in it. */
const PICKED_NOTE =
  "m-0 w-full rounded-md border border-dashed border-border-strong px-4 py-2 text-base leading-snug text-text-muted min-[900px]:px-6 min-[900px]:py-10 min-[900px]:text-center";
/** One of the screen's two columns. */
const COLUMN = "flex min-w-0 flex-col items-center gap-2";

type SearchStatus = "loading" | "ok" | "error";

/** What the always-present status line reads out after each search. */
function statusLine(status: SearchStatus, count: number): string {
  if (status === "error") return "The course search didn't work.";
  if (status === "loading") return "";
  return count === 0 ? "No courses match." : `${count} course${count === 1 ? "" : "s"} found.`;
}

/** The catalog search: the API's by default, a stand-in on the dev preview. */
export type CourseSearch = (query: string) => Promise<{ courses?: OnboardingCourse[] }>;

function useCourseSearch(query: string, search: CourseSearch) {
  const [results, setResults] = useState<OnboardingCourse[]>([]);
  // The query (trimmed) the results answer. Until a new search lands, the
  // results on show are still the previous query's.
  const [resultsFor, setResultsFor] = useState<string | null>(null);
  const [status, setStatus] = useState<SearchStatus>("loading");
  const [attempt, setAttempt] = useState(0);
  // Latest query wins (#802/#769, as in ManageCoursesModal). The debounce only
  // stops a search that hasn't been SENT: a student who pauses after "cs"
  // fires that broad search, and if it lands after "cs 111" it replaces the
  // right results with twenty unrelated courses.
  const searchReq = useLatestRequest();

  useEffect(() => {
    const run = searchReq.begin();
    const q = query.trim();
    const t = setTimeout(() => {
      search(q)
        .then(r => {
          if (!run.isCurrent()) return;
          setResults(r.courses ?? []);
          setResultsFor(q);
          setStatus("ok");
        })
        .catch(() => {
          // Said as a failure with a retry, never as "no matches".
          if (!run.isCurrent()) return;
          setResults([]);
          setResultsFor(q);
          setStatus("error");
        });
    }, 200);
    return () => {
      clearTimeout(t);
      searchReq.cancel();
    };
  }, [query, attempt, searchReq, search]);

  const retry = () => {
    setStatus("loading");
    setAttempt(a => a + 1);
  };
  // What "pick the first result" picks: nothing while the results on show
  // belong to an earlier query.
  const top = resultsFor === query.trim() ? results[0] : undefined;
  return { results, top, status, retry };
}

/**
 * The name of the term the picked courses go into, once the server has said
 * it. Null until then, and for good if the call fails or there is no term:
 * the label then names no semester rather than a guessed one.
 */
function useTermLabel(load: CourseTermLoader): string | null {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load()
      .then(r => {
        if (live) setLabel(typeof r?.label === "string" ? r.label.trim() || null : null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [load]);
  return label;
}

/** The catalog's matches, each one a button that adds or removes its course. */
function Results({ results, picked, full, onToggle }: {
  results: OnboardingCourse[];
  picked: Set<string>;
  /** At the cap: only picked results (to remove) can be pressed. */
  full: boolean;
  onToggle: (c: OnboardingCourse) => void;
}) {
  return results.map(c => {
    const added = picked.has(c.id);
    return (
      <button
        key={c.id}
        type="button"
        data-testid={`onboarding-course-result-${c.id}`}
        className="flex w-full cursor-pointer items-center gap-3.5 border-0 border-b border-border bg-transparent px-4 py-2.5 text-left last:border-b-0 hover:bg-bg-subtle aria-pressed:bg-sap-100 aria-pressed:hover:bg-sap-100 disabled:cursor-not-allowed disabled:hover:bg-transparent"
        aria-pressed={added}
        disabled={full && !added}
        onClick={() => onToggle(c)}
      >
        <span className={COURSE_CODE}>{c.course_code}</span>
        <span className={COURSE_NAME}>{c.course_name}</span>
        <span className="inline-flex items-center gap-1 text-sm font-semibold text-brand-forest">
          {added && <Icon name="check" size={13} />}
          {added ? "Added" : "Add"}
        </span>
      </button>
    );
  });
}

/**
 * The courses the student has picked, under the term they belong to: a row
 * each, or one line saying what will be here (or that they are adding their
 * courses later).
 */
function PickedCourses({ term, courses, later, onRemove }: {
  term: string | null;
  courses: OnboardingCourse[];
  later: boolean;
  onRemove: (c: OnboardingCourse) => void;
}) {
  const labelId = useId();
  const some = courses.length > 0;
  return (
    <>
      <div id={labelId} className={GROUP_LABEL} data-testid="onboarding-courses-label">
        {term ? `Your ${term} courses` : "Your courses this term"}
        {some && <span className="text-text-muted"> · {courses.length}</span>}
      </div>
      {some && (
        <ul
          aria-labelledby={labelId}
          data-testid="onboarding-courses-picked"
          className={cn(PANEL, "m-0 w-full list-none overflow-hidden rounded-md p-0")}
        >
          {courses.map(c => (
            <li key={c.id} className="flex items-center gap-3.5 border-b border-border py-1 pr-2 pl-4 last:border-b-0 min-[721px]:py-0.5 min-[900px]:py-1.5">
              <span className={COURSE_CODE}>{c.course_code}</span>
              <span className={COURSE_NAME}>{c.course_name}</span>
              {isCustom(c) && <Chip>Private</Chip>}
              <button
                type="button"
                data-testid={`onboarding-course-remove-${c.id}`}
                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-text-muted hover:bg-bg-subtle hover:text-text min-[721px]:size-7"
                aria-label={`Remove ${courseTitle(c)}`}
                onClick={() => onRemove(c)}
              >
                <Icon name="x" size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* Always mounted, so a change of state is read out. */}
      <div aria-live="polite" className={cn("w-full", some && "hidden")}>
        {!some && later && (
          <p className={cn(PICKED_NOTE, "text-text-dim")} data-testid="onboarding-courses-later-note">
            You&apos;ll add your courses later, from the dashboard.
          </p>
        )}
        {!some && !later && (
          <p className={PICKED_NOTE} data-testid="onboarding-courses-empty">
            Courses you add will show up here.
          </p>
        )}
      </div>
    </>
  );
}

/** The catalog search box and its results, one control. */
function CatalogSearch({ search, picked, full, onToggle }: {
  search: CourseSearch;
  picked: Set<string>;
  full: boolean;
  onToggle: (c: OnboardingCourse) => void;
}) {
  const [query, setQuery] = useState("");
  const { results, top, status, retry } = useCourseSearch(query, search);

  // Enter picks the top result rather than leaving the screen (the flow's own
  // Enter-for-Next skips a key a control has already used). Only a result for
  // what is in the box now: before the new search lands, Enter adds nothing.
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (top && !picked.has(top.id) && !full) onToggle(top);
  };

  return (
    <>
      {/* One box: the search field and its results read as a single control. */}
      <div
        className={cn(
          PANEL,
          "w-full overflow-hidden rounded-md [transition:border-color_var(--dur-fast)_var(--ease),box-shadow_var(--dur-fast)_var(--ease)]",
          "focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-soft)]",
        )}
      >
        {/* The box draws the frame and focus ring; the field is its header row. */}
        <div className="flex h-11 border-b border-border bg-bg-input">
          {/* The side padding is the field's own, so a press anywhere in the row focuses it. */}
          <SearchField
            variant="bare"
            size="md"
            className="px-4"
            testid="onboarding-course-search"
            label="Search courses"
            value={query}
            onChange={setQuery}
            onKeyDown={onSearchKey}
            placeholder="Search by code or name, like CS 111"
          />
        </div>
        {/* A half row at the end says there is more: three and a half rows
            when the picked list sits under it, five and a half beside it. */}
        <div className="max-h-35 w-full overflow-y-auto overscroll-contain [scrollbar-width:thin] min-[900px]:max-h-55">
          <Results results={results} picked={picked} full={full} onToggle={onToggle} />
          {status === "error" && (
            <div className={LIST_NOTE} data-testid="onboarding-course-search-error">
              We couldn&apos;t search the course list.{" "}
              <Button variant="link" data-testid="onboarding-course-search-retry" onClick={retry}>
                Try again
              </Button>
            </div>
          )}
          {status === "ok" && results.length === 0 && (
            <div className={LIST_NOTE} data-testid="onboarding-course-search-empty">
              No courses match. Try the code, like &quot;MA 123&quot;, or add it yourself below.
            </div>
          )}
        </div>
      </div>
      <p className="sr-only" aria-live="polite" data-testid="onboarding-course-search-status">
        {statusLine(status, results.length)}
      </p>
    </>
  );
}

/** The onboarding scale for the typed-course form's fields. */
const CUSTOM_FIELD = "px-3 py-2 text-base placeholder:text-text-muted";

/**
 * "Add a course that isn't listed": typed courses join the picked list as the
 * student's own. Behind a link when the catalog is on the screen too.
 */
function TypedCourse({ catalog, courses, onCourses }: {
  catalog: boolean;
  courses: OnboardingCourse[];
  onCourses: (v: OnboardingCourse[]) => void;
}) {
  const [open, setOpen] = useState(!catalog);
  const [message, setMessage] = useState("");
  const formId = useId();
  const full = courses.length >= MAX_COURSES;
  const add = (code: string, name: string) => {
    const c = customCourse(code, name);
    if (!c) return false;
    if (courses.length >= MAX_COURSES) return false;
    if (hasCustom(courses, c)) {
      setMessage(`You've added ${courseTitle(c)} already.`);
      return false;
    }
    onCourses([...courses, c]);
    setMessage(`Added ${courseTitle(c)}.`);
    return true;
  };
  const form = (
    <CustomCourseForm
      testidPrefix="onboarding-custom-course"
      onAdd={add}
      disabled={full}
      message={message}
      fieldClassName={CUSTOM_FIELD}
    />
  );
  if (!catalog) {
    return (
      <>
        {form}
        <p className="m-0 w-full text-sm leading-normal text-text-dim" data-testid="onboarding-custom-course-private-note">
          Courses you add are private to you: classmates can&apos;t see or join them.
        </p>
      </>
    );
  }
  return (
    <>
      <Button
        variant="link"
        data-testid="onboarding-custom-course-toggle"
        className="mt-1.5"
        aria-expanded={open}
        aria-controls={formId}
        onClick={() => setOpen(o => !o)}
      >
        Add a course that isn&apos;t listed
      </Button>
      <div id={formId} className="w-full">
        {open && (
          <div className="flex flex-col gap-1.5">
            {form}
            <p className="m-0 text-sm leading-normal text-text-dim">
              A course you add yourself is private to you.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

export function CourseStep({
  catalog = true, courses, later, notice, search = onboardingCoursesSearch, courseTerm = onboardingCourseTerm,
  onCourses, onLater,
}: {
  /** Boston University's catalog search; off for a student at another school, who types their courses. */
  catalog?: boolean;
  courses: OnboardingCourse[];
  later: boolean;
  notice?: React.ReactNode;
  search?: CourseSearch;
  /** Loads the term the courses go into; the API's by default, a stand-in on the dev preview. */
  courseTerm?: CourseTermLoader;
  onCourses: (v: OnboardingCourse[]) => void;
  onLater: () => void;
}) {
  const term = useTermLabel(courseTerm);
  const picked = new Set(courses.map(c => c.id));
  // The save takes MAX_COURSES, catalog and typed together: at the cap a
  // course can still be removed, never added (by click or by Enter).
  const full = courses.length >= MAX_COURSES;
  const toggle = (c: OnboardingCourse) => {
    if (picked.has(c.id)) onCourses(courses.filter(x => x.id !== c.id));
    else if (!full) onCourses([...courses, c]);
  };

  return (
    <Screen>
      <ScreenHead
        title="What are you taking this term?"
        sub={catalog
          ? "Search for your courses and add them. Each one grows its own branch."
          : "Add each course with its code and name. Each one grows its own branch."}
        notice={notice}
      />
      <div className="grid w-full max-w-140 flex-[1_0_auto] content-start gap-x-8 gap-y-3.5 pt-2 min-[900px]:max-w-240 min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] min-[900px]:pt-4">
        <div className={COLUMN}>
          <div className={GROUP_LABEL}>Add your courses</div>
          {catalog && <CatalogSearch search={search} picked={picked} full={full} onToggle={toggle} />}
          {/* Always mounted, so reaching the cap is read out. */}
          <p className="m-0 w-full text-sm text-text-dim empty:hidden" aria-live="polite" data-testid="onboarding-courses-full">
            {full ? `That's ${MAX_COURSES} courses, the most you can add here. Remove one to add another.` : ""}
          </p>
          <TypedCourse catalog={catalog} courses={courses} onCourses={onCourses} />
          <Button
            variant="link"
            data-testid="onboarding-courses-later"
            className="mt-1.5"
            aria-pressed={later}
            onClick={onLater}
          >
            I&apos;ll add my courses later
          </Button>
        </div>
        <div className={COLUMN}>
          <PickedCourses term={term} courses={courses} later={later} onRemove={toggle} />
        </div>
      </div>
    </Screen>
  );
}
