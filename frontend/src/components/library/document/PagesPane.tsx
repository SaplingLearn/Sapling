"use client";
/** The file's pages, or in plain words why they are not here and what to do. */
import React from "react";

import { Skeleton } from "@/components/Skeleton";
import { TextPages, type NoPages } from "@/components/original/TextPages";
import type { DocumentText } from "@/components/original/useDocumentText";
import { Button, EmptyState } from "@/components/ui";
import { documentOriginalUrl, type AttachedOriginal } from "@/lib/api";
import type { Document as Doc } from "@/lib/types";

import { titleOf } from "../libraryModel";
import { AddFile } from "./AddFile";
import { PageViewer, type PageTarget } from "./PageViewer";
import type { Pages } from "./useOriginalPages";

const megabytes = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;

export interface PagesPaneProps {
  doc: Doc;
  userId: string;
  pages: Pages;
  /** What was read from the file, in a tab, when its pages cannot be shown. */
  text: DocumentText;
  target: PageTarget | null;
  named: ReadonlySet<number>;
  onAgree: () => void;
  onRetry: () => void;
  onAdded: (original: AttachedOriginal) => void;
}

function FileLink({ doc, children }: { doc: Doc; children: React.ReactNode }) {
  return (
    <a className="btn" href={documentOriginalUrl(doc.id)} target="_blank" rel="noopener noreferrer">
      {children}<span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function Failed({ doc, why, retry }: { doc: Doc; why: "gone" | "download" | "open"; retry: () => void }) {
  const again = <Button variant="primary" onClick={retry}>Try again</Button>;
  if (why === "open") {
    return (
      <EmptyState
        testid="library-document-failed"
        icon="file"
        title="These pages cannot be shown"
        body="The file may be damaged or locked with a password. Its summary and concepts are still here."
        action={<><FileLink doc={doc}>View original</FileLink><Button onClick={retry}>Try again</Button></>}
      />
    );
  }
  return (
    <EmptyState
      testid="library-document-failed"
      icon="file"
      title="The pages did not load"
      body={why === "gone"
        ? "Sapling could not find the saved file. Try once more, and if it is still missing, reload the page."
        : "The file did not arrive. Check your connection and try again."}
      action={again}
    />
  );
}

/** Everything but the pages themselves. */
function Notice({ doc, userId, pages, onAgree, onRetry, onAdded }: Omit<PagesPaneProps, "target" | "named" | "text">) {
  switch (pages.kind) {
    case "missing":
      return <AddFile docId={doc.id} fileName={doc.file_name} userId={userId} onAdded={onAdded} />;
    case "removed":
      return (
        <EmptyState
          testid="library-document-removed"
          icon="file"
          title="The file is no longer kept"
          body="The original was removed from Sapling, so its pages cannot be shown. Its summary and concepts are still here."
        />
      );
    case "unavailable":
      return (
        <EmptyState
          testid="library-document-unavailable"
          icon="file"
          title="There is no file to show"
          body={doc.course_id
            ? "Sapling does not have a file for this document. Its summary and concepts are still here."
            : "This document is not in a course. Move it into one from the Library to add its file."}
        />
      );
    case "office":
      return (
        <EmptyState
          testid="library-document-office"
          icon="file"
          title="These pages cannot be shown"
          body="Download the file to open it on your computer. Its summary and concepts are still here."
          action={<FileLink doc={doc}>Download the file</FileLink>}
        />
      );
    case "ask":
      return (
        <EmptyState
          testid="library-document-ask"
          icon="file"
          title={`This file is ${megabytes(pages.bytes)}`}
          body="Showing its pages downloads the whole file. On a phone plan you may want to wait for wifi."
          action={<Button variant="primary" onClick={onAgree}>Show the pages</Button>}
        />
      );
    case "failed":
      return <Failed doc={doc} why={pages.why} retry={onRetry} />;
    default:
      return null;
  }
}

/** Said only when it is slow: pages already made arrive at once. */
const SAY_AFTER_MS = 1500;

function Loading({ made }: { made: boolean }) {
  const [slow, setSlow] = React.useState(false);
  React.useEffect(() => {
    if (!made) return;
    const timer = setTimeout(() => setSlow(true), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [made]);
  return (
    <div className="relative h-full bg-bg-soft p-5">
      <Skeleton height="100%" />
      <p role="status" className="absolute inset-x-0 top-1/3 m-0 px-6 text-center text-md text-text-dim">
        {slow && "Preparing the pages. This takes a few seconds the first time."}
      </p>
    </div>
  );
}

export function PagesPane(props: PagesPaneProps) {
  const { doc, userId, pages, text, target, named, onAgree, onRetry, onAdded } = props;
  const loading = pages.kind === "loading" || text.status === "loading";
  const pane = React.useRef<HTMLDivElement>(null);
  // Loading takes the button's place, so the focus waits on the pane.
  const andFocusPane = (act: () => void) => () => { pane.current?.focus(); act(); };

  return (
    <div ref={pane} tabIndex={-1} aria-busy={loading} data-testid="library-document-pane" data-pages={pages.kind} className="size-full outline-none">
      <p role="status" className="sr-only">{loading ? "Loading the pages" : pages.kind === "ready" ? "Pages loaded" : ""}</p>
      {loading && <Loading made={pages.kind === "loading" && pages.made} />}
      {pages.kind === "ready" && <PageViewer pdf={pages.pdf} title={titleOf(doc)} target={target} named={named} />}
      {text.status === "ready" && (
        <TextPages
          why={pages.kind as NoPages} text={text.text} title={titleOf(doc)}
          download={<FileLink doc={doc}>Download the file</FileLink>}
          addFile={<AddFile docId={doc.id} fileName={doc.file_name} userId={userId} onAdded={onAdded} />}
        />
      )}
      {!loading && text.status !== "ready" && pages.kind !== "ready" && (
        <div className="h-full overflow-y-auto p-6">
          <Notice {...props} onAgree={andFocusPane(onAgree)} onRetry={andFocusPane(onRetry)} />
        </div>
      )}
    </div>
  );
}
