"use client";
/**
 * The header and footer every tool's More options dialog shares (Quiz,
 * Flashcards and Study guide options), so the three read as one family:
 *   - header: the serif title, a muted line saying what the dialog starts
 *     from (the Study page's pick), the close X;
 *   - footer: one sentence across the width (what Start will make, or why it
 *     can't, in a live region the dialog's own component supplies), then the
 *     buttons on their own row at the right, the tool's Start last.
 * The body between them is each dialog's own.
 */
import React from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/Button";

/** The dialogs' side padding, shared by header, body and footer. */
export const SETUP_PAD = "px-5.5";

export function SetupHeader({ title, from, fromTestId, onClose, closeDisabled = false, closeTestId }: {
  title: string;
  /** "Starts from Midterm 1, as picked on the Study page". */
  from: string;
  fromTestId?: string;
  onClose: () => void;
  closeDisabled?: boolean;
  closeTestId?: string;
}) {
  return (
    <header className={`${SETUP_PAD} flex items-start gap-3 border-b border-border pt-5 pb-4`}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="m-0 font-serif text-2xl leading-tight font-medium text-text">{title}</h2>
        <p className="m-0 text-md text-text-dim" data-testid={fromTestId}>{from}</p>
      </div>
      <Button variant="ghost" size="sm" onClick={onClose} disabled={closeDisabled} aria-label="Close"
        className="size-9 shrink-0 justify-center p-0" data-testid={closeTestId}>
        <X size={18} aria-hidden="true" />
      </Button>
    </header>
  );
}

/** `note`: the dialog's sentence (its own live region); `children`: the buttons, Start last. */
export function SetupFooter({ note, children }: { note: React.ReactNode; children: React.ReactNode }) {
  return (
    <footer className={`${SETUP_PAD} flex flex-col gap-3 border-t border-border bg-ink-0 py-3.5`}>
      {note}
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
    </footer>
  );
}
