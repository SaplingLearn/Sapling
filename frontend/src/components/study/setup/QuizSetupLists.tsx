"use client";

/**
 * The Quiz options dialog's two lists over the student's own things
 * (./QuizSetupForm.tsx draws the fields around them):
 *
 * - `OwnPick`, "My own pick": the course's concepts as checkbox rows grouped
 *   by unit (each with its mastery), a search, Select all and Clear, then the
 *   Library files as checkbox rows: a quiz is built from concepts, so ticking
 *   a file ticks the concepts it covers.
 * - `CopyFiles`, "Copy an exam's format": the Library files as a one-of list,
 *   then what the chosen file is ("It is a: Past exam / Homework / Study
 *   guide"), which follows the file's own category until the student says
 *   otherwise.
 *
 * Neither uploads: a student with no files is sent to Library. The rows are
 * the quiz home's (`PickRow`), so the picks and their testids are the same.
 */

import React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";
import type { QuizV2ConceptTile, QuizV2SourceSetKind } from "@/lib/quizV2/types";

import { KIND_OPTIONS, searched, shelves, type LauncherFile } from "../../quizV2/launcher/launcherModel";
import { PICK_LIST, PickListLoading, PickRow } from "../../quizV2/launcher/PickList";
import type { AdvancedForm } from "../../quizV2/launcher/useAdvancedForm";
import type { LibraryFiles } from "../../quizV2/launcher/useLauncherData";
import { masteryLabel } from "./quizModel";

/** A list's box on the panel's tinted ground: rows on the panel colour. */
const LIST = cn(PICK_LIST, "bg-bg-panel");

export interface LibraryProps {
  library: LibraryFiles["status"];
  files: LauncherFile[];
  /** Null when Library is hidden for this student. */
  libraryHref: string | null;
}

/** What stands in for a file list while there is none to show. */
function LibraryState({ library, files, libraryHref }: LibraryProps) {
  if (library === "failed") {
    return (
      <p role="alert" className="m-0 text-md text-text-dim" data-testid="quiz-v2-files-failed">
        Couldn&apos;t load your files. Close this and open it again to retry.
      </p>
    );
  }
  if (library !== "ready") return <PickListLoading label="Getting your files" testid="quiz-v2-files-loading" />;
  if (files.length > 0) return null;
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

function ConceptRows({ found, total, selected, onToggle }: {
  found: QuizV2ConceptTile[];
  total: number;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  if (found.length === 0) {
    return (
      <p className="m-0 px-3 py-4 text-md text-text-muted" data-testid="quiz-v2-advanced-concepts-empty">
        {total === 0 ? "This course has no concepts yet." : "No concepts match that search."}
      </p>
    );
  }
  return shelves(found).map((shelf) => (
    <div key={shelf.name} role="group" aria-label={shelf.name}>
      <div className="label-micro sticky top-0 z-1 border-b border-border bg-bg-subtle px-3 py-1.5">{shelf.name}</div>
      {shelf.tiles.map((tile) => (
        <PickRow
          key={tile.concept_id}
          role="checkbox"
          checked={selected.includes(tile.concept_id)}
          onPick={() => onToggle(tile.concept_id)}
          name={tile.name}
          note={masteryLabel(tile)}
          testid={`quiz-v2-advanced-concept-${tile.concept_id}`}
        />
      ))}
    </div>
  ));
}

/** "My own pick": the concepts by hand, and the files that tick them. */
export function OwnPick({ tiles, advanced, ...library }: LibraryProps & { tiles: QuizV2ConceptTile[]; advanced: AdvancedForm }) {
  const labelId = React.useId();
  const filesId = React.useId();
  const [query, setQuery] = React.useState("");
  const found = searched(tiles, query);
  const picked = advanced.concepts.filter((id) => tiles.some((t) => t.concept_id === id)).length;
  const listed = library.library === "ready" && library.files.length > 0;

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-bg-subtle p-3.5" data-testid="study-setup-quiz-own">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span id={labelId} className="label-micro">Pick concepts</span>
        <span className="text-sm text-text-muted" data-testid="quiz-v2-advanced-count">
          {picked} of {tiles.length} picked
        </span>
        <span className="ml-auto flex gap-3">
          <Button variant="link" onClick={() => advanced.setConcepts(found.map((t) => t.concept_id), true)} data-testid="study-setup-quiz-select-all">
            Select all
          </Button>
          <Button variant="link" onClick={advanced.clearConcepts} data-testid="quiz-v2-advanced-clear">
            Clear
          </Button>
        </span>
      </div>
      <SearchField
        value={query}
        onChange={setQuery}
        label="Search concepts"
        placeholder="Search concepts or units"
        size="sm"
        status={query ? `${found.length} found` : ""}
        testid="quiz-v2-advanced-search"
      />
      <div role="group" aria-labelledby={labelId} className={LIST} data-testid="quiz-v2-advanced-concepts">
        <ConceptRows found={found} total={tiles.length} selected={advanced.concepts} onToggle={advanced.toggleConcept} />
      </div>
      <span id={filesId} className="text-sm text-text-dim">
        Or tick a file — it ticks the concepts it covers
      </span>
      <LibraryState {...library} />
      {listed && (
        <div role="group" aria-labelledby={filesId} className={LIST} data-testid="quiz-v2-advanced-files">
          {library.files.map((file) => {
            const none = file.conceptIds.length === 0;
            return (
              <PickRow
                key={file.id}
                role="checkbox"
                checked={advanced.fileIds.includes(file.id)}
                disabled={none}
                onPick={() => advanced.toggleFile(file, library.files)}
                name={file.name}
                note={none ? "No concepts linked to it" : plural(file.conceptIds.length, "concept")}
                testid={`quiz-v2-advanced-file-${file.id}`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

const KINDS = KIND_OPTIONS.map((kind) => ({ value: kind.value, label: kind.label }));

/** "Copy an exam's format": one file, and what it is. */
export function CopyFiles({ advanced, reading, labelledBy, ...library }: LibraryProps & {
  advanced: AdvancedForm;
  /** The file is being read: the choice is held. */
  reading: boolean;
  /** The line that names the list. */
  labelledBy: string;
}) {
  const kindId = React.useId();
  const file = library.files.find((f) => f.id === advanced.twinFileId) ?? null;
  const kind: QuizV2SourceSetKind = advanced.twinKind ?? file?.kind ?? "exam";
  const listed = library.library === "ready" && library.files.length > 0;
  return (
    <>
      <LibraryState {...library} />
      {listed && (
        <div role="radiogroup" aria-labelledby={labelledBy} className={LIST} data-testid="quiz-v2-twin-files">
          {library.files.map((f) => (
            <PickRow
              key={f.id}
              role="radio"
              checked={f.id === file?.id}
              disabled={reading}
              onPick={() => advanced.pickTwin(f.id)}
              name={f.name}
              note={f.category}
              testid={`quiz-v2-twin-file-${f.id}`}
            />
          ))}
        </div>
      )}
      {listed && file && (
        <div className="flex flex-wrap items-center gap-2.5">
          <span id={kindId} className="text-md text-text-dim">It is a:</span>
          <SegmentedControl options={KINDS} value={kind} onChange={advanced.setTwinKind} testid="quiz-v2-twin-kind" labelledBy={kindId} />
        </div>
      )}
    </>
  );
}
