"use client";
import React from "react";
import Link from "next/link";

import { BackLink } from "@/components/BackLink";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui";
import { documentOriginalUrl, type EnrolledCourse } from "@/lib/api";
import type { Document as Doc } from "@/lib/types";

import { TYPES, addedLabel, courseLabel, notesHref, originalStateOf, titleOf } from "../libraryModel";

/** A phone's screen is short: there the header scrolls away with the page. */
export const DOCUMENT_BAR = "px-6 max-md:static";
export const DOCUMENT_PAGE = "max-md:overflow-y-auto";

export const LIBRARY_BACK = <BackLink href="/library" label="Library" />;

function Facts({ doc, course }: { doc: Doc; course: EnrolledCourse | null }) {
  const facts = [
    course ? courseLabel(course) : "No course",
    TYPES[doc.category].label,
    ...(doc.page_count ? [`${doc.page_count} ${doc.page_count === 1 ? "page" : "pages"}`] : []),
    `Added ${addedLabel(doc.created_at)}`,
  ];
  return (
    <span className="flex flex-wrap items-center gap-x-2" data-testid="library-document-facts">
      {course?.color && <span aria-hidden="true" className="size-2 rounded-full" style={{ background: course.color }} />}
      {facts.join(" · ")}
    </span>
  );
}

export function DocumentHeader({ doc, course, busy, office, onReadAgain, readAgainRef }: {
  doc: Doc;
  course: EnrolledCourse | null;
  /** A reading is under way. */
  busy: boolean;
  office: boolean;
  onReadAgain: () => void;
  readAgainRef: React.Ref<HTMLButtonElement>;
}) {
  const stored = originalStateOf(doc) === "stored";
  return (
    <TopBar
      className={DOCUMENT_BAR}
      title={<span className="[overflow-wrap:anywhere]">{titleOf(doc)}</span>}
      subtitle={<Facts doc={doc} course={course} />}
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
          <Link className="btn btn--primary" data-testid="library-document-notes" href={notesHref(doc.id)}>Notes</Link>
          {LIBRARY_BACK}
        </>
      }
    />
  );
}
