"use client";
/**
 * One document: its own pages beside what Sapling found in them. The parts are
 * in this folder: `useDocument` (the row), `useOriginalPages` (the file),
 * `useConceptPages` (where it names each concept), `useReadAgain` (a run).
 */
import React from "react";
import { useRouter } from "next/navigation";

import { FullHeightScreen } from "@/components/FullHeightScreen";
import { TopBar } from "@/components/TopBar";
import { PassageBar } from "@/components/original/PassageBar";
import { useDocumentText } from "@/components/original/useDocumentText";
import { Button, EmptyState } from "@/components/ui";
import { usePane } from "@/components/workspace/WorkspaceContext";
import { useUser } from "@/context/UserContext";
import type { AttachedOriginal, EnrolledCourse } from "@/lib/api";
import type { TextMatch } from "@/lib/pdf/openPdf";
import type { Document as Doc } from "@/lib/types";

import { documentHref, originalStateOf, titleOf, viewOf } from "../libraryModel";
import { DocumentBody } from "./DocumentBody";
import { DOCUMENT_BAR, DOCUMENT_PAGE, DocumentHeader, LibraryBack } from "./DocumentHeader";
import { DocumentNotice } from "./DocumentNotice";
import { DocumentSkeleton } from "./DocumentSkeleton";
import { FoundPane } from "./FoundPane";
import type { PageTarget } from "./PageViewer";
import { PagesPane } from "./PagesPane";
import { ReadAgainDialog } from "./ReadAgainDialog";
import { RunPanel } from "./RunPanel";
import { useConceptPages, type ConceptPages } from "./useConceptPages";
import { useDocument, type DocumentHandle } from "./useDocument";
import { useDocumentTab } from "./useDocumentTab";
import { useOriginalPages } from "./useOriginalPages";
import { useReadAgain } from "./useReadAgain";

const NO_PAGES: ConceptPages = new Map();
/** Why there are no pages, when the text can stand in for them. */
const NO_PAGES_KINDS: ReadonlySet<string> = new Set(["missing", "removed", "unavailable", "office"]);
/** A course that has no colour of its own takes the tree's green. */
const PLAIN_COLOR = "var(--accent)";

/** Moves the focus to `to` when a reading ends and took the focused control with it. */
function useFocusAfterRun(phase: string, to: React.RefObject<HTMLElement | null>) {
  const before = React.useRef(phase);
  React.useEffect(() => {
    const ended = before.current === "running" && phase !== "running";
    before.current = phase;
    if (ended && (document.activeElement === document.body || !document.activeElement)) to.current?.focus();
  }, [phase, to]);
}

function OpenDocument({ doc, course, userId, again, handle }: {
  doc: Doc;
  course: EnrolledCourse | null;
  userId: string;
  again: boolean;
  handle: DocumentHandle;
}) {
  const { workspace } = usePane();
  const { pages, agree, retry } = useOriginalPages(doc, !!workspace);
  const text = useDocumentText(doc.id, !!workspace && NO_PAGES_KINDS.has(pages.kind));
  const { run, start, cancel, finish, dismiss } = useReadAgain(doc);
  const pdf = pages.kind === "ready" ? pages.pdf : null;
  const stored = originalStateOf(doc) === "stored";
  const running = run.phase === "running";

  const names = React.useMemo(() => (doc.concept_notes ?? []).map(c => c.name), [doc.concept_notes]);
  const found = useConceptPages(pdf, names);
  // With the reading in the pages' place there is no page to go to.
  const conceptPages = running ? NO_PAGES : found;
  const named = React.useMemo(
    () => new Set([...found.values()].flatMap(m => (m ? [m.page] : []))), [found],
  );

  const [picked, setPicked] = React.useState<{ name: string; target: PageTarget } | null>(null);
  // `again` leaves the address, and so the props, at once: what it said stays.
  const [linked] = React.useState(again);
  const [asking, setAsking] = React.useState(linked);
  const [added, setAdded] = React.useState(false);
  const notice = React.useRef<HTMLDivElement>(null);
  const readAgain = React.useRef<HTMLButtonElement>(null);
  useFocusAfterRun(run.phase, notice);

  const pick = (name: string, match: TextMatch) => setPicked({ name, target: { ...match } });
  const body = React.useRef<HTMLDivElement>(null);
  useDocumentTab(titleOf(doc), () => { if (stored) setAsking(true); });
  // Opened by a link, the dialog has no control to give the focus back to.
  const closed = linked && !asking && run.phase === "idle";
  React.useEffect(() => {
    if (closed && document.activeElement === document.body) readAgain.current?.focus();
  }, [closed]);
  const confirm = () => {
    setAsking(false);
    setAdded(false);
    setPicked(null);
    start();
  };
  const clearNotice = () => {
    readAgain.current?.focus();
    dismiss();
    setAdded(false);
  };
  const onAdded = ({ has_original, original_state, has_preview, has_pages, original_size, page_count }: AttachedOriginal) => {
    handle.patch({ has_original, original_state, has_preview, has_pages, original_size, page_count });
    setAdded(true);
    notice.current?.focus();
  };

  return (
    <FullHeightScreen className={DOCUMENT_PAGE}>
      <DocumentHeader
        doc={doc}
        course={course}
        busy={running}
        office={pages.kind === "office" || !!doc.has_pages}
        made={pages.kind === "ready" && pages.made}
        onReadAgain={() => setAsking(true)}
        readAgainRef={readAgain}
      />
      <DocumentNotice ref={notice} run={run} added={added} onReadAgain={() => setAsking(true)} onDismiss={clearNotice} />
      <p role="status" className="sr-only">
        {picked && `${picked.name || "The passage"} is marked on page ${picked.target.page}`}
      </p>
      <div ref={body} className="relative md:min-h-0 md:flex-1">
        <DocumentBody
          tall={!running && (pages.kind === "ready" || pages.kind === "loading" || text.status === "loading" || text.status === "ready")}
          pages={running
            ? <RunPanel doc={doc} course={course} pdf={pdf} run={run} onCancel={cancel} onFinish={finish} />
            : (
              <PagesPane
                doc={doc} userId={userId} pages={pages} text={text} target={picked?.target ?? null} named={named}
                onAgree={agree} onRetry={() => { retry(); handle.reload(); }} onAdded={onAdded}
              />
            )}
          found={
            <FoundPane
              doc={doc}
              canRead={stored}
              color={course?.color ?? PLAIN_COLOR}
              pages={conceptPages}
              changes={run.phase === "done" ? run.changes : null}
              picked={picked?.name || null}
              onPick={pick}
            />
          }
        />
        {workspace && <PassageBar docId={doc.id} name={titleOf(doc)} pages={pages} pageRef={body} onFound={match => pick("", match)} />}
      </div>
      <ReadAgainDialog open={asking && stored} title={titleOf(doc)} onClose={() => setAsking(false)} onConfirm={confirm} />
    </FullHeightScreen>
  );
}

const ABSENT = {
  failed: { title: "Your Library did not load", body: "Check your connection and try again." },
  trashed: { title: "This document is in the Trash", body: "Restore it from the Trash in your Library to open it." },
  unknown: { title: "This document is not in your Library", body: "It may have been deleted, or the link may be for another account." },
};

function Absent({ status, retry }: { status: keyof typeof ABSENT; retry: () => void }) {
  return (
    <FullHeightScreen className={DOCUMENT_PAGE}>
      <TopBar className={DOCUMENT_BAR} title="Document" actions={<LibraryBack />} />
      <div className="overflow-y-auto p-6">
        <EmptyState
          {...ABSENT[status]}
          testid={`library-document-${status}`}
          icon="file"
          action={status === "failed"
            ? <Button variant="primary" onClick={retry}>Try again</Button>
            : { label: "Go to the Library", href: "/library" }}
        />
      </div>
    </FullHeightScreen>
  );
}

export function DocumentScreen({ docId, again = false }: { docId: string; again?: boolean }) {
  const { userId, userReady } = useUser();
  const router = useRouter();
  const handle = useDocument(userReady ? userId : "", docId);

  const { workspace, tabId } = usePane();

  // Asked once: a reload or a step back must not ask again.
  React.useEffect(() => {
    if (!again) return;
    if (workspace && tabId) workspace.started(tabId);
    else router.replace(documentHref(docId), { scroll: false });
  }, [again, docId, router, workspace, tabId]);

  const { read } = handle;
  // A page written in Sapling is only its notes.
  const written = !!workspace && read.status === "ready" && viewOf(read.doc) === "notes";
  React.useEffect(() => {
    if (written && workspace && tabId) workspace.showInstead(tabId, docId, "notes");
  }, [written, workspace, tabId, docId]);
  if (read.status === "loading" || written) return <DocumentSkeleton />;
  if (read.status !== "ready") return <Absent status={read.status} retry={handle.reload} />;
  return <OpenDocument doc={read.doc} course={read.course} userId={userId} again={again} handle={handle} />;
}
