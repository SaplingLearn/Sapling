"use client";

/**
 * `/quiz`: the quiz home (owner decision, 2026-12-08).
 *
 * One page inside the app shell, laid out like the app's other tool pages:
 * start a quiz, review what's due, and the student's past quizzes. It
 * replaces the Quiz Builder, Quiz Setup, the five "Practice from your
 * files" steps and the Quick Reviews screen; what those asked that is still
 * worth asking is in the Advanced panel.
 *
 * This component decides which course the page is on, reads its data, and
 * opens the session: every button on the page ends in `open`, which makes
 * one `POST /sessions` and goes to the session's own URL (§3.6). A session
 * has its own page, so nothing here follows a generation.
 *
 * What the URL can ask for (`lib/quizV2/entry.ts`):
 *   ?course=        the course the page opens on
 *   ?concept(s)=    the concepts the Start card and the Advanced panel open on
 *   ?start=1        open the quiz on arrival, without stopping here
 *   ?reviews=1      land on the "Review what's due" card
 *   ?from= ?return= where Back goes, here and from the quiz
 */

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { BackLink } from "@/components/BackLink";
import { ReturnBackLink } from "@/components/ReturnBackLink";
import { TopBar } from "@/components/TopBar";
import { useUser } from "@/context/UserContext";
import { createQuizV2Session } from "@/lib/quizV2/api";
import { UNNAMED_BACK, readEntry, type QuizV2Entry } from "@/lib/quizV2/entry";
import { creationFailure } from "@/lib/quizV2/refusals";
import { studyHref } from "@/lib/toolHrefs";
import { useIsNavHidden } from "@/lib/useNavHidden";
import type { QuizV2GenerateRequest } from "@/lib/quizV2/types";

import { ALL_COURSES, CoursePicker } from "../../study/CoursePicker";
import { useTermCourses } from "../../studyGuide/home/useTermCourses";
import { QuizV2Error } from "../QuizV2States";
import { HomeLoading } from "./HomeLoading";
import { LauncherHome, type StartKind } from "./LauncherHome";
import {
  defaultLength,
  defaultPreset,
  defaultSubject,
  homeHref,
  newSessionHref,
  pastSessionHref,
  questionsIn,
  quizRequest,
  subjectConcepts,
  subjectOptions,
  subjectPurpose,
} from "./launcherModel";
import { useDueReviews, useLauncherSetup, usePastQuizzes } from "./useLauncherData";

interface Failure {
  code: string;
  retryable: boolean;
  /** What was asked for, so Try again asks for the same quiz. */
  kind: StartKind;
  body: QuizV2GenerateRequest;
}

/** What stands where the home would be: a refusal, a failed read, or a wait. */
function LauncherStatus({
  failure,
  onRetry,
  onDismiss,
  setupFailed,
  onReload,
  arrived,
  ready,
}: {
  failure: Failure | null;
  onRetry: () => void;
  onDismiss: () => void;
  setupFailed: boolean;
  onReload: () => void;
  arrived: boolean;
  ready: boolean;
}) {
  if (failure) {
    return (
      <QuizV2Error code={failure.code} retryable={failure.retryable} onRetry={onRetry} onSetup={onDismiss} />
    );
  }
  if (setupFailed) return <QuizV2Error code="QUIZ_V2_SETUP_UNAVAILABLE" onRetry={onReload} />;
  if (!arrived) {
    return (
      <p role="status" className="m-0 text-md text-text-muted" data-testid="quiz-v2-opening">
        Opening your quiz…
      </p>
    );
  }
  if (ready) return null;
  return <HomeLoading />;
}

/**
 * Which course the page is on, and the courses its picker lists.
 *
 * The student's own pick wins, then the link's. A link that names concepts
 * and no course stays on every course, because the concepts say which one
 * and the course list does not. Otherwise it is the first course of the
 * term, once the list has answered.
 */
function useLauncherCourse(userId: string, entry: QuizV2Entry) {
  const term = useTermCourses(userId);
  const [picked, setPicked] = React.useState<string | null>(null);
  const linkedOnly = entry.concepts.length > 0 && !entry.courseId;
  const fallback = linkedOnly ? null : (term.courses[0]?.course_id ?? null);
  const decided = picked ?? entry.courseId;
  // The picker lists the term's courses, plus the one a link names when it
  // is the student's but from another term.
  const linkedCourse =
    entry.courseId && !term.courses.some((c) => c.course_id === entry.courseId)
      ? term.enrolled.find((c) => c.course_id === entry.courseId)
      : undefined;
  return {
    courseId: decided ?? fallback,
    /** False while the course list could still change the answer. */
    courseKnown: Boolean(decided) || linkedOnly || term.ready || term.failed,
    courses: linkedCourse ? [...term.courses, linkedCourse] : term.courses,
    pick: (id: string) => setPicked(id === ALL_COURSES ? null : id),
  };
}

export function QuizLauncher() {
  const router = useRouter();
  const params = useSearchParams();
  const { userId } = useUser();
  const entry = React.useMemo(() => readEntry(params), [params]);
  const { courseId, courseKnown, courses, pick } = useLauncherCourse(userId, entry);

  const setup = useLauncherSetup(userId, courseId, courseKnown);
  const reviews = useDueReviews(userId, courseId, courseKnown);
  const past = usePastQuizzes(userId, courseId, courseKnown);

  const [starting, setStarting] = React.useState<StartKind | null>(null);
  const [failure, setFailure] = React.useState<Failure | null>(null);
  // `?start=1`: nothing of the home is drawn until the quiz has been asked
  // for, or it turns out there is nothing to ask for.
  const [arrived, setArrived] = React.useState(!entry.start);

  // A generation is one of the twenty a student's day allows (§6.7), so one
  // request at a time, held by a ref: two presses in one frame both see the
  // same `starting` state.
  const inFlight = React.useRef(false);
  const open = React.useCallback(
    async (kind: StartKind, body: QuizV2GenerateRequest) => {
      if (!userId || inFlight.current) return;
      inFlight.current = true;
      setStarting(kind);
      setFailure(null);
      try {
        const created = await createQuizV2Session(userId, body);
        // Still in flight: this page is on its way out, and a button that
        // woke up again for a moment would build a second quiz.
        router.replace(newSessionHref(created.session_id, params, courseId));
      } catch (err) {
        inFlight.current = false;
        setFailure({ ...creationFailure(err), kind, body });
        setStarting(null);
        setArrived(true);
      }
    },
    [userId, router, params, courseId],
  );

  // `?start=1` is acted on once, however often the page re-renders.
  const autoStarted = React.useRef(false);
  React.useEffect(() => {
    if (!entry.start || autoStarted.current || setup.status !== "ready" || !setup.config) return;
    autoStarted.current = true;
    const config = setup.config;
    const length = defaultLength(config);
    const offered = subjectOptions(setup.tiles, entry.concepts, Boolean(courseId));
    const subject = defaultSubject(offered);
    const concepts = subjectConcepts(subject, setup.tiles, entry.concepts, questionsIn(config, length));
    if (concepts.length === 0) {
      // Nothing to build a quiz on: the home says so, with its ways out.
      setArrived(true);
      return;
    }
    void open(
      "auto",
      quizRequest(config, {
        courseId,
        entry: entry.entry,
        concepts,
        length,
        preset: defaultPreset(config, setup.tiles),
        purpose: subjectPurpose(subject, offered[0]?.label ?? ""),
      }),
    );
  }, [entry, setup.status, setup.config, setup.tiles, courseId, open]);

  const home = homeHref(params, courseId);
  const back = entry.back;
  const ready = setup.status === "ready" && setup.config !== null;
  const studyHidden = useIsNavHidden()("/study");

  return (
    <div className="flex min-h-full flex-col bg-bg text-md text-text" data-testid="quiz-v2-home">
      <TopBar
        title="Quiz"
        actions={
          <>
            {courses.length > 1 && (
              <CoursePicker
                courses={courses}
                value={courseId ?? ALL_COURSES}
                onChange={pick}
                allLabel={courseId ? undefined : "All courses"}
              />
            )}
            {/* Where the link came from wins; otherwise Quiz is a Study tool,
                and goes back to Study like the others (when Study is shown). */}
            {back ? (
              <BackLink href={back.href} label={back.label === UNNAMED_BACK ? "Back" : back.label} />
            ) : studyHidden ? null : (
              <ReturnBackLink href={studyHref(courseId)} label="Study" />
            )}
          </>
        }
      />
      {/* The body of a page under a TopBar, as the Study guides home has it:
          24px 32px 56px and a 24px gap, stepping down on a narrow screen.
          Centred at the bento's own width: its tiles keep their size on a
          wide screen and the space around them grows.
          `tool-enter`: the Study tools' arrival fade (globals.css). */}
      <div className="tool-enter mx-auto flex w-full max-w-320 min-w-0 flex-col gap-6 px-4 pt-4 pb-10 md:px-6 md:pt-6 md:pb-14">
        <LauncherStatus
          failure={failure}
          onRetry={() => failure && void open(failure.kind, failure.body)}
          onDismiss={() => setFailure(null)}
          setupFailed={setup.status === "failed"}
          onReload={setup.reload}
          arrived={arrived}
          ready={ready}
        />
        {ready && arrived && (
          // Kept mounted under a failure, so "Change the mix" comes back to
          // the choices the student had made.
          <div className="flex flex-col gap-6" hidden={Boolean(failure)}>
            <LauncherHome
              // A course is a different set of concepts, exams and files:
              // nothing chosen for one carries to another.
              key={courseId ?? ALL_COURSES}
              userId={userId}
              courseId={courseId}
              entry={entry}
              config={setup.config!}
              tiles={setup.tiles}
              reviews={reviews}
              past={past}
              starting={starting}
              onOpen={(kind, body) => void open(kind, body)}
              hrefFor={(sessionId) => pastSessionHref(sessionId, home)}
              covered={Boolean(failure)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
