"use client";

/**
 * Practice from your files, driven (spec §6.8; `Quiz Launcher 7.dc.html`).
 *
 * The frames are pure; this is the piece that talks to the server, in the
 * order the prototype sequences them: upload, reading, review, set up, and
 * the library of past sets. A student who already has sets lands on the
 * library, and "Make another" starts the upload again.
 *
 * **Reading is one request, not a poll.** `POST /source-sets` opens the
 * set AND reads the files before it answers, because the whole flow is
 * "pick files, see what was on them"; the reading frame says so by not
 * pretending to know how far along it is.
 *
 * **One set holds one kind of file.** The prototype lets each file be an
 * exam or a homework set in the same run; the server stores the kind on the
 * set, so files are grouped by kind and each group is read into its own
 * set. The Review tabs and "What to make" are those sets.
 */

import React from "react";

import { getDocuments, uploadDocument } from "@/lib/api";
import {
  createQuizV2SourceSet,
  fetchQuizV2SourceSet,
  fetchQuizV2SourceSets,
  updateQuizV2SourceSet,
} from "@/lib/quizV2/api";
import type {
  QuizV2SourceSet,
  QuizV2SourceSetKind,
  QuizV2SourceSetSummary,
} from "@/lib/quizV2/types";

import { BlueprintStep } from "./BlueprintStep";
import { LibraryStep } from "./LibraryStep";
import { PracticeFrame } from "./PracticeFrame";
import { ReadingStep } from "./ReadingStep";
import { SettingsStep } from "./SettingsStep";
import { UploadStep, type LibraryDocument } from "./UploadStep";
import type { PracticeFile, PracticeStage } from "./model";

export interface PracticeStartOptions {
  /** The settings frame's Stopwatch: `stopwatch_on` on `POST /sessions`. */
  stopwatchOn: boolean;
}

export interface PracticePaneProps {
  userId: string | null;
  courseId?: string | null;
  typeName: (key: string) => string;
  /** Generate from the finished set. */
  onStart: (setId: string, options?: PracticeStartOptions) => void;
  starting?: boolean;
  /** The set could not be read at all. */
  onError?: (message: string) => void;
  /** The course chip in the header ("BIO 201"). */
  courseLabel?: string | null;
  /** The header's "Quiz Builder" link. Absent means no link. */
  onBack?: () => void;
  backLabel?: string;
  /** The library's Start / Review on a past session. Absent hides them. */
  onOpenSession?: (sessionId: string, done: boolean) => void;
}

/** The rows a student has unticked: the server keeps `include` per row. */
const unticked = (set: QuizV2SourceSet): string[] =>
  set.questions.filter((q) => q.include === false).map((q) => q.id);

const megabytes = (bytes: number): string =>
  `${Math.max(0.1, Math.round(bytes / 1e5) / 10)} MB`;

export function PracticePane({
  userId,
  courseId,
  typeName,
  onStart,
  starting = false,
  onError,
  courseLabel,
  onBack,
  backLabel,
  onOpenSession,
}: PracticePaneProps) {
  const [stage, setStage] = React.useState<PracticeStage>("upload");
  const [summaries, setSummaries] = React.useState<QuizV2SourceSetSummary[] | null>(null);
  const [files, setFiles] = React.useState<PracticeFile[]>([]);
  const [library, setLibrary] = React.useState<LibraryDocument[]>([]);
  const [sets, setSets] = React.useState<QuizV2SourceSet[]>([]);
  const [tab, setTab] = React.useState(0);
  const [excluded, setExcluded] = React.useState<Record<string, string[]>>({});
  const [choice, setChoice] = React.useState("");
  const [stopwatch, setStopwatch] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const counter = React.useRef(0);

  // The student's own past sets decide where this opens: their library if
  // they have made practice before, the upload if they have not. A failed
  // read lands on the upload, which is the screen that always works.
  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    void fetchQuizV2SourceSets(userId, courseId)
      .then(({ sets: found }) => {
        if (!live) return;
        setSummaries(found);
        if (found.length > 0) setStage("library");
      })
      .catch(() => live && setSummaries([]));
    return () => {
      live = false;
    };
  }, [userId, courseId]);

  // The student's OWN documents. Only theirs: a set built from a
  // classmate's shared upload would put that classmate's exam in front of
  // them, and the server checks the ids again for the same reason.
  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    void getDocuments(userId)
      .then((found) => {
        if (!live) return;
        setLibrary(
          (found.documents ?? []).map(
            (doc: { id: string; title?: string; filename?: string; page_count?: number }) => ({
              id: String(doc.id),
              title: String(doc.title || doc.filename || "Untitled"),
              meta: doc.page_count ? `${doc.page_count} pages` : undefined,
            }),
          ),
        );
      })
      .catch(() => live && setLibrary([]));
    return () => {
      live = false;
    };
  }, [userId]);

  const fail = (message: string) => {
    setNote(message);
    onError?.(message);
  };
  const patchFile = (key: string, patch: Partial<PracticeFile>) =>
    setFiles((was) => was.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  const choose = (picked: File[]) => {
    if (!userId || !courseId) return;
    setNote(null);
    for (const file of picked) {
      const key = `up-${(counter.current += 1)}`;
      setFiles((was) => [
        ...was,
        { key, documentId: null, name: file.name, kind: "exam", state: "uploading" },
      ]);
      const body = new FormData();
      body.append("user_id", userId);
      body.append("course_id", courseId);
      body.append("file", file);
      void uploadDocument(body)
        .then((saved: { id?: string; doc_id?: string; document_id?: string }) => {
          const id = saved.id ?? saved.doc_id ?? saved.document_id;
          if (!id) throw new Error("no document id");
          patchFile(key, { documentId: String(id), meta: megabytes(file.size), state: "ready" });
        })
        .catch(() => patchFile(key, { state: "failed" }));
    }
  };

  const openSets = (found: QuizV2SourceSet[]) => {
    setSets(found);
    setTab(0);
    setExcluded(Object.fromEntries(found.map((set) => [set.id, unticked(set)])));
    setChoice(found[0].id);
    setStage("review");
  };

  const read = () => {
    if (!userId) return;
    const ready = files.filter((f) => f.state === "ready" && f.documentId);
    if (ready.length === 0) return;
    const kinds = [...new Set(ready.map((f) => f.kind))] as QuizV2SourceSetKind[];
    setNote(null);
    setStage("reading");
    void Promise.allSettled(
      kinds.map((kind) =>
        createQuizV2SourceSet(userId, {
          kind,
          document_ids: ready.filter((f) => f.kind === kind).map((f) => f.documentId as string),
          course_id: courseId ?? null,
        }),
      ),
    ).then((results) => {
      const made = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (made.length === 0) {
        // Back to the files rather than stuck on the reading frame: the
        // student's next move is a different paper.
        fail("We could not read those files. Try another one.");
        setStage("upload");
        return;
      }
      openSets(made);
    });
  };

  const openSummary = (setId: string) => {
    if (!userId) return;
    setNote(null);
    void fetchQuizV2SourceSet(userId, setId)
      .then((found) => openSets([found]))
      .catch(() => fail("We could not open that file. Try again."));
  };

  const makeable = sets.filter((set) =>
    set.questions.some((q) => !(excluded[set.id] ?? []).includes(q.id)),
  );

  const make = () => {
    if (!userId || !choice) return;
    setSaving(true);
    setNote(null);
    // The ticks are saved BEFORE generating, not alongside it: the server
    // builds from what it has stored, so a lost PATCH must stop the
    // generation rather than silently practise questions the student
    // removed.
    void updateQuizV2SourceSet(userId, choice, excluded[choice] ?? [])
      .then(() => onStart(choice, { stopwatchOn: stopwatch }))
      .catch(() => fail("We could not save your changes. Try again."))
      .finally(() => setSaving(false));
  };

  const addLibraryDoc = (doc: LibraryDocument) =>
    setFiles((was) =>
      was.some((f) => f.documentId === doc.id)
        ? was
        : [
            ...was,
            {
              key: `doc-${doc.id}`,
              documentId: doc.id,
              name: doc.title,
              meta: doc.meta,
              kind: "exam",
              state: "ready",
            },
          ],
    );

  const loading = Boolean(userId) && summaries === null;

  return (
    <PracticeFrame stage={stage} courseLabel={courseLabel} onBack={onBack} backLabel={backLabel}>
      {loading ? (
        <p role="status" className="m-0 text-md text-text-muted" data-testid="quiz-v2-practice-loading">
          Getting your practice…
        </p>
      ) : stage === "reading" ? (
        <ReadingStep
          fileCount={files.filter((f) => f.state === "ready").length}
          courseLabel={courseLabel}
        />
      ) : stage === "review" && sets.length > 0 ? (
        <BlueprintStep
          sets={sets}
          active={tab}
          onTab={setTab}
          excluded={excluded}
          typeName={typeName}
          onToggle={(setId, rowId) =>
            setExcluded((was) => {
              const now = was[setId] ?? [];
              return {
                ...was,
                [setId]: now.includes(rowId) ? now.filter((x) => x !== rowId) : [...now, rowId],
              };
            })
          }
          onBackToFiles={() => {
            // The sets are dropped: a student who picked the wrong paper
            // wants to pick another one, and keeping the old blueprint to
            // merge would be answering a question nobody asked.
            setSets([]);
            setStage("upload");
          }}
          onNext={() => {
            if (!makeable.some((set) => set.id === choice) && makeable[0]) {
              setChoice(makeable[0].id);
            }
            setStage("settings");
          }}
        />
      ) : stage === "settings" && sets.length > 0 ? (
        <SettingsStep
          sets={sets}
          excluded={excluded}
          choice={choice}
          onChoice={setChoice}
          stopwatch={stopwatch}
          onStopwatch={setStopwatch}
          typeName={typeName}
          busy={saving || starting}
          note={note}
          onMake={make}
        />
      ) : stage === "library" && summaries ? (
        <>
          {note && (
            <p role="alert" className="mb-4 text-md font-semibold text-err" data-testid="quiz-v2-practice-error">
              {note}
            </p>
          )}
          <LibraryStep
            sets={summaries}
            onMakeAnother={() => {
              setFiles([]);
              setNote(null);
              setStage("upload");
            }}
            onOpenSet={openSummary}
            onOpenSession={onOpenSession}
          />
        </>
      ) : (
        <UploadStep
          files={files}
          library={library.filter((doc) => !files.some((f) => f.documentId === doc.id))}
          canUpload={Boolean(courseId)}
          note={note}
          onChoose={choose}
          onPickLibrary={addLibraryDoc}
          onKind={(key, kind) => patchFile(key, { kind })}
          onRemove={(key) => setFiles((was) => was.filter((f) => f.key !== key))}
          onRead={read}
        />
      )}
    </PracticeFrame>
  );
}
