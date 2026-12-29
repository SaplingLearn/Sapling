/**
 * An upload's progress as the student sees it: five stages, and how far along
 * the bar each server step puts a file.
 *
 * The server reports steps, not a percentage (backend
 * `services/document_pipeline.py::step_events` and `services/documents/stream.py`):
 * `start`, `extracting_text`, `extracted_text`, `classify`, `classified`,
 * `extract`, `extracted`, `graph_update`, `graph_updated`, then the `finalize`
 * result. Each step here names the stage it belongs to and a slice of the bar:
 * the bar jumps to `from` when the step arrives and creeps towards `to` over
 * `creepMs`, so it keeps moving through a long model call without ever
 * claiming the next step before the server does.
 *
 * `starting` is the client's own first step, set before any event arrives.
 */

export type UploadStageId = "read" | "sort" | "concepts" | "link" | "save";

export interface UploadStage {
  id: UploadStageId;
  /** What the row says while a file is in this stage. */
  doing: string;
  /** Where the stage starts and ends on the whole bar, 0..1. */
  start: number;
  end: number;
}

export const UPLOAD_STAGES: readonly UploadStage[] = [
  { id: "read", doing: "Reading the file…", start: 0, end: 0.28 },
  { id: "sort", doing: "Working out what kind of document it is…", start: 0.28, end: 0.46 },
  { id: "concepts", doing: "Summarizing and finding concepts…", start: 0.46, end: 0.85 },
  { id: "link", doing: "Linking the concepts to your tree…", start: 0.85, end: 0.95 },
  { id: "save", doing: "Saving to your library…", start: 0.95, end: 1 },
];

export interface StepProgress {
  /** Index into `UPLOAD_STAGES`. */
  stage: number;
  from: number;
  to: number;
  creepMs: number;
}

const STEPS: Record<string, StepProgress> = {
  starting: { stage: 0, from: 0.03, to: 0.1, creepMs: 6_000 },
  start: { stage: 0, from: 0.06, to: 0.16, creepMs: 8_000 },
  // Text extraction can be an OCR pass, the slowest step on a scanned file.
  extracting_text: { stage: 0, from: 0.1, to: 0.25, creepMs: 24_000 },
  extracted_text: { stage: 0, from: 0.26, to: 0.28, creepMs: 1_000 },
  classify: { stage: 1, from: 0.29, to: 0.43, creepMs: 10_000 },
  classified: { stage: 1, from: 0.44, to: 0.46, creepMs: 600 },
  // Summary and concepts run in parallel: the longest wait of a typed file.
  extract: { stage: 2, from: 0.47, to: 0.82, creepMs: 32_000 },
  extracted: { stage: 2, from: 0.84, to: 0.85, creepMs: 600 },
  graph_update: { stage: 3, from: 0.86, to: 0.93, creepMs: 6_000 },
  graph_updated: { stage: 3, from: 0.94, to: 0.95, creepMs: 600 },
  finalize: { stage: 4, from: 0.96, to: 0.99, creepMs: 4_000 },
};

/** True for a step the bar knows how to place. */
export function isUploadStep(step: unknown): step is string {
  return typeof step === "string" && Object.prototype.hasOwnProperty.call(STEPS, step);
}

/** Where `step` puts the bar, or the client's first step for anything unknown. */
export function progressFor(step: string | undefined): StepProgress {
  return (step && isUploadStep(step) ? STEPS[step] : undefined) ?? STEPS.starting;
}

/** The sentence a row shows while it is on `step`. */
export function doingFor(step: string | undefined): string {
  return UPLOAD_STAGES[progressFor(step).stage].doing;
}

/**
 * How full one stage's segment is when the whole bar stands at `value`:
 * 0 before the stage, 1 after it, the share in between.
 */
export function segmentFill(stage: UploadStage, value: number): number {
  if (value <= stage.start) return 0;
  if (value >= stage.end) return 1;
  return (value - stage.start) / (stage.end - stage.start);
}

/**
 * Concept names off an upload's `result` ({ concepts: { concepts: [{ name }] } }),
 * in the server's order (importance, descending).
 */
export function conceptNamesOf(
  result: { concepts?: { concepts?: Array<{ name?: unknown }> } } | null | undefined,
): string[] {
  const concepts = result?.concepts?.concepts;
  if (!Array.isArray(concepts)) return [];
  return concepts
    .map(c => c?.name)
    .filter((n): n is string => typeof n === "string" && n.trim().length > 0);
}

/**
 * Concept names off the `extracted` step's `data` ({ concepts: string[] }),
 * which come before the file is saved; undefined for any other step, or from
 * a server that does not send them.
 */
export function namedConceptsOf(event: { step: string; data?: Record<string, unknown> | null }): string[] | undefined {
  const names = event.step === "extracted" ? event.data?.concepts : undefined;
  if (!Array.isArray(names)) return undefined;
  return names.filter((n): n is string => typeof n === "string" && n.trim().length > 0);
}

/**
 * The upload's cap note (`concepts_capped`, backend services/concept_dedupe.py):
 * an upload adds at most `limit` new concepts. Null when nothing was left out.
 */
export interface ConceptsCapped {
  kept: number;
  found: number;
  limit: number;
  similar?: number;
}

/** "Added 6 new concepts, the most one upload adds. 4 more were left out." */
export function cappedNoteOf(
  result: { concepts_capped?: unknown } | null | undefined,
): string | null {
  const c = result?.concepts_capped as Partial<ConceptsCapped> | null | undefined;
  if (!c || typeof c.kept !== "number" || typeof c.found !== "number") return null;
  const more = c.found - c.kept;
  if (more <= 0) return null;
  const added = `Added ${c.kept} new ${c.kept === 1 ? "concept" : "concepts"}, the most one upload adds.`;
  return `${added} ${more} more ${more === 1 ? "was" : "were"} left out.`;
}
