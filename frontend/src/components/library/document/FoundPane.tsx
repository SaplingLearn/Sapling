"use client";
/** What Sapling read out of the document: summary, key concepts, next steps. */
import React from "react";

import type { Document as Doc } from "@/lib/types";

import { LibraryDocNext } from "../LibraryDocNext";
import { ConceptList, type ConceptListProps } from "./ConceptList";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="h-serif m-0 mb-2 text-xl font-medium">{title}</h2>
      {children}
    </section>
  );
}

const NOTHING = "m-0 text-md leading-normal text-text-dim";

export function FoundPane({ doc, canRead, ...list }: {
  doc: Doc;
  /** The file is saved, so it can be read (again) from this page. */
  canRead: boolean;
} & Omit<ConceptListProps, "concepts">) {
  const concepts = doc.concept_notes ?? [];
  return (
    <div className="flex flex-col gap-7 p-6" data-testid="library-document-found">
      <Section title="Summary">
        {doc.summary
          ? <p className="m-0 text-base leading-relaxed text-text text-pretty">{doc.summary}</p>
          : <p className={NOTHING}>There is no summary yet.</p>}
      </Section>
      <Section title={concepts.length ? `Key concepts (${concepts.length})` : "Key concepts"}>
        {concepts.length ? <ConceptList concepts={concepts} {...list} /> : (
          <p className={NOTHING}>
            No concepts yet. {canRead ? "Read the file again to look for some." : "They appear here once the file has been read."}
          </p>
        )}
      </Section>
      <LibraryDocNext doc={doc} />
    </div>
  );
}
