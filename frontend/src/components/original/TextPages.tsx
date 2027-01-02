"use client";
/** The text Sapling read from a file, in the place of pages it cannot show. */
import React from "react";
import dynamic from "next/dynamic";

import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui";
import { useTabScroll } from "@/components/workspace/WorkspaceContext";
import { cn } from "@/lib/cn";

// The markdown code is heavy, and only this kind of document needs it.
const MarkdownChat = dynamic(
  () => import("@/components/chat/MarkdownChat").then(m => m.MarkdownChat),
  { ssr: false, loading: () => <Skeleton height="12em" /> },
);

export type NoPages = "missing" | "removed" | "unavailable" | "office";

const WHY: Record<NoPages, string> = {
  missing: "The file is not saved here, so this is the text Sapling read from it.",
  removed: "The file is no longer kept, so this is the text Sapling read from it.",
  unavailable: "There is no file to show, so this is the text Sapling read from it.",
  office: "This is the text of the file. Download it to see its layout and pictures.",
};

export function TextPages({ why, text, title, download, addFile }: {
  why: NoPages;
  text: string;
  title: string;
  download: React.ReactNode;
  /** Where the file can be added, when it can. */
  addFile: React.ReactNode;
}) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const [adding, setAdding] = React.useState(false);
  useTabScroll(scroller, true);
  return (
    <div
      ref={scroller}
      role="region"
      aria-label={`Text of ${title}`}
      // Scrolls with the keyboard, as the pages do.
      tabIndex={0}
      data-testid="library-document-text"
      className="h-full overflow-y-auto px-6 pb-24 focus-visible:-outline-offset-2"
    >
      <div className="mx-auto max-w-180">
        <div className="flex flex-wrap items-center gap-3 border-b border-border py-4">
          <p className="m-0 min-w-56 flex-1 text-md text-text-dim">{WHY[why]}</p>
          {why === "office" && download}
          {why === "missing" && (
            <Button aria-expanded={adding} data-testid="library-document-text-add" onClick={() => setAdding(a => !a)}>Add the file</Button>
          )}
        </div>
        {why === "missing" && adding && <div className="pt-5">{addFile}</div>}
        {/* "inert": uploaded text fetches no picture and embeds nothing. */}
        <div
          // A line of a slide is a line of its own; Markdown would run them together.
          className={cn("pt-5 font-serif text-lg text-text wrap-break-word", why === "office" && "[&_p]:whitespace-pre-line")}
          data-original-text=""
        >
          <MarkdownChat profile="inert">{text}</MarkdownChat>
        </div>
      </div>
    </div>
  );
}
