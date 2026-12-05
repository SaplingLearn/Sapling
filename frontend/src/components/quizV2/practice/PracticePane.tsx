"use client";

/**
 * The three Practice-from-your-files steps, driven (spec §6.8).
 *
 * The screens are pure; this is the piece that talks to the server, and
 * it is separate for the same reason the session's panes are: the screen
 * component is already at the complexity the ratchet allows, and a flow
 * with three steps and two requests is easier to read on its own.
 *
 * **Reading is one request, not a poll.** `POST /source-sets` opens the
 * set AND reads the files before it answers, because the whole flow is
 * "pick files, see what was on them" — a set that answered `reading` and
 * filled in silently would need a poll these screens do not have. It is
 * slow on purpose, and the reading step says so.
 */

import React from "react";

import { createQuizV2SourceSet, updateQuizV2SourceSet } from "@/lib/quizV2/api";
import { getDocuments } from "@/lib/api";
import type { QuizV2SourceSet, QuizV2SourceSetKind } from "@/lib/quizV2/types";

import {
  PracticeBlueprintStep,
  PracticeFilesStep,
  PracticeReadingStep,
  type PracticeFile,
} from "./QuizV2Practice";

export interface PracticePaneProps {
  userId: string | null;
  courseId?: string | null;
  typeName: (key: string) => string;
  /** Generate from the finished set. */
  onStart: (setId: string) => void;
  starting?: boolean;
  /** The set could not be read at all. */
  onError?: (message: string) => void;
}

export function PracticePane({
  userId,
  courseId,
  typeName,
  onStart,
  starting = false,
  onError,
}: PracticePaneProps) {
  const [kind, setKind] = React.useState<QuizV2SourceSetKind>("exam");
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [reading, setReading] = React.useState(false);
  const [set, setSet] = React.useState<QuizV2SourceSet | null>(null);
  const [excluded, setExcluded] = React.useState<string[]>([]);
  const [note, setNote] = React.useState<string | null>(null);

  // The student's OWN library. Only theirs: a set built from a
  // classmate's shared upload would put that classmate's exam in front of
  // them, and the server checks the ids again for the same reason.
  const [files, setFiles] = React.useState<PracticeFile[]>([]);
  React.useEffect(() => {
    if (!userId) return;
    void getDocuments(userId)
      .then((found) =>
        setFiles(
          (found.documents ?? []).map(
            (doc: {
              id: string;
              title?: string;
              filename?: string;
              page_count?: number;
            }) => ({
              id: String(doc.id),
              title: String(doc.title || doc.filename || "Untitled"),
              meta: doc.page_count ? `${doc.page_count} pages` : undefined,
            }),
          ),
        ),
      )
      // An empty list is a state this screen already says something
      // useful about, and a failed read lands on the same screen with the
      // same way out.
      .catch(() => setFiles([]));
  }, [userId]);

  const fail = (message: string) => {
    setNote(message);
    onError?.(message);
  };

  if (reading) return <PracticeReadingStep fileCount={chosen.length} />;

  if (set) {
    return (
      <PracticeBlueprintStep
        set={set}
        excluded={excluded}
        typeName={typeName}
        busy={starting}
        onToggle={(id) =>
          setExcluded((was) =>
            was.includes(id) ? was.filter((x) => x !== id) : [...was, id],
          )
        }
        onBack={() => {
          // Back to the files, with the set dropped. A student who picked
          // the wrong paper wants to pick another one, and keeping the
          // old blueprint around to merge would be answering a question
          // nobody asked.
          setSet(null);
          setExcluded([]);
        }}
        onStart={() => {
          if (!userId) return;
          // The ticks are saved BEFORE generating, not alongside it: the
          // server builds from what it has stored, so a lost PATCH must
          // stop the generation rather than silently practise questions
          // the student removed.
          void updateQuizV2SourceSet(userId, set.id, excluded)
            .then(() => onStart(set.id))
            .catch(() => fail("We could not save your changes. Try again."));
        }}
      />
    );
  }

  return (
    <>
      {note && (
        // Said where the student is, and left there until they act: the
        // next thing they do is pick a different paper, and the step they
        // need for that is this one.
        <p
          role="alert"
          className="mb-4 text-md font-semibold text-err"
          data-testid="quiz-v2-practice-error"
        >
          {note}
        </p>
      )}
      <PracticeFilesStep
        files={files}
        chosen={chosen}
        kind={kind}
        busy={reading}
        onKind={setKind}
        onToggle={(id) =>
          setChosen((was) =>
            was.includes(id) ? was.filter((x) => x !== id) : [...was, id],
          )
        }
        onNext={() => {
          if (!userId || chosen.length === 0) return;
          setNote(null);
          setReading(true);
          void createQuizV2SourceSet(userId, {
            kind,
            document_ids: chosen,
            course_id: courseId ?? null,
          })
            .then((found) => setSet(found))
            // Back to the files rather than stuck on the spinner: the
            // student's next move is a different paper, and the step they
            // need for that is the one they came from.
            .catch(() =>
              fail("We could not read those files. Try another one."),
            )
            .finally(() => setReading(false));
        }}
      />
    </>
  );
}
