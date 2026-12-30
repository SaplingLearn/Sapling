"use client";
/** How the last reading, or an added file, turned out: one strip under the header. */
import React from "react";

import { Button, InlineBanner, StatusSlot } from "@/components/ui";
import type { RerunChanges } from "@/lib/api";

import type { ReadAgain } from "./useReadAgain";

const concepts = (n: number) => `${n} ${n === 1 ? "concept" : "concepts"}`;

function changedText({ added, kept, not_found }: RerunChanges): string {
  if (!added.length && !not_found.length) {
    return kept.length
      ? `Read again. The same ${concepts(kept.length)} came up, so your tree is as it was.`
      : "Read again. No concepts were found in the file, so your tree is as it was.";
  }
  const parts = [
    `${added.length} new`,
    `${kept.length} still there`,
    ...(not_found.length ? [`${not_found.length} not found this time`] : []),
  ];
  const kept_on = not_found.length ? " Those not found stay in your tree." : "";
  return `Read again. Concepts: ${parts.join(", ")}.${kept_on}`;
}

export interface DocumentNoticeProps {
  run: ReadAgain;
  added: boolean;
  onReadAgain: () => void;
  onDismiss: () => void;
  /** Takes the focus when the controls it follows are gone. */
  ref?: React.Ref<HTMLDivElement>;
}

export function DocumentNotice({ run, added, onReadAgain, onDismiss, ref }: DocumentNoticeProps) {
  const banner = (testid: string, tone: "accent" | "neutral", text: string, again: string | null) => (
    <InlineBanner
      testid={testid}
      tone={tone}
      actions={
        <>
          {again && <Button size="sm" onClick={onReadAgain}>{again}</Button>}
          <Button size="sm" variant="ghost" onClick={onDismiss}>Dismiss</Button>
        </>
      }
    >
      {text}
    </InlineBanner>
  );
  return (
    <div ref={ref} tabIndex={-1} className="outline-none">
      <StatusSlot
        testId="library-document-notice"
        notices={[
          {
            key: "done", on: run.phase === "done",
            render: () => run.phase === "done" && banner("library-document-changed", "accent", changedText(run.changes), null),
          },
          {
            key: "failed", on: run.phase === "failed",
            render: () => run.phase === "failed" && banner("library-document-run-failed", "neutral", run.message, "Try again"),
          },
          {
            key: "stopped", on: run.phase === "stopped",
            render: () => banner("library-document-stopped", "neutral", "You stopped the reading. If it had already begun to save, its result shows here after a reload.", "Read again"),
          },
          {
            key: "added", on: added && run.phase === "idle",
            render: () => banner("library-document-added", "accent", "The file is added. Sapling has not read it again.", "Read it now"),
          },
        ]}
      />
    </div>
  );
}
