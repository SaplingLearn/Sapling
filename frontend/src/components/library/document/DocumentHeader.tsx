"use client";
import React from "react";
import Link from "next/link";

import { BackLink } from "@/components/BackLink";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui";
import { useNotesState, usePane } from "@/components/workspace/WorkspaceContext";
import { documentOriginalUrl, type EnrolledCourse } from "@/lib/api";
import { notesAction, notesHref } from "@/lib/original/notesAction";
import type { Document as Doc } from "@/lib/types";

import { TYPES, addedLabel, courseLabel, originalStateOf, titleOf } from "../libraryModel";

/** A phone's screen is short: there the header scrolls away with the page. */
export const DOCUMENT_BAR = "px-6 max-md:static";
export const DOCUMENT_PAGE = "max-md:overflow-y-auto";

/** Back to the Library. In a tab the tab row has it, except on a phone. */
export function LibraryBack() {
  const { workspace } = usePane();
  if (!workspace) return <BackLink href="/library" label="Library" />;
  return <span className="md:hidden"><BackLink label="Library" ariaLabel="Back to Library" onClick={workspace.toLibrary} /></span>;
}

/** To the document's notes. With tabs it says whether there are any yet. */
function NotesButton({ doc }: { doc: Doc }) {
  const { workspace } = usePane();
  // A tab with its notes knows better than the Library's list.
  const state = useNotesState(doc.id) ?? (doc.has_notes ? "ready" : "none");
  const { label, href } = workspace ? notesAction(doc.id, state) : { label: "Notes", href: notesHref(doc.id) };
  const open = (e: React.MouseEvent) => {
    if (!workspace || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    workspace.open(doc.id, "notes", { write: state === "none" });
  };
  return <Link className="btn btn--primary" data-testid="library-document-notes" href={href} onClick={open}>{label}</Link>;
}

function Facts({ doc, course, made }: { doc: Doc; course: EnrolledCourse | null; made: boolean }) {
  const facts = [
    course ? courseLabel(course) : "No course",
    TYPES[doc.category].label,
    ...(doc.page_count ? [`${doc.page_count} ${doc.page_count === 1 ? "page" : "pages"}`] : []),
    `Added ${addedLabel(doc.created_at)}`,
    ...(made ? ["Fonts may differ from the original"] : []),
  ];
  return (
    <span className="flex flex-wrap items-center gap-x-2" data-testid="library-document-facts">
      {course?.color && <span aria-hidden="true" className="size-2 rounded-full" style={{ background: course.color }} />}
      {facts.join(" · ")}
    </span>
  );
}

export function DocumentHeader({ doc, course, busy, office, made, onReadAgain, readAgainRef }: {
  doc: Doc;
  course: EnrolledCourse | null;
  /** A reading is under way. */
  busy: boolean;
  /** A file the browser cannot show, only download. */
  office: boolean;
  /** Its pages were drawn by Sapling, not by the program that made it. */
  made: boolean;
  onReadAgain: () => void;
  readAgainRef: React.Ref<HTMLButtonElement>;
}) {
  const stored = originalStateOf(doc) === "stored";
  return (
    <TopBar
      className={DOCUMENT_BAR}
      title={<span className="[overflow-wrap:anywhere]">{titleOf(doc)}</span>}
      subtitle={<Facts doc={doc} course={course} made={made} />}
      actions={
        <>
          {stored && (
            <>
              <a className="btn" data-testid="library-document-original" href={documentOriginalUrl(doc.id)} target="_blank" rel="noopener noreferrer">
                {office ? "Download original" : "View original"}<span className="sr-only"> (opens in a new tab)</span>
              </a>
              <Button ref={readAgainRef} aria-disabled={busy} data-testid="library-document-read-again" onClick={() => { if (!busy) onReadAgain(); }}>
                {busy ? "Reading…" : "Read again"}
              </Button>
            </>
          )}
          <NotesButton doc={doc} />
          <LibraryBack />
        </>
      }
    />
  );
}
