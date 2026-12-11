"use client";

/**
 * The Study hub's Quiz tool, its Change dialog: "Start a quiz" (design board
 * "ModalQuiz"), over the hub's modal shell (../StudyModal.tsx).
 *
 * A header (the tool's mark, the title, the course), a body that scrolls (the
 * form, ./QuizSetupForm.tsx, and "Your quiz" beside it), and a footer: what
 * the quiz will be or why it cannot start (a live region), Cancel, "Save for
 * next time", and Start quiz last.
 *
 * Every state the Quizzes page's setup has is here, in the body: the read in
 * outline, a failed read with Try again, a failed start with Try again (sent
 * again as it was) and "Change the mix" (back to the form, choices kept), the
 * day's limit with no Try again, and a file being read for "Copy an exam's
 * format" (nothing can close the dialog until it is read).
 *
 * Start saves what it started with (the hub's chips then say it), as the
 * session's page is gone to; "Save for next time" saves without starting.
 */

import React from "react";
import { CircleHelp, Play, X } from "lucide-react";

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
import { QuizSetupForm, QuizSummaryPanel } from "./QuizSetupForm";
import { quizBody, resolveQuiz, subjectPhrase, type QuizSettings } from "./quizModel";
import type { ToolSetupDialogProps } from "./types";
import { useQuizLaunch } from "./useQuizTool";

/** The design's dialog: 1040 wide, up to 852 tall, centred on a 900 high
 *  window (24 from the top). */
const WIDTH = 1040;
const MAX_HEIGHT = 852;
const TOP = 24;

export function QuizSetupDialog(props: ToolSetupDialogProps<QuizSettings>) {
  // While a file is read the dialog holds: Escape, the scrim and the close
  // button all wait for it (the body sets this).
  const [held, setHeld] = React.useState(false);
  const close = props.onClose;
  const onClose = React.useCallback(() => {
    if (!held) close();
  }, [held, close]);
  return (
    <StudyModal open={props.open} onClose={onClose} label="Start a quiz" width={WIDTH} maxHeight={MAX_HEIGHT} top={TOP} gap={0}>
      {/* The shell pads its card; this dialog runs header and footer to the
          card's edges, so it takes that padding back. */}
      <div className="-mx-6 -my-5.5 flex min-h-0 flex-1 flex-col" data-testid="study-setup-quiz">
        <QuizSetupBody {...props} onClose={onClose} onHold={setHeld} />
      </div>
    </StudyModal>
  );
}

function Header({ courseLabel, onClose, closeDisabled }: { courseLabel: string; onClose: () => void; closeDisabled: boolean }) {
  return (
    <header className="flex items-center gap-3.5 border-b border-border px-5.5 py-4.5">
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-md bg-tool-quiz-soft text-tool-quiz">
        <CircleHelp size={22} strokeWidth={1.9} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="m-0 font-serif text-3xl font-medium leading-tight text-text">Start a quiz</h2>
        {courseLabel && <span className="truncate text-md text-text-dim">{courseLabel}</span>}
      </div>
      <Button variant="ghost" size="sm" onClick={onClose} disabled={closeDisabled} aria-label="Close" className="size-9 justify-center p-0" data-testid="study-setup-quiz-close">
        <X size={18} aria-hidden="true" />
      </Button>
    </header>
  );
}

/** The form in outline while the course's concepts are read. */
function SetupLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Getting your quiz options" className="flex flex-col gap-4 px-5.5 py-5" data-testid="quiz-v2-setup-loading">
      <B className="h-3.5 w-24 rounded-xs" />
      <div className="grid grid-cols-4 gap-2">
        <B className="h-16 rounded-md" />
        <B className="h-16 rounded-md" />
        <B className="h-16 rounded-md" />
        <B className="h-16 rounded-md" />
      </div>
      <B className="h-3.5 w-16 rounded-xs" />
      <div className="grid grid-cols-3 gap-2">
        <B className="h-14 rounded-md" />
        <B className="h-14 rounded-md" />
        <B className="h-14 rounded-md" />
      </div>
    </div>
  );
}

/** The dialog's choices: the saved settings it opened on, as changed. */
function useDraft(settings: QuizSettings) {
  const [draft, setDraft] = React.useState<QuizSettings>(settings);
  const advanced = useAdvancedForm({
    concepts: settings.subject.kind === "own" ? settings.subject.concepts : [],
    length: "",
    preset: "",
  });
  return { draft, setDraft, advanced };
}

function QuizSetupBody({ ctx, settings, onSave, onClose, onHold }: ToolSetupDialogProps<QuizSettings> & { onHold: (held: boolean) => void }) {
  const { draft, setDraft, advanced } = useDraft(settings);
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

  const header = <Header courseLabel={ctx.courseLabel} onClose={onClose} closeDisabled={twin.reading} />;
  if (start.failure) {
    return (
      <>
        {header}
        <div className="px-5.5">
          <QuizV2Error code={start.failure.code} retryable={start.failure.retryable} onRetry={start.retry} onSetup={start.dismiss} />
        </div>
      </>
    );
  }
  if (!config || !resolved) {
    return (
      <>
        {header}
        {data.status === "failed" ? (
          <div className="px-5.5">
            <QuizV2Error code="QUIZ_V2_SETUP_UNAVAILABLE" onRetry={data.reload} />
          </div>
        ) : (
          <SetupLoading />
        )}
      </>
    );
  }

  return (
    <>
      {header}
      <div className="flex min-h-0 flex-1 flex-wrap gap-6 overflow-auto px-5.5 py-5">
        <QuizSetupForm
          ctx={ctx}
          config={config}
          tiles={tiles}
          draft={current}
          resolved={resolved}
          onDraft={setDraft}
          advanced={advanced}
          library={library.status}
          files={files}
          libraryHref={libraryHref}
          copyOpen={copyOpen}
          onCopyOpen={setCopyOpen}
          reading={twin.reading}
        />
        <QuizSummaryPanel config={config} draft={current} resolved={resolved} copying={copyOpen ? (twinFile?.name ?? "") : null} />
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-border bg-ink-0 px-5.5 py-3.5">
        <FooterNote
          reading={twin.reading}
          error={copyOpen ? twin.note : null}
          blocked={blocked}
          summary={`${resolved.questions} questions on ${subjectPhrase(current.subject, resolved.concepts.length)}`}
        />
        <Button variant="ghost" size="lg" onClick={onClose} disabled={twin.reading} data-testid="study-setup-quiz-cancel">
          Cancel
        </Button>
        <Button
          size="lg"
          onClick={() => {
            onSave(current);
            onClose();
          }}
          disabled={Boolean(resolved.blocked) || busy}
          data-testid="study-setup-quiz-save"
        >
          Save for next time
        </Button>
        <Button
          variant="primary"
          size="lg"
          onClick={submit}
          disabled={Boolean(blocked) || busy}
          className="gap-2"
          data-testid="quiz-v2-setup-start"
        >
          <Play size={15} aria-hidden="true" />
          {twin.reading ? "Reading…" : start.starting ? "Starting…" : "Start quiz"}
        </Button>
      </footer>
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
        ? { text: blocked, testid: "quiz-v2-setup-why", tone: "text-text-muted" }
        : { text: summary, testid: "quiz-v2-setup-summary", tone: "text-text-dim" };
  return (
    <p aria-live="polite" className="m-0 min-w-50 flex-1 text-md">
      <span className={cn(note.tone)} data-testid={note.testid}>
        {note.text}
      </span>
    </p>
  );
}
