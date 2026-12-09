"use client";

/**
 * The two places the Advanced panel offers the student's Library files.
 *
 * **Files** narrows an ordinary quiz. A quiz is built from concepts, never
 * from a document, so picking a file ticks the concepts it covers and the
 * field says so.
 *
 * **Copy an exam's format** is the one flow that does read a file: Sapling
 * finds each question in it and writes a new one like it.
 *
 * Neither uploads. Uploading lives in Library, and a student with no files
 * is sent there.
 */

import React from "react";
import Link from "next/link";

import { Toggle } from "@/components/ui/Toggle";
import { plural } from "@/lib/plural";
import type { QuizV2SourceSetKind } from "@/lib/quizV2/types";

import { Field, FitLabel, TOGGLE_ROW } from "./Field";
import { KIND_OPTIONS, type LauncherFile } from "./launcherModel";
import { PICK_LIST, PickListLoading, PickRow } from "./PickList";
import type { LibraryFiles } from "./useLauncherData";

/** What a file is read as, on one line down to a 320px phone. */
const KINDS = KIND_OPTIONS.map((kind) => ({
  value: kind.value,
  label: (
    <FitLabel short={kind.short} tight>
      {kind.label}
    </FitLabel>
  ),
}));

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
  if (status !== "ready") return <PickListLoading label="Getting your files" testid="quiz-v2-files-loading" />;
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
    <Field
      label="Files"
      hint="Optional. A quiz is built from concepts, so picking a file ticks the concepts it covers."
    >
      <FilesState status={status} empty={files.length === 0} libraryHref={libraryHref} />
      {listed && (
        <div className={PICK_LIST} data-testid="quiz-v2-advanced-files">
          {files.map((file) => {
            const none = file.conceptIds.length === 0;
            return (
              <PickRow
                key={file.id}
                role="checkbox"
                checked={selected.includes(file.id)}
                disabled={none}
                onPick={() => onToggle(file)}
                name={file.name}
                note={none ? "No concepts linked to it" : plural(file.conceptIds.length, "concept")}
                testid={`quiz-v2-advanced-file-${file.id}`}
              />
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
  libraryHref,
}: {
  status: LibraryFiles["status"];
  files: LauncherFile[];
  fileId: string | null;
  /** What the chosen file is read as. */
  kind: QuizV2SourceSetKind;
  onPick: (fileId: string) => void;
  onKind: (kind: QuizV2SourceSetKind) => void;
  /** The file is being read: the choice is held. */
  reading: boolean;
  libraryHref: string | null;
}) {
  const listId = React.useId();
  const kindId = React.useId();
  const listed = status === "ready" && files.length > 0;
  return (
    <>
      <Field
        label="File to copy"
        labelId={listId}
        hint="One file from Library: an old exam, a homework set or a study guide. Sapling reads it and writes a new question like each one in it."
      >
        <FilesState status={status} empty={files.length === 0} libraryHref={libraryHref} />
        {listed && (
          <div role="radiogroup" aria-labelledby={listId} className={PICK_LIST} data-testid="quiz-v2-twin-files">
            {files.map((file) => (
              <PickRow
                key={file.id}
                role="radio"
                checked={file.id === fileId}
                disabled={reading}
                onPick={() => onPick(file.id)}
                name={file.name}
                note={file.category}
                testid={`quiz-v2-twin-file-${file.id}`}
              />
            ))}
          </div>
        )}
      </Field>
      {listed && fileId && (
        <Field label="This file is" labelId={kindId}>
          <div className={TOGGLE_ROW}>
            <Toggle options={KINDS} value={kind} onChange={onKind} testid="quiz-v2-twin-kind" labelledBy={kindId} />
          </div>
        </Field>
      )}
    </>
  );
}
