"use client";
/**
 * The guide's generation, as the reader follows it: the outline arrives, then
 * each section, then the finished guide. A guide that is still `generating`
 * when it loads is resumed; Update and Regenerate run the same stream. While
 * another run holds the guide, the reader shows what that run has written and
 * keeps asking, so it takes over if that run stops. A run that fails ends on
 * the guide as the server has it, with what can be done about it. A resume
 * that finds the guide already finished by another request just shows it.
 */
import React from "react";

import { useToast } from "@/components/ToastProvider";
import type { GenerationHandlers } from "@/lib/studyGuide/api";
import type { GenerateMode, GenerationStep, GuideDetail, GuideStatus } from "@/lib/studyGuide/types";

import { FAILED, failedRun, writeGuide, type Failure } from "./generationRun";
import { applyOutline, applySection } from "./guideEdits";
import type { GuideUpdate } from "./useGuide";

export interface GenerationState {
  /** A stream is running, or another run is being waited on. */
  active: boolean;
  label: string;
  /** Null until the first status event, and while another run is writing. */
  step: GenerationStep | null;
  failure: Failure | null;
}

const IDLE: GenerationState = { active: false, label: "", step: null, failure: null };
const STARTING: GenerationState = { ...IDLE, active: true, label: "Getting your guide ready" };
const ELSEWHERE: GenerationState = { ...IDLE, active: true, label: "This guide is being written in another tab" };

const AT_LOAD: Record<GuideStatus, GenerationState> = {
  generating: STARTING,
  ready: IDLE,
  // Whatever left it failed, only a resume writes what is missing.
  failed: { ...IDLE, failure: { message: FAILED, retry: "resume", dismissible: false } },
};

/**
 * `status` is the guide's status when the reader loaded it. Only that one
 * decides whether to resume: a guide read again after a failed run may say
 * `generating` too, and then it is the student who asks, with Retry.
 */
export function useGeneration(userId: string, guideId: string, status: GuideStatus, update: GuideUpdate, { quiet = false }: { quiet?: boolean } = {}) {
  const toast = useToast();
  // Embedded (the Tutor's pane), the guide is written in front of the student:
  // the page-wide toast would only cover the pane's own header.
  const ready = React.useCallback(() => { if (!quiet) toast.success("Guide ready."); }, [quiet, toast]);
  const [loadedAs] = React.useState(status);
  const [state, setState] = React.useState<GenerationState>(AT_LOAD[loadedAs]);
  /** The sections this run is done with, written or not. */
  const [tried, setTried] = React.useState<string[]>([]);
  /** An Update finished during this visit. */
  const [updated, setUpdated] = React.useState(false);
  const controller = React.useRef<AbortController | null>(null);
  /** The status of the guide on screen, for a run that ends long after it started. */
  const shown = React.useRef(status);
  React.useEffect(() => {
    shown.current = status;
  }, [status]);

  const start = React.useCallback(
    async (mode: GenerateMode) => {
      controller.current?.abort();
      const { signal } = (controller.current = new AbortController());
      setState(STARTING);
      setTried([]);
      // StrictMode mounts twice in development. Let the first mount's cleanup
      // land before a request goes out, or its claim makes the second one 409.
      await Promise.resolve();
      if (signal.aborted) return;
      const handlers: GenerationHandlers & { signal: AbortSignal } = {
        signal,
        onStatus: (label, step) => setState({ ...IDLE, active: true, label, step }),
        onOutline: content => update(guide => applyOutline(guide, content)),
        onSection: section => {
          setTried(ids => [...ids, section.id]);
          update(guide => applySection(guide, section));
        },
      };
      const onHeld = (fresh: GuideDetail) => {
        if (signal.aborted) return;
        setState(ELSEWHERE);
        update(() => fresh);
      };
      try {
        const finished = await writeGuide({ userId, guideId, mode, handlers, onHeld });
        if (signal.aborted) return;
        update(() => finished);
        if (finished.status === "failed") {
          setState(AT_LOAD.failed);
          return;
        }
        setState(IDLE);
        setUpdated(mode === "update");
        ready();
      } catch (err) {
        if (signal.aborted) return;
        const { guide, failure } = await failedRun({ userId, guideId, mode }, err);
        if (signal.aborted) return;
        const wasUnfinished = shown.current !== "ready";
        if (guide) update(() => guide);
        setState({ ...IDLE, failure });
        // No failure: another tab finished the guide before this resume could.
        // That is news only where the guide on screen was not ready yet.
        if (!failure && wasUnfinished) ready();
      }
    },
    [userId, guideId, update, ready],
  );

  const resume = loadedAs === "generating";
  React.useEffect(() => {
    if (resume) void start("resume");
    return () => controller.current?.abort();
  }, [resume, start]);

  /** Put the failure away. The guide stays as it is. */
  const dismiss = React.useCallback(() => setState(IDLE), []);

  return { ...state, tried, updated, start, dismiss };
}
