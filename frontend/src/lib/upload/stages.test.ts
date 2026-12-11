import { describe, expect, it } from "vitest";

import {
  UPLOAD_STAGES,
  cappedNoteOf,
  conceptNamesOf,
  doingFor,
  isUploadStep,
  progressFor,
  segmentFill,
} from "./stages";

/** The steps a streamed upload sends, in the server's order. */
const SERVER_ORDER = [
  "start", "extracting_text", "extracted_text", "classify", "classified",
  "extract", "extracted", "graph_update", "graph_updated", "finalize",
];

describe("upload stages", () => {
  it("places every step the server sends", () => {
    for (const step of SERVER_ORDER) expect(isUploadStep(step), step).toBe(true);
  });

  it("never moves the bar backwards through the server's order", () => {
    let last = progressFor("starting");
    for (const step of SERVER_ORDER) {
      const now = progressFor(step);
      expect(now.from, `${step} starts`).toBeGreaterThanOrEqual(last.from);
      expect(now.to, `${step} ends`).toBeGreaterThan(now.from);
      expect(now.stage, `${step} stage`).toBeGreaterThanOrEqual(last.stage);
      last = now;
    }
    expect(last.to).toBeLessThan(1);
  });

  it("keeps each step inside its own stage's slice of the bar", () => {
    for (const step of ["starting", ...SERVER_ORDER]) {
      const p = progressFor(step);
      const stage = UPLOAD_STAGES[p.stage];
      expect(p.from, step).toBeGreaterThanOrEqual(stage.start);
      expect(p.to, step).toBeLessThanOrEqual(stage.end);
    }
  });

  it("the stages tile the bar end to end", () => {
    expect(UPLOAD_STAGES[0].start).toBe(0);
    expect(UPLOAD_STAGES[UPLOAD_STAGES.length - 1].end).toBe(1);
    for (let i = 1; i < UPLOAD_STAGES.length; i++) {
      expect(UPLOAD_STAGES[i].start).toBe(UPLOAD_STAGES[i - 1].end);
    }
  });

  it("treats a step it does not know as the start", () => {
    expect(isUploadStep("done")).toBe(false);
    expect(isUploadStep("toString")).toBe(false);
    expect(isUploadStep(undefined)).toBe(false);
    expect(progressFor("mystery")).toEqual(progressFor("starting"));
    expect(doingFor(undefined)).toBe(UPLOAD_STAGES[0].doing);
  });

  it("says what the file is doing at each stage", () => {
    expect(doingFor("extracting_text")).toBe("Reading the file…");
    expect(doingFor("extract")).toBe("Summarizing and finding concepts…");
    expect(doingFor("graph_update")).toBe("Linking the concepts to your tree…");
  });

  it("fills a segment by the bar's share of its stage", () => {
    const stage = UPLOAD_STAGES[1];
    expect(segmentFill(stage, 0)).toBe(0);
    expect(segmentFill(stage, stage.start)).toBe(0);
    expect(segmentFill(stage, (stage.start + stage.end) / 2)).toBeCloseTo(0.5);
    expect(segmentFill(stage, stage.end)).toBe(1);
    expect(segmentFill(stage, 1)).toBe(1);
  });

  it("reads concept names off a result, skipping anything that is not a name", () => {
    expect(conceptNamesOf({ concepts: { concepts: [{ name: "Limits" }, { name: " " }, {}, { name: 3 }] } }))
      .toEqual(["Limits"]);
    expect(conceptNamesOf({})).toEqual([]);
    expect(conceptNamesOf(null)).toEqual([]);
  });
});

describe("cappedNoteOf", () => {
  it("says how many new concepts were added and how many were left out", () => {
    expect(cappedNoteOf({ concepts_capped: { kept: 6, found: 10, limit: 6, similar: 2 } }))
      .toBe("Added 6 new concepts, the most one upload adds. 4 more were left out.");
    expect(cappedNoteOf({ concepts_capped: { kept: 6, found: 7, limit: 6 } }))
      .toBe("Added 6 new concepts, the most one upload adds. 1 more was left out.");
  });

  it("says nothing when the cap left nothing out or the field is missing", () => {
    expect(cappedNoteOf({ concepts_capped: { kept: 3, found: 3, limit: 6 } })).toBeNull();
    expect(cappedNoteOf({ concepts_capped: null })).toBeNull();
    expect(cappedNoteOf({})).toBeNull();
    expect(cappedNoteOf(null)).toBeNull();
  });
});
