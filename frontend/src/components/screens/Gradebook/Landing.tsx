"use client";
import React from "react";
import { TopBar } from "@/components/TopBar";
import { FullHeightScreen } from "@/components/FullHeightScreen";
import { SemesterChips } from "@/components/Gradebook/SemesterChips";
import {
  CourseCard,
  COURSE_CARD_GRID_GAP,
  COURSE_CARD_HEIGHT,
} from "@/components/Gradebook/CourseCard";
import { useUser } from "@/context/UserContext";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { courseTermLabels, currentTerm } from "@/lib/semesters";
import { IS_TEST_MODE, now } from "@/lib/testMode";
import type { GradebookCourseSummary } from "@/lib/types";
import { SyllabusUploadFlow } from "@/components/Gradebook/SyllabusUploadFlow";
import { TranscriptModal } from "@/components/Gradebook/TranscriptModal";
import { Button, EmptyState } from "@/components/ui";
import { useCalendarConnectError } from "@/lib/useCalendarConnectError";

const SAMPLE_SEMESTERS = ["Spring 2026", "Fall 2025"];
const SAMPLE_COURSES: Record<string, GradebookCourseSummary[]> = {
  "Spring 2026": [
    {
      course_id: "sample-bio-101",
      course_code: "BIO-101",
      course_name: "Biology",
      semester: "Spring 2026",
      percent: 91.2,
      letter: "A-",
      graded_count: 8,
      total_count: 12,
    },
    {
      course_id: "sample-mat-220",
      course_code: "MAT-220",
      course_name: "Linear Algebra",
      semester: "Spring 2026",
      percent: 84.5,
      letter: "B",
      graded_count: 6,
      total_count: 10,
    },
    {
      course_id: "sample-eng-201",
      course_code: "ENG-201",
      course_name: "English Lit",
      semester: "Spring 2026",
      percent: 88.0,
      letter: "B+",
      graded_count: 4,
      total_count: 7,
    },
    {
      course_id: "sample-chem-200",
      course_code: "CHEM-200",
      course_name: "Chemistry",
      semester: "Spring 2026",
      percent: 76.3,
      letter: "C+",
      graded_count: 5,
      total_count: 9,
    },
    {
      course_id: "sample-his-101",
      course_code: "HIS-101",
      course_name: "World History",
      semester: "Spring 2026",
      percent: null,
      letter: null,
      graded_count: 0,
      total_count: 5,
    },
  ],
  "Fall 2025": [
    {
      course_id: "sample-psy-110",
      course_code: "PSY-110",
      course_name: "Intro to Psychology",
      semester: "Fall 2025",
      percent: 93.4,
      letter: "A",
      graded_count: 14,
      total_count: 14,
    },
    {
      course_id: "sample-cs-101",
      course_code: "CS-101",
      course_name: "Intro to Computer Science",
      semester: "Fall 2025",
      percent: 87.1,
      letter: "B+",
      graded_count: 11,
      total_count: 12,
    },
  ],
};

/**
 * The term chips: the student's course terms, ordered by the term list, and
 * the one selected. Until UserContext has hydrated, `userId` is '' for EVERY
 * visitor, so nothing shows: taking the logged-out branch then would put the
 * demo chips in front of a signed-in user. A signed-in user with no terms
 * sees their own empty state, never demo chips. The reads go through the read
 * cache (lib/readCache.ts), so a revisit has its chips at once.
 */
function useTerms(userId: string | null | undefined, userReady: boolean, requestedTerm: string) {
  const u = userReady && userId ? userId : null;
  const coursesRead = useRead(u ? reads.courses(u) : null);
  // The chips still work off the course terms alone if this fails or the
  // project has no terms seeded — sort_key just stops informing the order,
  // and currentTerm falls back to the local date rule.
  const semestersRead = useRead(u ? reads.semesters() : null);
  const semestersSettled = semestersRead.data !== undefined || semestersRead.error !== undefined;
  const coursesSettled = coursesRead.data !== undefined || coursesRead.error !== undefined;
  const termsLoading = !userReady || (!!u && !(coursesSettled && semestersSettled));
  const { semesters, fallback } = React.useMemo(() => {
    if (!userReady) return { semesters: [] as string[], fallback: "" };
    if (!u) return { semesters: SAMPLE_SEMESTERS, fallback: SAMPLE_SEMESTERS[0] };
    const terms = semestersRead.data?.semesters ?? [];
    const labels = courseTermLabels(coursesRead.data?.courses ?? [], terms);
    const preferred = labels.includes(requestedTerm)
      ? requestedTerm
      : // The server's current term wins (#766) — except under the frozen
        // test-mode clock (#426), which must stay authoritative so every page
        // agrees on "now"; currentTerm's default `today` is the real wall
        // clock, hence threading now().
        currentTerm(terms, new Date(now()), IS_TEST_MODE ? null : semestersRead.data?.current_term_id ?? null)?.label;
    return { semesters: labels, fallback: preferred && labels.includes(preferred) ? preferred : labels[0] ?? "" };
  }, [userReady, u, coursesRead.data, semestersRead.data, requestedTerm]);
  // A chip the student picked, for the identity that picked it: a new
  // identity (sign-out, a cleared stale session) starts from its own default.
  const [picked, setPicked] = React.useState<{ owner: string; term: string } | null>(null);
  const owner = userId ?? "";
  const selected = picked?.owner === owner && semesters.includes(picked.term) ? picked.term : fallback;
  const setSelected = React.useCallback((term: string) => setPicked({ owner, term }), [owner]);
  const colorMap = React.useMemo(() => {
    const colors: Record<string, string> = {};
    for (const c of coursesRead.data?.courses ?? []) if (c.color) colors[c.course_id] = c.color;
    return colors;
  }, [coursesRead.data]);
  return {
    semesters: termsLoading ? [] : semesters, selected: termsLoading ? "" : selected, setSelected, termsLoading,
    colorMap,
  };
}

export function GradebookLanding() {
  const { userId, userReady } = useUser();
  // Onboarding sends a student who chose Gradescope too here through the
  // Google Calendar connect; a connect that failed says so on this page.
  useCalendarConnectError();

  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [transcriptOpen, setTranscriptOpen] = React.useState(false);

  // /gradebook?semester=<label> is how the dashboard archive deep-links into a
  // past term. Read straight off location because useSearchParams() would need
  // a Suspense boundary in the route shell, which this component doesn't own.
  const [requestedTerm] = React.useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("semester") ?? "",
  );

  const { semesters, selected, setSelected, termsLoading, colorMap } = useTerms(userId, userReady, requestedTerm);
  const summary = useRead(userId && selected ? reads.gradebookSummary(userId, selected) : null);
  // SAMPLE_COURSES is the logged-out marketing preview only.
  const courses = !userId ? SAMPLE_COURSES[selected] ?? [] : summary.data?.courses ?? [];
  const termGpa = userId ? summary.data?.gpa ?? null : null;
  const loading = termsLoading || (!!userId && !!selected && summary.data === undefined && summary.error === undefined);

  const gridRef = React.useRef<HTMLDivElement>(null);

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!gridRef.current) return;
    const anchors = Array.from(
      gridRef.current.querySelectorAll<HTMLAnchorElement>("a"),
    );
    if (anchors.length === 0) return;

    // Number keys 1-9: jump to that course by position
    if (/^[1-9]$/.test(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      if (idx < anchors.length) {
        anchors[idx].focus();
        e.preventDefault();
      }
      return;
    }

    const active = document.activeElement;
    const idx = anchors.indexOf(active as HTMLAnchorElement);
    if (idx === -1) return;

    let nextIdx: number;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = Math.min(idx + 1, anchors.length - 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = Math.max(idx - 1, 0);
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = anchors.length - 1;
    } else {
      return;
    }
    anchors[nextIdx].focus();
    e.preventDefault();
  };

  if (!userReady) return null;

  return (
    <FullHeightScreen>
      <TopBar
        title="Grades"
        actions={
          <Button variant="primary" size="sm" onClick={() => setUploadOpen(true)}>
            Upload syllabus
          </Button>
        }
      />
      <main
        className="p-(--pad-xl) relative overflow-hidden flex-[1_0_auto]"
      >
        <div className="relative z-1">
        <div
          className="flex items-start justify-between gap-4 flex-wrap"
        >
          <SemesterChips
            semesters={semesters}
            selected={selected}
            onSelect={setSelected}
          />
          {userId && (
            <div className="flex items-center gap-3.5">
              {termGpa !== null && (
                <span
                  data-testid="gradebook-term-gpa"
                  className="mono text-sm tracking-[0.02em] text-text-dim"
                  title="Credit-weighted GPA for this semester"
                >
                  Term GPA{" "}
                  <strong className="text-text font-semibold">
                    {termGpa.toFixed(2)}
                  </strong>
                </span>
              )}
              <button
                type="button"
                data-testid="gradebook-transcript-open"
                className="btn py-[5px] px-3.5 text-sm"
                onClick={() => setTranscriptOpen(true)}
              >
                Transcript
              </button>
            </div>
          )}
        </div>
        {loading ? (
          <LoadingSkeleton />
        ) : courses.length === 0 ? (
          <GradebookEmptyState semesterLabel={selected} onUpload={() => setUploadOpen(true)} />
        ) : (
          <div
            ref={gridRef}
            onKeyDown={handleGridKeyDown}
            role="grid"
            aria-label="Courses"
            className="grid grid-cols-[repeat(3,_minmax(0,_1fr))]" style={{ gap: COURSE_CARD_GRID_GAP }}
          >
            {courses.map((c) => (
              <CourseCard
                key={c.course_id}
                course={c}
                variant="default"
                courseColor={colorMap[c.course_id] || "var(--accent)"}
                semester={selected}
              />
            ))}
          </div>
        )}
        </div>
      </main>

      {userId && (
        <>
          <SyllabusUploadFlow
            open={uploadOpen}
            userId={userId}
            onClose={() => setUploadOpen(false)}
          />
          <TranscriptModal
            open={transcriptOpen}
            userId={userId}
            onClose={() => setTranscriptOpen(false)}
          />
        </>
      )}
    </FullHeightScreen>
  );
}

function LoadingSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid grid-cols-[repeat(3,_minmax(0,_1fr))]" style={{ gap: COURSE_CARD_GRID_GAP }}
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="skeleton rounded-md"
          style={{ height: COURSE_CARD_HEIGHT }}
        />
      ))}
    </div>
  );
}

// The empty state itself is now the shared `ui/EmptyState` (#537) — this
// screen's private copy was the only one in the app, so the quiz's two would
// have made three. `size="hero"` is this screen's display-scale treatment,
// and it reproduces what this screen used to draw inline exactly: 56px title,
// 11px ss01 eyebrow, 17px body, and a plain `.btn--primary` at 10px/18px —
// deliberately NOT `btn--lg`, which is 1px shorter and 100 heavier. The
// values live as tokens in globals.css and are pinned in EmptyState.test.tsx.
function GradebookEmptyState({
  semesterLabel,
  onUpload,
}: {
  semesterLabel: string;
  onUpload: () => void;
}) {
  return (
    <EmptyState
      size="hero"
      eyebrow={semesterLabel || "This semester"}
      title="A blank semester, ready to plant."
      body="Drop in a syllabus and Sapling lays out every assignment, due date, and weight, so you can see what's coming, not just what already happened."
      action={
        <button
          type="button"
          className="btn btn--primary"
          data-testid="gradebook-upload-syllabus"
          onClick={onUpload}
        >
          Upload syllabus
        </button>
      }
    />
  );
}
