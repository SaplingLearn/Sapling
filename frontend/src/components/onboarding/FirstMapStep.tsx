"use client";

/**
 * The guided onboarding's last step (flag `guided_onboarding`), after the
 * profile is saved and its courses enrolled: the student adds one file for a
 * course, watches Sapling read it, and sees the course's map with what it
 * found. "Skip for now" leaves at any point; nothing here holds the account
 * up, since it is already set up. Leaving while the file is read ("Continue
 * without waiting") lets the upload finish in this tab, so the file still
 * lands in the Library; a reload or a closed tab asks first, since either
 * would stop it. A file dropped anywhere on the screen counts.
 *
 * The upload is the Library's (POST /api/documents/upload, streamed): the
 * same checks, limits and processing. The map is the student's real graph
 * (GET /api/graph), drawn by the app's KnowledgeGraph, filtered to the course.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { getGraph, uploadDocumentStream, type OnboardingCourse, type UploadEvent } from "@/lib/api";
import { apiToGraph, type GraphEdge, type GraphNode } from "@/lib/data";
import { KnowledgeGraph } from "@/components/graph/KnowledgeGraph";
import { useGraphSize } from "@/components/graph/useGraphSize";
import { TIMEOUT_MESSAGE, UPLOAD_TIMEOUT_MS, mintRequestId } from "@/components/library/useUploadQueue";
import { humanizeError } from "@/lib/errorMessage";
import { plural } from "@/lib/plural";
import { railGraphOf } from "@/lib/learn/graphView";
import { UPLOAD_ACCEPT, UPLOAD_ALLOWED, UPLOAD_MAX_BYTES } from "@/lib/uploadLimits";
import { OPTION } from "./guidedScreens";
import { PANEL, Screen, ScreenBody, ScreenHead } from "./ScreenHead";

const MAP_HEIGHT = 300;

const STAGES = ["Reading your file", "Finding the concepts", "Linking them into your map"] as const;

/** Where the step is. `stage` while working: 0 reading the file, 1 finding
 * concepts, 2 linking them into the map. */
export type FirstMapState =
  | { kind: "pick" }
  | { kind: "working"; stage: 0 | 1 | 2; code: string }
  | { kind: "done"; code: string; concepts: number }
  /** `file`: the upload that failed on its way through, which "Try again"
   *  sends again; null when the file itself was refused before sending. */
  | { kind: "failed"; file: File | null };

/** The line under each state's heading. */
export function firstMapSub(s: FirstMapState): string {
  switch (s.kind) {
    case "pick":
      return "Add a syllabus, slides or notes, and Sapling turns them into your first map.";
    case "working":
      return `This can take a minute. Sapling is reading every page of your ${s.code} file.`;
    case "done":
      return s.concepts > 0
        ? `Sapling found ${plural(s.concepts, "concept")} in ${s.code}.`
        : `Your ${s.code} file is in. Add more material later and your map grows.`;
    case "failed":
      return s.file ? "Try it again, or skip for now." : "Try another one, or skip for now.";
  }
}

/** A new file can be taken: before an upload, or after one failed. */
function canPick(s: FirstMapState): boolean {
  return s.kind === "pick" || s.kind === "failed";
}

/** Leaving mid-upload lets it finish, when it can, and says so. */
function skipLabel(s: FirstMapState, keepsUploading: boolean): string {
  return s.kind === "working" && keepsUploading ? "Continue without waiting" : "Skip for now";
}

/** While a file is being read, a reload or a closed tab asks first; the way out the student chose doesn't. */
function useAskBeforeLeaving(s: FirstMapState, leaving: boolean) {
  const active = s.kind === "working" && !leaving;
  useEffect(() => {
    if (!active) return;
    const hold = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", hold);
    return () => window.removeEventListener("beforeunload", hold);
  }, [active]);
}

/**
 * A file dropped anywhere on the screen: taken while `taking`, and never
 * opened by the browser, which would carry the student out of onboarding
 * after a near miss of the drop box.
 */
function useWholeScreenDrop(onFiles: (files: FileList | null) => void, taking: boolean) {
  const latest = useRef(onFiles);
  useEffect(() => {
    latest.current = onFiles;
  });
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const over = (e: DragEvent) => {
      if (files(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      e.preventDefault();
      if (taking) latest.current(e.dataTransfer?.files ?? null);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [taking]);
}

/** Which stage an upload event means (services/document_pipeline.py's steps). */
export function stageFor(e: UploadEvent): 0 | 1 | 2 | null {
  if (e.type === "result") return 2;
  if (e.type !== "progress") return null;
  if (e.step.startsWith("extracting_text") || e.step.startsWith("extracted_text") || e.step.startsWith("classif")) return 0;
  if (e.step === "extract" || e.step === "extracted") return 1;
  if (e.step.startsWith("graph_update")) return 2;
  return null;
}

/** Why a file can't be sent, checked before it is (the server checks again); null if it can. */
export function fileProblem(file: File): string | null {
  if (!UPLOAD_ALLOWED.test(file.name)) return "That file type isn't supported. Use a PDF, Word, PowerPoint or Excel file.";
  if (file.size > UPLOAD_MAX_BYTES) return "That file is over 100 MB. Try a smaller one.";
  return null;
}

/** A retry of the same file for the same course reuses its request id, so a
 * document the server saved after the client gave up is replayed, not made
 * twice (the Library's retry does the same). */
function attemptKey(courseId: string, file: File): string {
  return [courseId, file.name, file.size, file.lastModified].join("|");
}

function conceptCount(result: { concepts?: { concepts?: Array<{ name?: string }> } }): number {
  return (result.concepts?.concepts ?? []).filter(c => c.name && c.name.trim()).length;
}

function StageList({ stage }: { stage: 0 | 1 | 2 }) {
  return (
    <ol className={cn(PANEL, "m-0 flex w-full list-none flex-col gap-3 rounded-md px-5 py-4")} data-testid="onboarding-first-map-stages">
      {STAGES.map((label, i) => {
        const state = i < stage ? "done" : i === stage ? "current" : "next";
        return (
          <li key={label} className="flex items-center gap-3 text-base" data-state={state}>
            <span
              aria-hidden="true"
              className={cn(
                "flex size-6 flex-none items-center justify-center rounded-full",
                state === "done" && "bg-accent text-accent-fg",
                state === "current" && "border-2 border-accent border-t-transparent motion-safe:animate-spin",
                state === "next" && "border-2 border-border-strong",
              )}
            >
              {state === "done" && <Icon name="check" size={13} />}
            </span>
            <span className={cn(state === "next" ? "text-text-muted" : "text-text", state === "current" && "font-semibold")}>
              {label}
              <span className="sr-only">{state === "done" ? " (done)" : state === "current" ? " (in progress)" : ""}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CourseMap({ nodes, edges }: { nodes: GraphNode[]; edges: GraphEdge[] }) {
  // Measured inside the panel's border, before the first paint (the graph opens at rest).
  const [ref, size] = useGraphSize({ w: 480, h: MAP_HEIGHT });
  return (
    <div
      ref={ref}
      className={cn(PANEL, "w-full overflow-hidden rounded-md")}
      style={{ height: MAP_HEIGHT }}
      data-testid="onboarding-first-map-graph"
    >
      {size && (
        <KnowledgeGraph nodes={nodes} edges={edges} width={size.w} height={size.h} bare fit zoomControls={false} wheelZoom="pinch" />
      )}
    </div>
  );
}

type LoadGraph = (userId: string) => Promise<{ nodes: unknown[]; edges: unknown[] }>;

export function FirstMapStep({
  userId, courses, onContinue, onSkip, continueLabel, keepsUploading = true,
  upload: send = uploadDocumentStream, loadGraph = getGraph,
}: {
  userId: string;
  /** The courses just saved; the step is offered only with at least one. */
  courses: readonly OnboardingCourse[];
  /** Into the app (the outro, then the hand-off). */
  onContinue: () => void;
  onSkip: () => void;
  continueLabel: string;
  /** Leaving stays in this tab's app (no page load), so an upload under way
   *  can finish behind it. False when leaving loads a page (a calendar's
   *  consent screen): an upload can't outlive that, so leaving stops it. */
  keepsUploading?: boolean;
  /** The upload and the graph read: the app's by default; the dev preview's stand-ins. */
  upload?: typeof uploadDocumentStream;
  loadGraph?: LoadGraph;
}) {
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [state, setState] = useState<FirstMapState>({ kind: "pick" });
  const [graph, setGraph] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] } | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastAttempt = useRef<{ key: string; requestId: string } | null>(null);
  const headingRef = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const course = courses.find(c => c.id === courseId) ?? courses[0];
  const code = course?.course_code ?? "";

  // Leaving mid-upload ("Continue without waiting") lets it finish: the
  // stream stays open in this tab, so the file still lands in the Library.
  // Leaving any other way stops it.
  const keepRef = useRef(false);
  useEffect(() => () => {
    if (!keepRef.current) abortRef.current?.abort();
  }, []);

  // A reload or a closed tab would stop the upload: the browser asks first,
  // except on the way out the student chose.
  const [leaving, setLeaving] = useState(false);
  useAskBeforeLeaving(state, leaving);

  // A new state's heading takes focus, as each onboarding screen's does.
  useEffect(() => {
    headingRef.current?.querySelector<HTMLElement>("[data-screen-heading]")?.focus({ preventScroll: true });
  }, [state.kind]);

  const upload = useCallback(async (file: File) => {
    if (!course) return;
    const problem = fileProblem(file);
    if (problem) {
      setError(problem);
      setState({ kind: "failed", file: null });
      return;
    }
    const key = attemptKey(course.id, file);
    const requestId = lastAttempt.current?.key === key ? lastAttempt.current.requestId : mintRequestId();
    lastAttempt.current = { key, requestId };
    setError("");
    setGraph(null);
    setState({ kind: "working", stage: 0, code });
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    // The Library's limit: a stuck stream ends as a failure the student sees.
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, UPLOAD_TIMEOUT_MS);
    const fail = (message: string) => {
      setError(message);
      setState({ kind: "failed", file });
    };
    // Skipped or gone: nothing more to show. Timed out: say so.
    const stopped = () => {
      if (!ctrl.signal.aborted) return false;
      if (timedOut) fail(TIMEOUT_MESSAGE);
      return true;
    };
    const form = new FormData();
    form.append("file", file);
    form.append("course_id", course.id);
    form.append("user_id", userId);
    try {
      const outcome = await send(
        form,
        e => {
          const stage = stageFor(e);
          if (stage !== null) setState(s => (s.kind === "working" && stage > s.stage ? { ...s, stage } : s));
        },
        ctrl.signal,
        requestId,
      );
      // Left while it ran: the file is in; nothing here to show it on.
      if (stopped() || keepRef.current) return;
      if (outcome.kind === "failed") {
        fail(outcome.message);
        return;
      }
      const found = conceptCount(outcome.result);
      try {
        const g = await loadGraph(userId);
        if (stopped()) return;
        // Through the app's adapter: the raw payload names a concept
        // `concept_name`, and the renderer draws `name`.
        const mine = railGraphOf(apiToGraph(g, []), course.id);
        setGraph(mine.nodes.some(n => !n.is_subject_root) ? mine : null);
      } catch {
        // The map is a bonus here: the file is in, and the dashboard shows it.
        setGraph(null);
      }
      setState({ kind: "done", code, concepts: found });
    } catch (err) {
      if (stopped()) return;
      fail(humanizeError(err, "Upload failed. Try again."));
    } finally {
      window.clearTimeout(timer);
      if (abortRef.current === ctrl) abortRef.current = null;
    }
  }, [course, code, userId, send, loadGraph]);

  const pick = () => fileRef.current?.click();
  const onFile = (files: FileList | null) => {
    const file = files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (file) void upload(file);
  };
  const skip = () => {
    if (state.kind === "working" && keepsUploading) keepRef.current = true;
    else abortRef.current?.abort();
    setLeaving(true);
    onSkip();
  };

  // A file dropped anywhere on the screen counts, not only on the dashed box.
  useWholeScreenDrop(onFile, canPick(state));

  const sub = firstMapSub(state);
  // A screen reader hears each stage as it starts, then the result.
  const said = state.kind === "working" ? `${STAGES[state.stage]}…` : sub;

  let title: string;
  let body: React.ReactNode;
  if (state.kind === "pick") {
    title = "Build your first map";
    body = (
      <>
        {courses.length > 1 && (
          <fieldset className="m-0 grid w-full grid-cols-[repeat(auto-fit,minmax(--spacing(40),1fr))] gap-2 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-text-dim [text-shadow:var(--ob-halo)]">Course</legend>
            {courses.map(c => (
              <label key={c.id} className={cn(OPTION, "py-2.5")} data-testid={`onboarding-first-map-course-${c.id}`}>
                <input
                  type="radio"
                  name="onboarding-first-map-course"
                  className="sr-only"
                  checked={courseId === c.id}
                  onChange={() => setCourseId(c.id)}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-base font-semibold text-text" translate="no">{c.course_code}</span>
                  <span className="truncate text-sm text-text-dim">{c.course_name}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div
          className={cn(
            PANEL,
            "flex w-full flex-col items-center gap-3 rounded-md border-2 border-dashed px-6 py-8 text-center",
            "transition-[border-color,background-color] duration-150",
            dragging ? "border-accent bg-accent-soft" : "border-border-strong",
          )}
          onDragOver={e => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={e => {
            // Crossing onto a child is not leaving.
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={e => {
            // The window's handler (above) takes the file: once, wherever it lands.
            e.preventDefault();
            setDragging(false);
          }}
          data-testid="onboarding-first-map-drop"
        >
          <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-full bg-accent-soft text-sap-600">
            <Icon name="library" size={20} />
          </span>
          <p className="m-0 text-base text-text">
            Drop a file for <span className="font-semibold" translate="no">{code}</span> here, or
          </p>
          <Button variant="primary" data-testid="onboarding-first-map-choose" onClick={pick} aria-describedby={hintId}>
            Choose a file
          </Button>
          <p id={hintId} className="m-0 text-sm text-text-muted">A syllabus works best. PDF, Word, PowerPoint or Excel.</p>
          <input
            ref={fileRef}
            type="file"
            accept={UPLOAD_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="onboarding-first-map-file"
            onChange={e => onFile(e.target.files)}
          />
        </div>
      </>
    );
  } else if (state.kind === "working") {
    title = `Building your ${state.code} map`;
    body = <StageList stage={state.stage} />;
  } else if (state.kind === "done") {
    title = `Your ${state.code} map`;
    body = graph ? (
      <CourseMap nodes={graph.nodes} edges={graph.edges} />
    ) : (
      <p className="m-0 text-center text-base text-text-dim [text-shadow:var(--ob-halo)]">
        It&apos;s on your dashboard with everything else you add.
      </p>
    );
  } else {
    // A refused file is the file's problem; a failure on the way through may
    // be ours (a timeout, the model), so it is not blamed on the file.
    title = state.file ? "That didn't go through" : "That file didn't work";
    body = (
      <div className={cn(PANEL, "flex w-full flex-col items-center gap-2 rounded-md px-6 py-5 text-center")} role="alert">
        <p className="m-0 text-base text-text" data-testid="onboarding-first-map-error">
          {error || "Something went wrong while reading it."}
        </p>
        {!state.file && <p className="m-0 text-sm text-text-muted">A text PDF or a Word file usually works.</p>}
      </div>
    );
  }

  return (
    <>
      <div ref={headingRef} className="ob-scroll ob-scroll--wide" data-testid="onboarding-first-map" data-state={state.kind}>
        <div className="ob-zoom">
          <Screen roomy>
            <ScreenHead title={title} sub={sub} />
            <ScreenBody className="max-w-130 gap-4">{body}</ScreenBody>
          </Screen>
        </div>
      </div>
      <p className="sr-only" role="status" aria-atomic="true" data-testid="onboarding-first-map-said">{said}</p>
      <div className="ob-actions flex flex-col items-center gap-2.5 pt-4.5">
        {state.kind === "done" && (
          <Button
            data-testid="onboarding-first-map-continue"
            variant="primary"
            size="lg"
            className="w-full max-w-75 justify-center py-3 shadow-sm"
            onClick={onContinue}
          >
            {continueLabel}
          </Button>
        )}
        {state.kind === "failed" && (
          <Button
            data-testid="onboarding-first-map-retry"
            variant="primary"
            size="lg"
            className="w-full max-w-75 justify-center py-3 shadow-sm"
            onClick={() => (state.file ? void upload(state.file) : setState({ kind: "pick" }))}
          >
            {state.file ? "Try again" : "Try another file"}
          </Button>
        )}
        {state.kind === "failed" && state.file && (
          <Button
            data-testid="onboarding-first-map-another"
            variant="link"
            className="text-base [text-shadow:var(--ob-halo)]"
            onClick={() => setState({ kind: "pick" })}
          >
            Choose another file
          </Button>
        )}
        {state.kind !== "done" && (
          <div className="flex min-h-5.5 justify-center">
            <Button data-testid="onboarding-first-map-skip" variant="link" className="text-base [text-shadow:var(--ob-halo)]" onClick={skip}>
              {skipLabel(state, keepsUploading)}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
