"use client";

/**
 * `/quiz`: the Quizzes page, a Study list page (docs/design/study-redesign/
 * list-pages-spec.md, "Quizzes"). It replaced the quiz home's bento and keeps
 * everything that home could do:
 *
 *   the green block ... the quiz the page proposes (the old Start card's
 *                       defaults): Start quiz, or Adjust, which opens the old
 *                       setup (Start card and Due for review) in a dialog;
 *                       from there Pick concepts and Copy an exam open the
 *                       Advanced panel, as before
 *   Your scores ....... the last few finished quizzes' scores
 *   the resume card ... the quiz left unfinished
 *   Past quizzes ...... finished quizzes, each to its summary; the last row
 *                       opens the Advanced panel on its concept picker
 *
 * What the URL can ask for (`lib/quizV2/entry.ts`), all kept:
 *   ?course=        the course the page opens on (the Study shell reads it)
 *   ?concept(s)=    the concepts the plan opens on; with no course, the page
 *                   moves to the first concept's course (./useQuizCourse.ts)
 *   ?start=1        open the quiz on arrival, without stopping here
 *   ?reviews=1      open on the setup dialog's "Due for review"
 *   ?from= ?return= where a quiz opened here goes back to, and a Back link
 *                   here when it is not the Study page (the header's chevron)
 *   ?session=       forwarded to the session's own URL (../QuizRoute.tsx)
 */

import React from "react";
import { useSearchParams } from "next/navigation";

import { BackLink } from "@/components/BackLink";
import { StudyListShell } from "@/components/study/shell/StudyListShell";
import { ConceptChips, NextAction, NextRow } from "@/components/study/shell/ListParts";
import { UNNAMED_BACK, readEntry, type BackTarget, type QuizV2Entry } from "@/lib/quizV2/entry";
import type { QuizV2ConceptTile, QuizV2Config, QuizV2ReviewPlan } from "@/lib/quizV2/types";

import { QuizV2Error } from "../QuizV2States";
import { AdvancedPanel } from "../launcher/AdvancedPanel";
import { homeHref, lengthTiles, pastSessionHref } from "../launcher/launcherModel";
import type { AdvancedMode } from "../launcher/useAdvancedForm";
import {
  HISTORY_ROWS,
  useDueReviews,
  useLauncherSetup,
  usePastQuizzes,
  type LauncherPast,
  type Loaded,
} from "../launcher/useLauncherData";
import { PastQuizzes, ResumeQuiz, ScoresTile } from "./PastQuizzes";
import { planSentence, planTitle, takenMeta } from "./quizListModel";
import { QuizzesLoading } from "./QuizzesLoading";
import { SetupDialog } from "./SetupDialog";
import { useQuizCourse } from "./useQuizCourse";
import { useQuizPlan, type QuizPlan } from "./useQuizPlan";
import { useQuizStart, type QuizStart } from "./useQuizStart";

/** A Back link in the header when the link that opened the page named a way
 *  back other than the Study page (the chevron's) or this page itself. */
function WayBack({ back }: { back: BackTarget | null }) {
  if (!back) return null;
  const path = back.href.split("?")[0];
  if (path === "/study" || path === "/quiz") return null;
  return <BackLink href={back.href} label={back.label === UNNAMED_BACK ? "Back" : back.label} />;
}

export function QuizzesPage() {
  const params = useSearchParams();
  const entry = React.useMemo(() => readEntry(params), [params]);
  const { shell, courseId, known, label } = useQuizCourse(entry);
  const { userId } = shell;

  const setup = useLauncherSetup(userId, courseId, known);
  const reviews = useDueReviews(userId, courseId, known);
  const past = usePastQuizzes(userId, courseId, known);
  const start = useQuizStart({ userId, courseId, entry, setup });
  const ready = setup.status === "ready" && setup.config !== null;
  const home = homeHref(params, courseId);

  return (
    <StudyListShell
      shell={shell}
      title="Quizzes"
      meta={takenMeta(label, past.ready ? past.value.history.length : null, HISTORY_ROWS)}
      actions={<WayBack back={entry.back} />}
      testId="quiz-v2-home"
    >
      <PageStatus start={start} setupFailed={setup.status === "failed"} onReload={setup.reload} ready={ready} />
      {ready && start.arrived && (
        // Kept mounted under a failure, so "Change the mix" comes back to the
        // choices the student had made.
        <div className="flex min-w-0 flex-col gap-5" hidden={Boolean(start.failure)}>
          <QuizzesBody
            // A course is a different set of concepts, exams and files:
            // nothing chosen for one carries to another.
            key={courseId ?? "all"}
            userId={userId}
            courseId={courseId}
            label={label}
            entry={entry}
            config={setup.config!}
            tiles={setup.tiles}
            reviews={reviews}
            past={past}
            start={start}
            hrefFor={(sessionId) => pastSessionHref(sessionId, home)}
          />
        </div>
      )}
    </StudyListShell>
  );
}

/** What stands where the page's sections would be: a refusal, a failed read,
 *  the wait for `?start=1`, or the sections in outline. */
function PageStatus({ start, setupFailed, onReload, ready }: {
  start: QuizStart;
  setupFailed: boolean;
  onReload: () => void;
  ready: boolean;
}) {
  if (start.failure) {
    return (
      <QuizV2Error code={start.failure.code} retryable={start.failure.retryable} onRetry={start.retry} onSetup={start.dismiss} />
    );
  }
  if (setupFailed) return <QuizV2Error code="QUIZ_V2_SETUP_UNAVAILABLE" onRetry={onReload} />;
  if (!start.arrived) {
    return (
      <p role="status" className="m-0 text-md text-text-muted" data-testid="quiz-v2-opening">
        Opening your quiz…
      </p>
    );
  }
  return ready ? null : <QuizzesLoading />;
}

interface BodyProps {
  userId: string;
  courseId: string | null;
  label: string;
  entry: QuizV2Entry;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  reviews: Loaded<QuizV2ReviewPlan | null>;
  past: Loaded<LauncherPast>;
  start: QuizStart;
  /** Where a past or unfinished session opens. */
  hrefFor: (sessionId: string) => string;
}

/** The page for one course, once its plan has been read. */
function QuizzesBody(props: BodyProps) {
  const { config, tiles, start, past } = props;
  // `?reviews=1` opens on the setup dialog, with Due for review in focus.
  const [dialog, setDialog] = React.useState<"setup" | "advanced" | null>(props.entry.reviews ? "setup" : null);
  const [dueFocus, setDueFocus] = React.useState(props.entry.reviews);
  // The Advanced panel's Cancel goes back to where it was opened from.
  const [fromSetup, setFromSetup] = React.useState(false);
  const plan = useQuizPlan({
    userId: props.userId,
    courseId: props.courseId,
    entry: props.entry,
    config,
    tiles,
    filesWanted: dialog === "advanced",
    onOpen: start.open,
  });
  const openAdvanced = (mode: AdvancedMode, fromDialog: boolean) => {
    plan.form.setMode(mode);
    setFromSetup(fromDialog);
    setDialog("advanced");
  };
  // A failure is shown in place of the page: no dialog over it.
  const covered = Boolean(start.failure);
  const busy = start.starting !== null;

  return (
    <>
      <NextRow>
        <PlanBlock plan={plan} label={props.label} start={start} onAdjust={() => setDialog("setup")} />
        <ScoresTile history={past.value.history} readAt={past.value.readAt} loading={!past.ready} />
      </NextRow>
      <ResumeQuiz found={past.value.resume} readAt={past.value.readAt} hrefFor={props.hrefFor} />
      <PastQuizzes
        history={past.value.history}
        readAt={past.value.readAt}
        loading={!past.ready}
        hrefFor={props.hrefFor}
        onBuild={() => openAdvanced("pick", false)}
      />
      {!covered && dialog === "setup" && (
        <SetupDialog
          plan={plan}
          config={config}
          courseId={props.courseId}
          reviews={props.reviews}
          start={start}
          focusDue={dueFocus}
          onAdvanced={(mode) => openAdvanced(mode, true)}
          onClose={() => {
            setDueFocus(false);
            setDialog(null);
          }}
        />
      )}
      {!covered && dialog === "advanced" && (
        <AdvancedPanel
          form={plan.form}
          tiles={tiles}
          lengths={lengthTiles(config)}
          presets={plan.presets}
          library={plan.library.status}
          files={plan.files}
          libraryHref={plan.libraryHref}
          twin={plan.twin}
          busy={busy}
          onStart={() => start.open("advanced", plan.advancedRequest())}
          onClose={() => setDialog(fromSetup ? "setup" : null)}
        />
      )}
    </>
  );
}

/** The green block: the quiz the page proposes, and its two buttons. */
function PlanBlock({ plan, label, start, onAdjust }: {
  plan: QuizPlan;
  label: string;
  start: QuizStart;
  onAdjust: () => void;
}) {
  const busy = start.starting !== null;
  return (
    <NextAction
      tool="quiz"
      label="Next quiz"
      testId="quiz-v2-start-card"
      kicker="Next quiz · moves mastery"
      title={planTitle(plan.chosen.subject, label, plan.concepts)}
      body={
        plan.blocked ? (
          // A disabled button with no reason reads as a broken page.
          <span data-testid="quiz-v2-start-why">{plan.blocked}</span>
        ) : (
          <span data-testid="quiz-v2-start-summary">
            {planSentence({
              subject: plan.chosen.subject,
              concepts: plan.concepts,
              questions: plan.questions,
              style: plan.styleName,
              minutes: plan.minutes,
            })}
          </span>
        )
      }
      chips={<ConceptChips names={plan.concepts.map((c) => c.name)} label="Concepts in this quiz" />}
      primary={{
        label: start.starting === "simple" ? "Starting…" : "Start quiz",
        onClick: () => start.open("simple", plan.request()),
        testId: "quiz-v2-start",
        disabled: Boolean(plan.blocked) || busy,
      }}
      secondary={{ label: "Adjust", onClick: onAdjust, testId: "quiz-v2-adjust", disabled: busy }}
    />
  );
}
