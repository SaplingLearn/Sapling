"use client";

/**
 * The Study hub's Quiz tool, its More options dialog: "Quiz options" (design
 * "More options" 4a), over the hub's modal shell (../StudyModal.tsx).
 *
 * One 600px column. A header (the title, what the quiz starts from, close),
 * a body that scrolls (./QuizSetupForm.tsx: Concepts, Question mix, Copy an
 * exam's format), and a sticky footer: what the quiz will be or why it cannot
 * start (a live region), then Cancel, "Save for next time" and Start quiz
 * last. The style and the length are the hub bar's, so they are not here; the
 * dialog keeps them as the bar set them.
 *
 * Every state the setup has is here, in the body: the read in outline, a
 * failed read with Try again, a failed start with Try again (sent again as
 * it was) and "Change the mix" (back to the form, choices kept), the day's
 * limit with no Try again, and a file being read for "Copy an exam's format"
 * (nothing can close the dialog until it is read).
 *
 * Start saves what it started with (the hub's chips then say it), as the
 * session's page is gone to; "Save for next time" saves without starting.
 */

import React from "react";
import { Play } from "lucide-react";

import { useFlag } from "@/context/FlagsContext";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

import { StudyModal } from "../StudyModal";
import { QuizV2Error } from "../../quizV2/QuizV2States";
import { filesOf, twinRequest } from "../../quizV2/launcher/launcherModel";
import { useAdvancedForm } from "../../quizV2/launcher/useAdvancedForm";
import { useLibraryFiles } from "../../quizV2/launcher/useLauncherData";
import { useTwin } from "../../quizV2/launcher/useTwin";
import { QuizSetupForm } from "./QuizSetupForm";
import { SETUP_PAD, SetupFooter, SetupHeader } from "./SetupDialogFrame";
import {
  CUSTOM_PRESET,
  copySummary,
  footerSummary,
  hubSubject,
  quizBody,
  resolveQuiz,
  startsFrom,
  type QuizSettings,
} from "./quizModel";
import type { ToolContext, ToolSetupDialogProps } from "./types";
import { useQuizLaunch } from "./useQuizTool";

/** The design's dialog: one 600px column, up to 720 tall, 48 from the top. */
const WIDTH = 600;
const MAX_HEIGHT = 720;
const TOP = 48;
const PAD = SETUP_PAD;

export function QuizSetupDialog(props: ToolSetupDialogProps<QuizSettings>) {
  // While a file is read the dialog holds: Escape, the scrim and the close
  // button all wait for it (the body sets this).
  const [held, setHeld] = React.useState(false);
  const close = props.onClose;
  const onClose = React.useCallback(() => {
    if (!held) close();
  }, [held, close]);
  return (
    <StudyModal open={props.open} onClose={onClose} label="Quiz options" width={WIDTH} maxHeight={MAX_HEIGHT} top={TOP} gap={0}>
      {/* The shell pads its card; this dialog runs header and footer to the
          card's edges, so it takes that padding back. */}
      <div className="-mx-6 -my-5.5 flex min-h-0 flex-1 flex-col" data-testid="study-setup-quiz">
        <QuizSetupBody {...props} onClose={onClose} onHold={setHeld} />
      </div>
    </StudyModal>
  );
}

function Header({ ctx, onClose, closeDisabled }: { ctx: ToolContext; onClose: () => void; closeDisabled: boolean }) {
  return <SetupHeader title="Quiz options" from={startsFrom(ctx)} fromTestId="study-setup-quiz-from" onClose={onClose}
    closeDisabled={closeDisabled} closeTestId="study-setup-quiz-close" />;
}

/** The form in outline while the course's concepts are read. */
function SetupLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Getting your quiz options" className={cn(PAD, "flex flex-col gap-3 py-5")} data-testid="quiz-v2-setup-loading">
      <B className="h-3.5 w-20 rounded-xs" />
      <div className="grid grid-cols-2 gap-2">
        <B className="h-14 rounded-md" />
        <B className="h-14 rounded-md" />
      </div>
      <B className="mt-2 h-3.5 w-24 rounded-xs" />
      <div className="grid grid-cols-2 gap-2">
        <B className="h-14 rounded-md" />
        <B className="h-14 rounded-md" />
      </div>
      <B className="mt-2 h-10 rounded-md" />
    </div>
  );
}

/**
 * The dialog's choices: the saved settings it opened on, as changed. Only a
 * hand pick is the dialog's own; any other subject follows the hub's pick.
 */
function useDraft(settings: QuizSettings, ctx: ToolContext) {
  const [draft, setDraft] = React.useState<QuizSettings>(() =>
    settings.subject.kind === "own" ? settings : { ...settings, subject: hubSubject(ctx) },
  );
  // The bar's style, kept so "The style's mix" goes back to it from a custom mix.
  const [baseStyle] = React.useState(settings.preset === CUSTOM_PRESET ? null : settings.preset);
  const advanced = useAdvancedForm({
    concepts: settings.subject.kind === "own" ? settings.subject.concepts : [],
    length: "",
    preset: "",
  });
  return { draft, setDraft, baseStyle, advanced };
}

type BodyProps = ToolSetupDialogProps<QuizSettings> & { onHold: (held: boolean) => void };

/** Everything the body works out from the reads and the choices. */
function useQuizDialog({ ctx, settings, onSave, onHold }: BodyProps) {
  const { draft, setDraft, baseStyle, advanced } = useDraft(settings, ctx);
  const [copyOpen, setCopyOpen] = React.useState(false);
  // What the quiz was started with, saved as its page is gone to.
  const startedWith = React.useRef<QuizSettings | null>(null);
  const { data, entry, start } = useQuizLaunch(ctx, true, () => {
    if (startedWith.current) onSave(startedWith.current);
  });
  const config = data.status === "ready" ? data.config : null;
  const tiles = data.tiles;
  const library = useLibraryFiles(ctx.userId, draft.subject.kind === "own" || copyOpen);
  const libraryHref = useFlag("hide_library") !== "on" ? "/library" : null;
  const files = filesOf(library.documents, ctx.courseId, tiles);

  // The hand pick's concepts live in the picker's form, the rest in the draft.
  const current: QuizSettings =
    draft.subject.kind === "own"
      ? { ...draft, subject: { kind: "own", concepts: advanced.concepts.filter((id) => tiles.some((t) => t.concept_id === id)) } }
      : draft;
  const resolved = config ? resolveQuiz(current, ctx, config, tiles) : null;

  const twin = useTwin(ctx.userId, ctx.courseId, (setId) => {
    if (!config || !resolved) return;
    startedWith.current = current;
    start.open("twin", { ...twinRequest(config, setId, ctx.courseId), length: resolved.length });
  });
  React.useEffect(() => onHold(twin.reading), [twin.reading, onHold]);

  const twinFile = files.find((f) => f.id === advanced.twinFileId) ?? null;
  const busy = start.starting !== null || twin.reading;
  const blocked = copyOpen ? (twinFile ? null : "Choose a file to copy.") : (resolved?.blocked ?? null);

  const submit = () => {
    if (!config || !resolved || blocked || busy) return;
    if (copyOpen && twinFile) {
      twin.make(twinFile.id, advanced.twinKind ?? twinFile.kind);
      return;
    }
    startedWith.current = current;
    start.open("simple", quizBody(resolved, config, { courseId: ctx.courseId, entry: entry.entry }));
  };

  const summary = resolved
    ? copyOpen && twinFile ? copySummary(resolved, twinFile.name) : footerSummary(current.subject, resolved)
    : "";
  return {
    data, start, config, tiles, resolved, current, setDraft, baseStyle, advanced, copyOpen, setCopyOpen,
    library: { library: library.status, files, libraryHref }, twin, busy, blocked, submit, summary,
  };
}

function QuizSetupBody(props: BodyProps) {
  const { ctx, onSave, onClose } = props;
  const q = useQuizDialog(props);
  const header = <Header ctx={ctx} onClose={onClose} closeDisabled={q.twin.reading} />;
  if (q.start.failure) {
    return (
      <>
        {header}
        <div className={PAD}>
          <QuizV2Error code={q.start.failure.code} retryable={q.start.failure.retryable} onRetry={q.start.retry} onSetup={q.start.dismiss} />
        </div>
      </>
    );
  }
  if (!q.config || !q.resolved) {
    return (
      <>
        {header}
        {q.data.status === "failed" ? (
          <div className={PAD}>
            <QuizV2Error code="QUIZ_V2_SETUP_UNAVAILABLE" onRetry={q.data.reload} />
          </div>
        ) : (
          <SetupLoading />
        )}
      </>
    );
  }
  const resolved = q.resolved;
  return (
    <>
      {header}
      <div className={cn(PAD, "min-h-0 flex-1 overflow-auto py-5")}>
        <QuizSetupForm
          ctx={ctx}
          config={q.config}
          tiles={q.tiles}
          draft={q.current}
          resolved={resolved}
          onDraft={q.setDraft}
          baseStyle={q.baseStyle}
          advanced={q.advanced}
          {...q.library}
          copyOpen={q.copyOpen}
          onCopyOpen={q.setCopyOpen}
          reading={q.twin.reading}
        />
      </div>
      <SetupFooter note={<FooterNote reading={q.twin.reading} error={q.copyOpen ? q.twin.note : null} blocked={q.blocked} summary={q.summary} />}>
          <Button variant="ghost" onClick={onClose} disabled={q.twin.reading} data-testid="study-setup-quiz-cancel">
            Cancel
          </Button>
          <Button
            onClick={() => {
              onSave(q.current);
              onClose();
            }}
            disabled={Boolean(resolved.blocked) || q.busy}
            data-testid="study-setup-quiz-save"
          >
            Save for next time
          </Button>
          <Button variant="primary" onClick={q.submit} disabled={Boolean(q.blocked) || q.busy} className="gap-2" data-testid="quiz-v2-setup-start">
            <Play size={15} aria-hidden="true" />
            {q.twin.reading ? "Reading…" : q.start.starting ? "Starting…" : "Start quiz"}
          </Button>
      </SetupFooter>
    </>
  );
}

/**
 * The footer's one sentence, in a live region that is on screen from the
 * start: a file being read, what went wrong reading it, why Start is off, or
 * what the quiz will be.
 */
function FooterNote({ reading, error, blocked, summary }: { reading: boolean; error: string | null; blocked: string | null; summary: string }) {
  const note = reading
    ? { text: "Reading your file. This can take a minute.", testid: "quiz-v2-twin-reading", tone: "text-text-dim" }
    : error
      ? { text: error, testid: "quiz-v2-twin-error", tone: "text-err" }
      : blocked
        ? { text: blocked, testid: "quiz-v2-setup-why", tone: "text-warn" }
        : { text: summary, testid: "quiz-v2-setup-summary", tone: "text-text" };
  return (
    <p aria-live="polite" className="m-0 text-md">
      <span className={cn(note.tone)} data-testid={note.testid}>
        {note.text}
      </span>
    </p>
  );
}
