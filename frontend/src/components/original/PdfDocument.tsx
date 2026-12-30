"use client";

import React, { useRef, useState } from "react";
import "pdfjs-dist/legacy/web/pdf_viewer.css";

import { documentOriginalUrl } from "@/lib/api";
import type { DocumentView } from "@/lib/api/documentView";
import { useTabScroll } from "@/components/workspace/WorkspaceContext";
import { cn } from "@/lib/cn";

import { DocumentScreen } from "./DocumentScreen";
import { FindBar } from "./FindBar";
import { IconButton } from "./IconButton";
import { OriginalBar } from "./OriginalBar";
import { PageList } from "./PageList";
import { PageTools } from "./PageTools";
import { Message, PageSkeleton } from "./states";
import { useFind } from "./useFind";
import { useShowInPdf } from "./useShowInPdf";
import { usePdfViewer } from "./usePdfViewer";
import { ZoomTools } from "./ZoomTools";

const FAILURES = {
  password: "This PDF is locked with a password. Download it to open it.",
  corrupt: "This PDF could not be read. Download it to open it.",
  error: "This PDF could not be opened.",
};

// Find's marks in the notes' own highlight colour, not pdf.js's purple. They
// sit over the drawn page, so they multiply with it to leave the words dark.
// `!`: pdf.js's stylesheet is outside every layer.
const FOUND = cn(
  "[&_.textLayer]:mix-blend-multiply",
  "not-forced-colors:[&_.highlight]:[--highlight-bg-color:var(--highlight)]!",
  "not-forced-colors:[&_.highlight]:[--highlight-selected-bg-color:var(--sap-300)]!",
);

const SCAN = "This scan has no text to search";

export function PdfDocument({ view }: { view: DocumentView }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const url = documentOriginalUrl(view.document_id);
  // The fragment is never sent; a new one opens the file again.
  const pdf = usePdfViewer(attempt ? `${url}#${attempt}` : url, containerRef, pagesRef);
  const ready = pdf.status === "ready" && pdf.doc !== null;
  const failed = pdf.status !== "ready" && pdf.status !== "loading" ? pdf.status : null;
  useTabScroll(containerRef, ready);
  const findButton = useRef<HTMLButtonElement>(null);
  const find = useFind(pdf.busRef, ready, findButton);
  const showWords = useShowInPdf(pdf.busRef, containerRef, ready, find.open);
  const canFind = ready && pdf.hasText !== false;

  const tools = failed ? undefined : (
    <>
      <PageTools
        page={pdf.page}
        total={pdf.doc?.numPages ?? 0}
        onGo={pdf.goTo}
        listOpen={listOpen}
        onToggleList={() => setListOpen((open) => !open)}
      />
      <ZoomTools zoom={{ percent: pdf.percent, mode: pdf.mode, set: pdf.setZoom }} />
      <IconButton
        ref={findButton}
        label="Find"
        icon="find"
        title={pdf.hasText === false ? SCAN : "Find"}
        data-testid="original-find"
        aria-disabled={!canFind}
        aria-expanded={find.open}
        onClick={() => { if (canFind) { if (find.open) find.close(); else find.show(); } }}
      />
    </>
  );

  return (
    <DocumentScreen
      view={view}
      onShow={showWords}
      bar={<OriginalBar view={view} tools={tools} />}
      onFindShortcut={canFind ? find.show : undefined}
    >
      {listOpen && ready && pdf.doc && <PageList doc={pdf.doc} page={pdf.page} onGo={pdf.goTo} />}
      <div className="relative flex-1 min-w-0 min-h-0">
        {find.open && <FindBar find={find} />}
        {/* pdf.js requires a positioned scroller with the pages inside it. */}
        <div
          ref={containerRef}
          data-testid="original-viewer"
          tabIndex={0}
          aria-label={view.file_name}
          role="region"
          className={cn("absolute inset-0 overflow-auto pt-4 pb-24 px-3 max-md:px-1 [&_.page]:shadow-md", FOUND)}
        >
          <div ref={pagesRef} className="pdfViewer" />
        </div>
        {pdf.status === "loading" && <PageSkeleton overlay />}
        {failed && (
          <div className="absolute inset-0 overflow-auto bg-ink-0">
            <Message
              text={FAILURES[failed]}
              onRetry={failed === "error" ? () => setAttempt((n) => n + 1) : undefined}
              downloadUrl={view.has_file ? url : undefined}
              fileName={view.file_name}
            />
          </div>
        )}
      </div>
    </DocumentScreen>
  );
}
