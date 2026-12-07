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
import { cn } from "@/lib/cn";

import { quizStyles as s } from "../kit";
import { CARD, PRIMARY_KEY, SECTION_LABEL, SegGroup } from "./PracticeFrame";
import { KIND_OPTIONS, type PracticeFile } from "./model";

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
      className="mx-auto flex max-w-225 flex-col gap-5.5"
      data-testid="quiz-v2-practice-upload"
      data-empty={empty}
    >
      <h2 className="m-0 font-serif text-4xl leading-tight font-semibold tracking-[-0.015em]">
        Practice with your own material
      </h2>

      {note && (
        <p role="alert" className="m-0 text-md font-semibold text-err" data-testid="quiz-v2-practice-error">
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
            "flex h-72 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-sap-300 bg-accent-soft hover:bg-sap-100",
            over && "bg-sap-100",
            !canUpload && "cursor-not-allowed opacity-60 hover:bg-accent-soft",
          )}
        >
          <span className="grid size-16 place-items-center rounded-full bg-bg-panel shadow-[0_3px_0_var(--sap-300)]">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="text-brand-forest"
            >
              <path d="M14 3H6v18h12V7zM14 3v4h4M12 11v6M9 14l3 3 3-3" />
            </svg>
          </span>
          <span className="text-xl font-bold text-text">Drop PDFs here, or choose files</span>
          <span className="text-base text-text-muted">
            Past exams, practice exams, homework sets or study guides · up to 30 pages each
          </span>
          <span
            className={cn(
              "mt-1.5 inline-flex h-11 items-center rounded-quiz-key bg-brand-forest px-5.5 text-md font-bold text-white",
              "shadow-[0_4px_0_var(--raise-accent)]",
            )}
          >
            Choose files
          </span>
        </button>
      ) : (
        <div className="flex flex-col gap-3" data-testid="quiz-v2-practice-filled">
          {files.map((file) => (
            <div
              key={file.key}
              data-testid={`quiz-v2-practice-file-${file.key}`}
              data-state={file.state}
              className="flex flex-col gap-3.5 rounded-lg border-[1.5px] border-border bg-bg-panel px-4.5 py-4 shadow-[0_4px_0_var(--raise-neutral)]"
            >
              <div className="flex items-center gap-3.5">
                <span className="grid h-12.5 w-10.5 shrink-0 place-items-center rounded-sm bg-err-soft text-xs font-extrabold tracking-wide text-err">
                  PDF
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <strong className="truncate text-base">{file.name}</strong>
                  <span
                    className={cn("text-md", file.state === "failed" ? "text-err" : "text-text-muted")}
                  >
                    {file.state === "uploading"
                      ? "Uploading…"
                      : file.state === "failed"
                        ? "We could not upload this one. Remove it and try again."
                        : file.meta}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onRemove(file.key)}
                  aria-label={`Remove ${file.name}`}
                  data-testid={`quiz-v2-practice-remove-${file.key}`}
                  className="grid size-8 place-items-center rounded-full hover:bg-bg-subtle"
                >
                  <Icon name="x" size={11} />
                </button>
              </div>
              <div className="flex items-center gap-3.5">
                <span className="w-27.5 shrink-0 text-md font-bold text-text">This file is</span>
                <div className="flex-1">
                  <SegGroup
                    label="File type"
                    columns={4}
                    testid={`quiz-v2-practice-kind-${file.key}`}
                    value={file.kind}
                    options={KIND_OPTIONS.map((o) => ({ key: o.key, title: o.title }))}
                    onPick={(key) => onKind(file.key, key as PracticeFile["kind"])}
                  />
                </div>
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={choose}
            aria-disabled={!canUpload}
            data-testid="quiz-v2-practice-add"
            className={cn(
              "flex h-13 items-center justify-center gap-2 rounded-quiz border-2 border-dashed border-sap-300 text-md font-bold text-brand-forest hover:bg-accent-soft",
              !canUpload && "hidden",
            )}
          >
            <Icon name="art-plus" size={12} />
            Add another file
          </button>
          <div className="flex items-center gap-4 pt-1">
            <span className="flex-1 text-md leading-normal text-text">
              No answer key? Sapling works out the answers and shows its working, and you can flag
              anything that looks wrong.
            </span>
            <button
              type="button"
              aria-disabled={ready === 0 || !settled}
              onClick={() => ready > 0 && settled && onRead()}
              data-testid="quiz-v2-practice-read"
              className={cn(PRIMARY_KEY, (ready === 0 || !settled) && "opacity-60")}
            >
              Read these files
              <Icon name="chev" size={12} />
            </button>
          </div>
        </div>
      )}

      {library.length > 0 && (
        <div className="flex flex-col gap-2.5" data-testid="quiz-v2-practice-library-pick">
          <span className={SECTION_LABEL}>Or use a file you already uploaded</span>
          <div className="flex flex-wrap gap-2.5">
            {library.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => onPickLibrary(doc)}
                data-testid={`quiz-v2-practice-doc-${doc.id}`}
                className={cn(
                  "inline-flex h-11 items-center gap-2.5 rounded-quiz border border-border bg-bg-panel px-3.5 text-md font-semibold text-text hover:bg-bg-subtle",
                  s.raisedSm,
                  "[--raise:var(--raise-neutral)]",
                )}
              >
                <span className="text-2xs font-extrabold text-err">PDF</span>
                {doc.title}
                {doc.meta && <span className="font-medium text-text-muted">{doc.meta}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3" data-testid="quiz-v2-practice-tips">
        {PRACTICE_TIPS.map((tip) => (
          <div key={tip.t} className={cn(CARD, "flex flex-col gap-1 px-4 py-3.5")}>
            <strong className="text-base">{tip.t}</strong>
            <span className="text-md leading-snug text-text-muted">{tip.s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
