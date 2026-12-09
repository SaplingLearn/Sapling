"use client";

/**
 * The two places the Advanced panel offers the student's Library files.
 *
 * **Files** narrows an ordinary quiz. A quiz is built from concepts, never
 * from a document, so picking a file ticks the concepts it covers and the
 * panel says so.
 *
 * **Copy an exam's format** is the one flow that does read a file: Sapling
 * finds each question in it and writes a new one like it.
 *
 * Neither uploads. Uploading lives in Library, and a student with no files
 * is sent there.
 */

import React from "react";
import Link from "next/link";

import { CheckBox } from "@/components/ui/Menu";
import { Toggle } from "@/components/ui/Toggle";
import type { QuizV2SourceSetKind } from "@/lib/quizV2/types";

import { CHECK_LIST, CHECK_ROW } from "./ConceptPicker";
import { Field } from "./Field";
import { KIND_OPTIONS, conceptCount, type LauncherFile } from "./launcherModel";
import type { LibraryFiles } from "./useLauncherData";

/** What stands in for the list while there is none to show. */
function FilesState({
  status,
  empty,
  libraryHref,
}: {
  status: LibraryFiles["status"];
  empty: boolean;
  /** Null when Library is hidden for this student. */
  libraryHref: string | null;
}) {
  if (status === "failed") {
    return (
      <p role="alert" className="m-0 text-md text-text-dim" data-testid="quiz-v2-files-failed">
        Couldn&apos;t load your files. Close this and open it again to retry.
      </p>
    );
  }
  if (status !== "ready") {
    return (
      <p role="status" className="m-0 text-md text-text-muted" data-testid="quiz-v2-files-loading">
        Getting your files…
      </p>
    );
  }
  if (!empty) return null;
  return (
    <p className="m-0 text-md text-text-dim" data-testid="quiz-v2-files-empty">
      You have no files in Library for this course yet.{" "}
      {libraryHref && (
        <Link href={libraryHref} className="font-semibold text-accent" data-testid="quiz-v2-files-library">
          Add one in Library
        </Link>
      )}
    </p>
  );
}

export function FilePicker({
  status,
  files,
  selected,
  onToggle,
  libraryHref,
}: {
  status: LibraryFiles["status"];
  files: LauncherFile[];
  selected: string[];
  onToggle: (file: LauncherFile) => void;
  libraryHref: string | null;
}) {
  const listed = status === "ready" && files.length > 0;
  return (
    <Field label="Files" hint="Optional">
      <p className="m-0 text-sm text-text-muted">
        A quiz is built from concepts, so picking a file ticks the concepts it covers.
      </p>
      <FilesState status={status} empty={files.length === 0} libraryHref={libraryHref} />
      {listed && (
        <div className={CHECK_LIST} data-testid="quiz-v2-advanced-files">
          {files.map((file) => {
            const on = selected.includes(file.id);
            const none = file.conceptIds.length === 0;
            return (
              <button
                key={file.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                // Still focusable, so a screen reader can read why.
                aria-disabled={none || undefined}
                onClick={() => {
                  if (!none) onToggle(file);
                }}
                className={CHECK_ROW}
                data-testid={`quiz-v2-advanced-file-${file.id}`}
              >
                <CheckBox checked={on} />
                <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
                <span className="shrink-0 text-sm text-text-muted">
                  {none ? "No concepts linked to it" : conceptCount(file.conceptIds.length)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Field>
  );
}

export function TwinPicker({
  status,
  files,
  fileId,
  kind,
  onPick,
  onKind,
  reading,
  note,
  libraryHref,
}: {
  status: LibraryFiles["status"];
  files: LauncherFile[];
  fileId: string | null;
  /** What the chosen file is read as. */
  kind: QuizV2SourceSetKind;
  onPick: (fileId: string) => void;
  onKind: (kind: QuizV2SourceSetKind) => void;
  /** The file is being read. */
  reading: boolean;
  note: string | null;
  libraryHref: string | null;
}) {
  const listId = React.useId();
  const kindId = React.useId();
  const listed = status === "ready" && files.length > 0;
  return (
    <>
      <Field label="File to copy" labelId={listId}>
        <p className="m-0 text-sm text-text-muted">
          Choose one file from Library: an old exam, a homework set or a study guide. Sapling
          reads it and writes a new question like each one in it.
        </p>
        <FilesState status={status} empty={files.length === 0} libraryHref={libraryHref} />
        {listed && (
          <div role="radiogroup" aria-labelledby={listId} className={CHECK_LIST} data-testid="quiz-v2-twin-files">
            {files.map((file) => {
              const on = file.id === fileId;
              return (
                <button
                  key={file.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-disabled={reading || undefined}
                  onClick={() => {
                    if (!reading) onPick(file.id);
                  }}
                  className={`${CHECK_ROW} ${on ? "bg-accent-soft" : ""}`}
                  data-testid={`quiz-v2-twin-file-${file.id}`}
                >
                  <span
                    aria-hidden="true"
                    className={`grid size-4 shrink-0 place-items-center rounded-full border ${on ? "border-accent" : "border-border-strong"}`}
                  >
                    {on && <span className="size-2 rounded-full bg-accent" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
                  <span className="shrink-0 text-sm text-text-muted">{file.category}</span>
                </button>
              );
            })}
          </div>
        )}
      </Field>
      {listed && fileId && (
        <Field label="This file is" labelId={kindId}>
          <div>
            <Toggle options={KIND_OPTIONS} value={kind} onChange={onKind} testid="quiz-v2-twin-kind" labelledBy={kindId} />
          </div>
        </Field>
      )}
      {reading && (
        <p role="status" className="m-0 text-md text-text-dim" data-testid="quiz-v2-twin-reading">
          Reading your file. This can take a minute.
        </p>
      )}
      {note && !reading && (
        <p role="alert" className="m-0 text-md font-medium text-err" data-testid="quiz-v2-twin-error">
          {note}
        </p>
      )}
    </>
  );
}
