"use client";
import React from "react";

import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui";

export function ReadAgainDialog({ open, title, onClose, onConfirm }: {
  open: boolean;
  title: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const confirm = React.useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onClose={onClose} title="Read this file again?" size="sm" initialFocusRef={confirm}>
      <div className="flex flex-col gap-4 text-base leading-normal text-text" data-testid="library-document-confirm">
        <p className="m-0">
          Sapling reads the saved copy of <strong className="[overflow-wrap:anywhere]">{title}</strong> from the start, writes a new summary and adds any new concepts to your tree.
        </p>
        <p className="m-0">Nothing is removed from your tree. It counts toward your AI use for today.</p>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button ref={confirm} variant="primary" onClick={onConfirm} data-testid="library-document-confirm-go">Read it again</Button>
        </div>
      </div>
    </Dialog>
  );
}
