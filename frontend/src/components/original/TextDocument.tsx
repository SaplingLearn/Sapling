"use client";

import React, { useRef } from "react";
import dynamic from "next/dynamic";

import { useToast } from "@/components/ToastProvider";
import { PLACED, useTabScroll } from "@/components/workspace/WorkspaceContext";
import type { DocumentView } from "@/lib/api/documentView";

import { DocumentScreen } from "./DocumentScreen";
import { OriginalBar } from "./OriginalBar";
import { showInText } from "./showInText";

// The markdown stack is heavy, and only this kind of document needs it.
const MarkdownChat = dynamic(
  () => import("@/components/chat/MarkdownChat").then((m) => m.MarkdownChat),
  { ssr: false, loading: () => <div className="skeleton h-[--spacing(40)]" /> },
);

export function TextDocument({ view }: { view: DocumentView }) {
  const text = view.text?.trim() ?? "";
  const ref = useRef<HTMLDivElement>(null);
  useTabScroll(ref, true);
  const toast = useToast();
  const showWords = (quote: string) => {
    ref.current?.dispatchEvent(new Event(PLACED));
    showInText(ref.current, quote, () => toast.info("Those words could not be found on the page."));
  };
  return (
    <DocumentScreen view={view} bar={<OriginalBar view={view} />} onShow={showWords}>
      <div
        ref={ref}
        data-testid="original-viewer"
        tabIndex={0}
        role="region"
        aria-label={view.file_name}
        className="flex-1 min-w-0 min-h-0 overflow-auto px-6 pt-8 pb-24 max-md:px-4"
      >
        <div data-testid="original-text" className="max-w-180 mx-auto">
          {text ? (
            <>
              <p className="mt-0 mb-6 pb-3 border-b border-b-border text-md text-text-muted">
                {view.has_file
                  ? "Showing the text of this file. Download it to see the original layout."
                  : "The original file was not kept, so this is the text Sapling read from it."}
              </p>
              {/* "inert": uploaded text fetches no image and embeds nothing. */}
              <div className="font-serif text-lg text-ink-800 wrap-break-word">
                <MarkdownChat profile="inert">{text}</MarkdownChat>
              </div>
            </>
          ) : (
            <p className="text-center text-text-muted">Sapling could not read any text from this file.</p>
          )}
        </div>
      </div>
    </DocumentScreen>
  );
}
