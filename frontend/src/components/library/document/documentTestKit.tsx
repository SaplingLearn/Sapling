/** Shared by the document page's suites: a document, a file of pages, a run the test drives. */
import { vi } from "vitest";
import { render, screen } from "@testing-library/react";

import type { EnrolledCourse, UploadEvent, UploadOutcome } from "@/lib/api";
import type { PdfPages, TextMatch } from "@/lib/pdf/openPdf";
import type { Document as Doc } from "@/lib/types";

import { DocumentScreen } from "./DocumentScreen";

export const COURSE = {
  enrollment_id: "e1", course_id: "c1", course_code: "MATH210", course_name: "Linear Algebra", color: "teal",
} as EnrolledCourse;

export const DOC: Doc = {
  id: "d1", user_id: "u1", course_id: "c1", file_name: "Determinants Lecture 7.pdf", category: "lecture_notes",
  summary: "Why a zero determinant means no inverse.",
  concept_notes: [
    { name: "Determinants", description: "How a matrix scales area.", node_id: "n1" },
    { name: "Inverses", description: "Undoing a matrix.", node_id: "n2" },
  ],
  page_count: 3, created_at: "2026-11-05T12:00:00Z", processed_at: "2026-11-05T12:00:00Z",
  has_original: true, original_state: "stored", has_preview: true, original_size: 1000,
};

export function pagesOf(words: Record<string, TextMatch>, pageCount = 3): PdfPages & { close: ReturnType<typeof vi.fn<() => void>> } {
  return {
    pageCount,
    pageSize: async () => ({ width: 600, height: 800 }),
    render: async () => {},
    layWords: async () => {},
    find: async text => words[text] ?? null,
    findOn: async (page, text) => (words[text]?.page === page ? [words[text].boxes] : []),
    close: vi.fn<() => void>(),
  };
}

export const ON_PAGE_TWO: TextMatch = { page: 2, boxes: [{ x: 0.1, y: 0.5, w: 0.3, h: 0.05 }] };

/** A run the test moves along: what the server sends, then how it ends. */
export function drivenRun() {
  let onEvent: (e: UploadEvent) => void = () => {};
  let signal: AbortSignal | undefined;
  let end!: { resolve: (o: UploadOutcome) => void; reject: (e: unknown) => void };
  const finished = new Promise<UploadOutcome>((resolve, reject) => { end = { resolve, reject }; });
  return {
    stream: (_id: string, on: (e: UploadEvent) => void, s?: AbortSignal) => {
      onEvent = on;
      signal = s;
      return finished;
    },
    send: (step: string, data?: Record<string, unknown>) => onEvent({ type: "status", step, message: "", data }),
    end,
    get aborted() { return signal?.aborted; },
  };
}

export async function openDocument(props: { again?: boolean } = {}) {
  const view = render(<DocumentScreen docId="d1" {...props} />);
  await screen.findByTestId("library-document-facts");
  return view;
}
