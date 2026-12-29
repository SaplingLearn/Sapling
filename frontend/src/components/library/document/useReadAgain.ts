"use client";
/**
 * One more reading of the saved file: the run, the graphic's own finish after
 * it, then what changed. Nothing here touches the summary or concepts on
 * screen: the stream's end refreshes the document's list (readCacheRules).
 */
import React from "react";

import { rerunDocumentStream, type RerunChanges, type UploadOutcome } from "@/lib/api";
import type { Document as Doc } from "@/lib/types";
import { conceptNamesOf, isUploadStep } from "@/lib/upload/stages";

import { TIMED_OUT, failedRunMessage, refusedRunMessage } from "./runMessages";

/** The server is given as long as an upload is (`useUploadQueue`). */
const RUN_TIMEOUT_MS = 4 * 60 * 1000;

export type ReadAgain =
  | { phase: "idle" }
  | {
      phase: "running";
      step: string;
      /** On the graphic's tree from the start. */
      planted: string[];
      found: string[] | null;
      /** The server has finished; the graphic is still landing its concepts. */
      changes: RerunChanges | null;
    }
  | { phase: "done"; changes: RerunChanges }
  | { phase: "stopped" }
  | { phase: "failed"; message: string };

type Processed = Extract<UploadOutcome, { kind: "processed" }>;

const NO_CHANGES: RerunChanges = { added: [], kept: [], not_found: [] };

/** The names off the `extracted` step, when it carries them. */
function namesIn(data: Record<string, unknown> | null | undefined): string[] | null {
  return Array.isArray(data?.concepts)
    ? data.concepts.filter((n): n is string => typeof n === "string" && n.trim() !== "")
    : null;
}

export interface ReadAgainHandle {
  run: ReadAgain;
  start: () => void;
  /** Stops waiting for the server. */
  cancel: () => void;
  /** Ends the graphic: its last concept has landed, or the student skips it. */
  finish: () => void;
  dismiss: () => void;
}

export function useReadAgain(doc: Doc): ReadAgainHandle {
  const [run, setRun] = React.useState<ReadAgain>({ phase: "idle" });
  const ac = React.useRef<AbortController | null>(null);
  // The graphic can land its last concept before the server has saved.
  const landed = React.useRef(false);
  React.useEffect(() => () => ac.current?.abort(), []);

  const edit = React.useCallback((change: Partial<Extract<ReadAgain, { phase: "running" }>>) => {
    setRun(r => (r.phase === "running" ? { ...r, ...change } : r));
  }, []);

  const land = React.useCallback((outcome: Processed) => {
    const changes = outcome.result.rerun ?? NO_CHANGES;
    setRun(r => {
      if (r.phase !== "running") return r;
      const found = r.found ?? conceptNamesOf(outcome.result);
      return landed.current || found.length === 0
        ? { phase: "done", changes }
        : { ...r, step: "finalize", found, changes };
    });
  }, []);

  const start = React.useCallback(() => {
    ac.current?.abort();
    const mine = new AbortController();
    ac.current = mine;
    landed.current = false;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; mine.abort(); }, RUN_TIMEOUT_MS);
    setRun({
      phase: "running", step: "starting", found: null, changes: null,
      planted: (doc.concept_notes ?? []).map(c => c.name),
    });
    rerunDocumentStream(doc.id, e => {
      if (mine.signal.aborted) return;
      if (isUploadStep(e.step)) edit({ step: e.step });
      const found = namesIn(e.data);
      if (found) edit({ found });
    }, mine.signal).then(
      outcome => {
        if (ac.current !== mine) return;
        if (outcome.kind === "processed") land(outcome);
        else setRun({ phase: "failed", message: failedRunMessage(outcome) });
      },
      (err: unknown) => {
        if (ac.current !== mine) return;
        if (timedOut) setRun({ phase: "failed", message: TIMED_OUT });
        else if (!mine.signal.aborted) setRun({ phase: "failed", message: refusedRunMessage(err) });
      },
    ).finally(() => clearTimeout(timer));
  }, [doc, edit, land]);

  const cancel = React.useCallback(() => {
    ac.current?.abort();
    ac.current = null;
    setRun({ phase: "stopped" });
  }, []);

  const finish = React.useCallback(() => {
    landed.current = true;
    setRun(r => (r.phase === "running" && r.changes ? { phase: "done", changes: r.changes } : r));
  }, []);

  const dismiss = React.useCallback(() => setRun({ phase: "idle" }), []);

  return { run, start, cancel, finish, dismiss };
}
