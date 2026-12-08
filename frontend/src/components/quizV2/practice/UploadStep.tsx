"use client";

/**
 * 8.1 and 8.2: `pe-upload` (empty) and `pe-uploaded` (files added).
 *
 * Files arrive two ways: dropped or chosen here, which goes through the
 * ordinary document upload, or picked from the library the student already
 * owns. Either way the set is built from DOCUMENT ids the student owns, and
 * the server checks that again.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button, SegmentedControl } from "@/components/ui";
import { cn } from "@/lib/cn";

import { quizStyles as s } from "../kit";
import { CARD, PRIMARY_KEY, SECTION_LABEL } from "./PracticeFrame";
import { KIND_OPTIONS, type PracticeFile } from "./model";

/** The app's file tile (`DocumentUploadModal`'s), lettered instead of drawn. */
const FILE_TILE =
  "grid h-9 w-7 shrink-0 place-items-center rounded-xs bg-accent-soft text-2xs font-semibold text-accent";

/** The three cards under the upload (`p.tips`), verbatim. */
export const PRACTICE_TIPS = [
  {
    t: "Copies the format, not the questions",
    s: "Twins keep the skill, type and points, with new numbers or a new setup.",
  },
  {
    t: "Every question cites its source",
    s: "Like “Twin of Midterm 1, Q7” or “Twin of HW 4, problem 3”.",
  },
  {
    t: "Private to you",
    s: "Only you can see files you upload. Scans and handwriting work too.",
  },
];

/** A document already in the student's library, offered as a choice. */
export interface LibraryDocument {
  id: string;
  title: string;
  meta?: string;
}

export interface UploadStepProps {
  files: PracticeFile[];
  /** The library, minus anything already added. */
  library: LibraryDocument[];
  /** False when no course is chosen: an upload needs one, a library pick does not. */
  canUpload: boolean;
  onChoose: (files: File[]) => void;
  onPickLibrary: (doc: LibraryDocument) => void;
  onKind: (key: string, kind: PracticeFile["kind"]) => void;
  onRemove: (key: string) => void;
  onRead: () => void;
  /** An upload or a read that failed, said where the student is. */
  note?: string | null;
}

export function UploadStep({
  files,
  library,
  canUpload,
  onChoose,
  onPickLibrary,
  onKind,
  onRemove,
  onRead,
  note,
}: UploadStepProps) {
  const input = React.useRef<HTMLInputElement>(null);
  const [over, setOver] = React.useState(false);
  const empty = files.length === 0;
  const ready = files.filter((f) => f.state === "ready").length;
  const settled = files.every((f) => f.state !== "uploading");

  const take = (list: FileList | null) => {
    const picked = Array.from(list ?? []).filter(
      (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name),
    );
    if (picked.length > 0) onChoose(picked);
  };
  const choose = () => canUpload && input.current?.click();

  return (
    <div
      className="mx-auto flex max-w-225 flex-col gap-5"
      data-testid="quiz-v2-practice-upload"
      data-empty={empty}
    >
      <h2 className="h-serif m-0 text-2xl">Practice with your own material</h2>

      {note && (
        <p role="alert" className="m-0 text-md font-medium text-err" data-testid="quiz-v2-practice-error">
          {note}
        </p>
      )}

      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        data-testid="quiz-v2-practice-input"
        onChange={(e) => {
          take(e.target.files);
          // The same file twice in a row is a fresh choice.
          e.target.value = "";
        }}
      />

      {empty ? (
        // The app's dropzone (`DocumentUploadModal`): a dashed panel that
        // turns accent while a file is over it. The whole panel is the
        // control, so "Choose files" is the button's look on a span.
        <button
          type="button"
          onClick={choose}
          aria-disabled={!canUpload}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (canUpload) take(e.dataTransfer.files);
          }}
          data-testid="quiz-v2-practice-dropzone"
          className={cn(
            "flex flex-col items-center gap-1.5 rounded-md border-2 border-dashed px-7 py-12 text-center [transition:all_var(--dur-fast)_var(--ease)]",
            // Unavailable is said in ink, never by fading the panel.
            !canUpload
              ? "cursor-not-allowed border-border bg-bg-subtle text-ink-400"
              : over
                ? "border-accent bg-accent-soft text-text"
                : "border-border-strong bg-bg-subtle text-text hover:border-accent hover:bg-accent-soft",
          )}
        >
          <span className={cn("mb-1.5 inline-flex", canUpload && "text-text-muted")}>
            <Icon name="doc" size={20} />
          </span>
          <span className="h-serif text-xl">Drop PDFs here, or choose files</span>
          <span className={cn("text-sm", canUpload && "text-text-muted")}>
            Past exams, practice exams, homework sets or study guides · up to 30 pages each
          </span>
          <span
            className={cn(
              "btn mt-3",
              canUpload
                ? cn("btn--primary [--raise:var(--raise-accent)]", s.raisedCard)
                : "pointer-events-none bg-bg-subtle text-ink-400",
            )}
          >
            Choose files
          </span>
        </button>
      ) : (
        <div className="flex flex-col gap-2.5" data-testid="quiz-v2-practice-filled">
          {files.map((file) => (
            <div
              key={file.key}
              data-testid={`quiz-v2-practice-file-${file.key}`}
              data-state={file.state}
              className={cn(CARD, s.raisedCard, "flex flex-col gap-2.5 p-3.5")}
            >
              <div className="flex items-center gap-2.5">
                <span className={FILE_TILE}>PDF</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-md font-medium">{file.name}</span>
                  <span
                    className={cn("text-xs", file.state === "failed" ? "text-err" : "text-text-muted")}
                  >
                    {file.state === "uploading"
                      ? "Uploading…"
                      : file.state === "failed"
                        ? "We could not upload this one. Remove it and try again."
                        : file.meta}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onRemove(file.key)}
                  aria-label={`Remove ${file.name}`}
                  data-testid={`quiz-v2-practice-remove-${file.key}`}
                >
                  <Icon name="x" size={12} />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                <span className="text-xs text-text-muted">This file is</span>
                <SegmentedControl
                  ariaLabel="File type"
                  testid={`quiz-v2-practice-kind-${file.key}`}
                  value={file.kind}
                  options={KIND_OPTIONS.map((o) => ({ value: o.key, label: o.title }))}
                  onChange={(kind) => onKind(file.key, kind)}
                />
              </div>
            </div>
          ))}
          <Button
            onClick={choose}
            aria-disabled={!canUpload}
            data-testid="quiz-v2-practice-add"
            className={cn("self-start", !canUpload && "hidden")}
          >
            <Icon name="plus" size={12} />
            Add another file
          </Button>
          <div className="flex items-center gap-4 pt-1">
            <span className="flex-1 text-md leading-normal text-text-dim">
              No answer key? Sapling works out the answers and shows its working, and you can flag
              anything that looks wrong.
            </span>
            <Button
              variant="primary"
              size="lg"
              aria-disabled={ready === 0 || !settled}
              onClick={() => ready > 0 && settled && onRead()}
              data-testid="quiz-v2-practice-read"
              className={PRIMARY_KEY}
            >
              Read these files
              <Icon name="chev" size={12} />
            </Button>
          </div>
        </div>
      )}

      {library.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="quiz-v2-practice-library-pick">
          <span className={SECTION_LABEL}>Or use a file you already uploaded</span>
          <div className="flex flex-wrap gap-2">
            {library.map((doc) => (
              <Button
                key={doc.id}
                onClick={() => onPickLibrary(doc)}
                data-testid={`quiz-v2-practice-doc-${doc.id}`}
                className={cn(s.raisedSm, "[--raise:var(--raise-neutral)]")}
              >
                <span className="text-2xs font-semibold text-accent">PDF</span>
                {doc.title}
                {doc.meta && <span className="font-normal text-text-muted">{doc.meta}</span>}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3" data-testid="quiz-v2-practice-tips">
        {PRACTICE_TIPS.map((tip) => (
          <div key={tip.t} className={cn(CARD, "flex flex-col gap-1 p-3.5")}>
            <span className="text-md font-semibold">{tip.t}</span>
            <span className="text-sm leading-snug text-text-muted">{tip.s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
