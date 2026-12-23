"use client";

import React from "react";

import { UploadWhereModal } from "@/components/library/UploadWhereModal";
import { rowsFor, type UploadRow } from "@/components/library/useUploadQueue";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { paletteFor } from "@/lib/data";

const COURSE: EnrolledCourse = {
  enrollment_id: "e-preview",
  course_id: "c-preview",
  course_code: "CS 131",
  course_name: "Combinatoric Structures",
  school: "CAS",
  department: "CS",
  color: paletteFor("c-preview"),
  nickname: null,
  node_count: 0,
  enrolled_at: "2026-09-02T00:00:00Z",
  term: "Fall 2026",
};

interface ScriptedFile {
  name: string;
  /** When its first step lands, and how long each later step takes, in ms. */
  startAt: number;
  pace: number;
  concepts: string[];
  /** Fails at this step instead of finishing. */
  failAt?: string;
}

const LECTURE: ScriptedFile = {
  name: "Lecture 7 - Graph Theory.pdf",
  startAt: 300,
  pace: 1,
  concepts: [
    "Graphs", "Adjacency Matrix", "Graph Traversal", "Breadth-First Search", "Depth-First Search",
    "Connected Components", "Trees", "Spanning Trees", "Bipartite Graphs", "Euler Paths",
    "Hamiltonian Cycles", "Graph Coloring",
  ],
};
const SLIDES: ScriptedFile = {
  name: "Week 8 slides - Counting.pptx",
  startAt: 700,
  pace: 1.5,
  concepts: [
    "Permutations", "Combinations", "Binomial Theorem", "Pigeonhole Principle",
    "Inclusion-Exclusion", "Pascal's Triangle", "Stars and Bars", "Graphs",
    "Recurrence Relations", "Generating Functions",
  ],
};
const NOTES: ScriptedFile = {
  name: "Induction notes.docx",
  startAt: 1100,
  pace: 2.1,
  concepts: [
    "Mathematical Induction", "Strong Induction", "Well-Ordering Principle",
    "Recursive Definitions", "Structural Induction", "Loop Invariants",
  ],
};

const SCENARIOS: Record<string, ScriptedFile[]> = {
  "One file": [LECTURE],
  "Three files": [LECTURE, SLIDES, NOTES],
  "One fails": [LECTURE, { ...SLIDES, failAt: "extract" }],
};

/** The server's steps in order, with how long each takes at pace 1. */
const STEPS: readonly (readonly [string, number])[] = [
  ["start", 500], ["extracting_text", 1400], ["extracted_text", 200], ["classify", 1300],
  ["classified", 0], ["extract", 3600], ["extracted", 200], ["graph_update", 700],
  ["graph_updated", 200], ["finalize", 500],
];

/** Plays `files` against the rows: every step, then the saved result. */
function play(
  files: ScriptedFile[],
  patch: (index: number, change: Partial<UploadRow>) => void,
  nextSeq: () => number,
): () => void {
  const timers: ReturnType<typeof setTimeout>[] = [];
  files.forEach((file, index) => {
    let at = file.startAt;
    let failed = false;
    for (const [step, ms] of STEPS) {
      if (failed) break;
      if (file.failAt === step) {
        failed = true;
        timers.push(setTimeout(() => patch(index, {
          status: "error", error: "Document processing failed. Please try again.",
        }), at + 900));
        break;
      }
      timers.push(setTimeout(() => patch(index, { step }), at));
      at += ms * file.pace;
    }
    if (!failed) {
      timers.push(setTimeout(() => patch(index, {
        status: "done", documentId: `doc-${index}`, concepts: file.concepts, finishedSeq: nextSeq(),
      }), at));
    }
  });
  return () => timers.forEach(clearTimeout);
}

export default function UploadPreview() {
  const [scenario, setScenario] = React.useState<keyof typeof SCENARIOS>("Three files");
  const [run, setRun] = React.useState(0);
  const [rows, setRows] = React.useState<UploadRow[]>([]);

  React.useEffect(() => {
    const files = SCENARIOS[scenario];
    setRows(rowsFor(files.map(f => new File(["preview"], f.name))).map(r => ({
      ...r, status: "uploading" as const, step: "starting",
    })));
    let seq = 0;
    return play(
      files,
      (index, change) => setRows(prev => prev.map((r, i) => (i === index ? { ...r, ...change } : r))),
      () => seq++,
    );
  }, [scenario, run]);

  const busy = rows.some(r => r.status === "uploading");
  const finished = rows.length > 0 && !busy;

  return (
    <div className="min-h-screen bg-bg flex flex-col">
      <div className="flex items-center gap-2 py-3 px-5 border-b border-b-border">
        <span className="text-md font-semibold text-text-dim mr-2">Upload progress preview</span>
        {Object.keys(SCENARIOS).map(name => (
          <button
            key={name}
            className={cn("btn btn--sm", name === scenario ? "btn--primary" : "btn--ghost")}
            onClick={() => { setScenario(name); setRun(n => n + 1); }}
          >{name}</button>
        ))}
        <button className="btn btn--sm btn--ghost" onClick={() => setRun(n => n + 1)}>Replay</button>
      </div>

      <div className="relative flex-1 min-h-190">
        <UploadWhereModal
          key={`${scenario}-${run}`}
          userId="upload-preview"
          rows={rows}
          courses={[COURSE]}
          folders={[]}
          courseId={COURSE.course_id}
          onCourseId={() => {}}
          folderId={null}
          onFolderId={() => {}}
          suggested={null}
          started
          busy={busy}
          finished={finished}
          onConfirm={() => {}}
          onRetry={() => setRun(n => n + 1)}
          onCancelRow={() => {}}
          onClose={() => setRun(n => n + 1)}
          closing={false}
        />
      </div>
    </div>
  );
}
