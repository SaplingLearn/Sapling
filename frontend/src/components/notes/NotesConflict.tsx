"use client";
/**
 * Over notes that were changed in another window: saving has stopped, and the
 * student says which version to go on with. The other one is kept.
 */
import React from "react";

import { Button } from "../ui/Button";
import { InlineBanner } from "../ui/InlineBanner";

export function NotesConflict({ busy, onChoose }: {
  busy: boolean;
  onChoose: (keep: "newer" | "mine") => void;
}) {
  return (
    <InlineBanner
      testid="notes-conflict"
      actions={
        <>
          <Button size="sm" disabled={busy} onClick={() => onChoose("mine")} data-testid="notes-conflict-mine">
            Keep Mine
          </Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => onChoose("newer")} data-testid="notes-conflict-newer">
            Load Newer Notes
          </Button>
        </>
      }
    >
      These notes were changed in another window, so this page is not being
      saved. The version you don&apos;t choose is kept as your earlier notes.
    </InlineBanner>
  );
}
