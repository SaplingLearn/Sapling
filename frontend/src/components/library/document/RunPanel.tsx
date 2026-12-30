"use client";
/** The file being read again, in the pages' place. */
import React from "react";

import { ReadingScene } from "@/components/upload/ReadingScene";
import { UploadStageBar } from "@/components/upload/UploadStageBar";
import { Button } from "@/components/ui";
import type { EnrolledCourse } from "@/lib/api";
import type { PdfPages } from "@/lib/pdf/openPdf";
import type { Document as Doc } from "@/lib/types";
import { doingFor } from "@/lib/upload/stages";

import { courseLabel } from "../libraryModel";
import type { ReadAgain } from "./useReadAgain";

export function RunPanel({ doc, course, pdf, run, onCancel, onFinish }: {
  doc: Doc;
  course: EnrolledCourse | null;
  pdf: PdfPages | null;
  run: Extract<ReadAgain, { phase: "running" }>;
  onCancel: () => void;
  onFinish: () => void;
}) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => { heading.current?.focus(); }, []);
  const saved = run.changes !== null;

  return (
    <div className="@container h-full overflow-y-auto p-6" data-testid="library-document-run">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="h-serif m-0 text-2xl font-medium outline-none">
            Reading the file again
          </h2>
          <p role="status" className="m-0 mt-1 text-md text-text-dim" data-testid="library-document-run-stage">
            {saved ? "Saved to your library." : doingFor(run.step)}
          </p>
        </div>
        {/* One button, so the focus stays on it when the server finishes. */}
        <Button onClick={saved ? onFinish : onCancel} data-testid="library-document-run-stop">
          {saved ? "See what changed" : "Cancel"}
        </Button>
      </div>
      <UploadStageBar status={saved ? "done" : "uploading"} step={run.step} className="mb-6" testid="library-document-run-bar" />
      <ReadingScene
        pdf={pdf}
        course={{ id: course?.course_id ?? doc.course_id ?? doc.id, label: course ? courseLabel(course) : "Your tree", color: course?.color ?? null }}
        planted={run.planted}
        found={run.found}
        active={!saved}
        onSettled={onFinish}
        testid="library-document-scene"
      />
    </div>
  );
}
