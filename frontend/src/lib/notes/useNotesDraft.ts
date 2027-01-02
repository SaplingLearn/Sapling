"use client";
/**
 * Create Notes and Continue Writing: the run that writes a document's notes
 * onto the page while the student watches.
 *
 * The server stores each section before it sends it. So whatever ends the run
 * early (Stop, a lost connection, a model that is down), the stored notes are
 * the truth and the page reads them again.
 */
import React from "react";

import { humanizeError, statusOf } from "@/lib/errorMessage";
import { createDocumentNotes } from "@/lib/notesApi";
import type { DocumentNotesState } from "./useDocumentNotes";
import { useLatest } from "./useLatest";

export interface DraftProblem {
  message: string;
  /** Trying again could work. Not so for a file with nothing in it to read. */
  retry: boolean;
}

export interface NotesDraft {
  /** The run on its way; null when Clov is not writing. */
  writing: { part: number; total: number } | null;
  problem: DraftProblem | null;
  start: (resume: boolean) => void;
  stop: () => void;
}

export interface NotesDraftInput {
  documentId: string;
  userId: string;
  notes: Pick<DocumentNotesState, "retry" | "saved" | "arrived" | "completed">;
  /** Put a finished section at the end of the page. */
  append: (html: string) => void;
  /** All of it is on the page. `covered` is false when the document was too long to read whole. */
  onDone: (covered: boolean) => void;
}

export function useNotesDraft(input: NotesDraftInput): NotesDraft {
  const { documentId, userId } = input;
  const latest = useLatest(input);

  const [writing, setWriting] = React.useState<NotesDraft["writing"]>(null);
  const [problem, setProblem] = React.useState<DraftProblem | null>(null);
  const run = React.useRef<AbortController | null>(null);

  // Leaving the page stops the run: nobody is there to read it.
  React.useEffect(() => () => {
    run.current?.abort();
    run.current = null;
  }, [documentId]);

  const start = React.useCallback((resume: boolean) => {
    if (run.current) return;
    const control = new AbortController();
    run.current = control;
    const mine = () => run.current === control;
    setProblem(null);
    setWriting({ part: 1, total: 1 });
    /** Clov is not writing any more. Show what is stored, and why it ended. */
    const ended = (why: DraftProblem | null) => {
      if (why) setProblem(why);
      latest.current.notes.retry();
    };
    void (async () => {
      try {
        // Clov adds to what is stored, so the last edit has to be there. If it
        // is not, the page holds the only copy: leave it alone.
        if (resume && !await latest.current.notes.saved()) {
          setProblem({
            message: "Your latest changes couldn't be saved, so Clov did not carry on.",
            retry: true,
          });
          return;
        }
        const written = await createDocumentNotes(documentId, userId, {
          resume,
          signal: control.signal,
          onPart: (part, total) => { if (mine()) setWriting({ part, total }); },
          onSection: html => {
            if (!mine()) return;
            latest.current.notes.arrived();
            latest.current.append(html);
          },
        });
        if (!mine()) return;
        if ("stopped" in written) {
          ended({ message: written.stopped, retry: true });
          return;
        }
        latest.current.notes.completed(written.version);
        latest.current.onDone(written.covered);
      } catch (err) {
        if (!mine()) return;
        if (control.signal.aborted) { ended(null); return; }
        console.error("writing notes failed", err);
        ended({
          message: humanizeError(err, "Couldn't write these notes just now."),
          retry: statusOf(err) !== 422,
        });
      } finally {
        if (mine()) {
          run.current = null;
          setWriting(null);
        }
      }
    })();
  }, [documentId, userId, latest]);

  const stop = React.useCallback(() => run.current?.abort(), []);

  return { writing, problem, start, stop };
}
