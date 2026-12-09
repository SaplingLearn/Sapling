"use client";

/**
 * Copy an exam's format (§6.8): read one file, then practise every question
 * found in it.
 *
 * Three calls, in this order:
 *
 * 1. `POST /source-sets` opens a set over the file AND reads it before it
 *    answers. It is one slow request, not a job to poll.
 * 2. `PATCH /source-sets/{id}` stores which questions are practised. The
 *    server builds from what it has stored, so this is sent before the
 *    session is made, and a lost PATCH stops the quiz instead of practising
 *    a set nobody confirmed. Every question is kept: the list of excluded
 *    rows is empty.
 * 3. The session is made from the set (`onReady`).
 */

import React from "react";

import { createQuizV2SourceSet, updateQuizV2SourceSet } from "@/lib/quizV2/api";
import type { QuizV2SourceSetKind } from "@/lib/quizV2/types";

export interface Twin {
  /** The file is being read. */
  reading: boolean;
  /** What went wrong, in words; null when nothing has. */
  note: string | null;
  make: (documentId: string, kind: QuizV2SourceSetKind) => void;
}

export function useTwin(
  userId: string,
  courseId: string | null,
  /** The set is read and stored: build the session from it. */
  onReady: (setId: string) => void,
): Twin {
  const [reading, setReading] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);

  const make = React.useCallback(
    (documentId: string, kind: QuizV2SourceSetKind) => {
      if (!userId || reading) return;
      setReading(true);
      setNote(null);
      /** What went wrong, or null once the session has been asked for. */
      const run = async (): Promise<string | null> => {
        let set;
        try {
          set = await createQuizV2SourceSet(userId, {
            kind,
            document_ids: [documentId],
            course_id: courseId,
          });
        } catch {
          return "We could not read that file. Try another one.";
        }
        if (set.questions.length === 0) {
          return "We could not find any questions in that file. Try another one.";
        }
        try {
          await updateQuizV2SourceSet(userId, set.id, []);
        } catch {
          return "We could not get that practice ready. Try again.";
        }
        onReady(set.id);
        return null;
      };
      void run().then((problem) => {
        setNote(problem);
        setReading(false);
      });
    },
    [userId, courseId, reading, onReady],
  );

  return { reading, note, make };
}
