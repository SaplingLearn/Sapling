"use client";
/** Adds the uploaded file to a document Sapling holds no file for. It starts no reading. */
import React from "react";

import { UploadRightsNotice } from "@/components/upload/UploadRightsNotice";
import { Button, EmptyState } from "@/components/ui";
import { attachDocumentOriginal, type AttachedOriginal } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useUploadRights } from "@/lib/upload/uploadRights";
import { UPLOAD_ACCEPT } from "@/lib/uploadLimits";

import { attachFailedMessage, unusableFile } from "./runMessages";

export interface AddFileProps {
  docId: string;
  fileName: string;
  userId: string;
  onAdded: (original: AttachedOriginal) => void;
}

export function AddFile({ docId, fileName, userId, onAdded }: AddFileProps) {
  const rights = useUploadRights(userId);
  const picker = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const [sending, setSending] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  const add = async (file: File | undefined) => {
    if (!file || sending) return;
    const refused = rights.ready ? unusableFile(file) : "Tick the box to confirm you may upload this file, then add it.";
    setProblem(refused);
    if (refused) return;
    rights.remember();
    setSending(file.name);
    try {
      onAdded(await attachDocumentOriginal(docId, file));
    } catch (err) {
      setProblem(attachFailedMessage(err));
      setSending(null);
    }
  };

  return (
    <div
      data-testid="library-document-add"
      onDragOver={e => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={e => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(false);
        void add(e.dataTransfer.files[0]);
      }}
      className={cn("max-w-2xl rounded-lg border-2 border-dashed px-6 pb-6", over ? "border-accent bg-accent-soft" : "border-border-strong")}
    >
      <EmptyState
        icon="file"
        title="The file is not saved here"
        body={`Sapling has what it read from ${fileName}, but not the file. Drop it here or choose it to see its pages beside its concepts.`}
        action={
          <>
          <UploadRightsNotice rights={rights} testid="library-document-rights" className="w-full" />
          <Button
            variant="primary"
            aria-disabled={!rights.ready || sending !== null}
            data-testid="library-document-add-pick"
            onClick={() => {
              if (sending) return;
              // The unticked box is named rather than leaving a dead button.
              if (rights.ready) picker.current?.click();
              else setProblem("Tick the box to confirm you may upload this file, then add it.");
            }}
          >
            {sending ? "Adding the file…" : "Add the file"}
          </Button>
          </>
        }
      />
      <input
        ref={picker}
        type="file"
        accept={UPLOAD_ACCEPT}
        className="hidden"
        aria-label="Choose the file"
        data-testid="library-document-add-input"
        onChange={e => {
          void add(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div aria-live="polite" className="text-md text-text empty:hidden" data-testid="library-document-add-status">
        {problem && <p className="m-0 mb-4">{problem}</p>}
        {sending && <p className="m-0 mb-4">Adding {sending}…</p>}
      </div>
    </div>
  );
}
