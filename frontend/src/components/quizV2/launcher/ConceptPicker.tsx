"use client";

/**
 * Hand-pick concepts: a searchable, checkable list, grouped by the course
 * outline's units (the same ones the Study hub's roadmap draws).
 */

import React from "react";

import { Button } from "@/components/ui/Button";
import { SearchField } from "@/components/ui/SearchField";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { Field } from "./Field";
import { searched, shelves, statusLine } from "./launcherModel";
import { PICK_LIST, PickRow } from "./PickList";

export interface ConceptPickerProps {
  tiles: QuizV2ConceptTile[];
  selected: string[];
  onToggle: (id: string) => void;
  /** Tick or untick a whole unit. */
  onSet: (ids: string[], on: boolean) => void;
  onClear: () => void;
}

export function ConceptPicker({ tiles, selected, onToggle, onSet, onClear }: ConceptPickerProps) {
  const [query, setQuery] = React.useState("");
  const found = searched(tiles, query);
  const count = selected.filter((id) => tiles.some((t) => t.concept_id === id)).length;

  return (
    <Field
      label="Concepts"
      hint={<span data-testid="quiz-v2-advanced-count">{count} selected</span>}
      action={
        count > 0 && (
          <Button variant="link" onClick={onClear} data-testid="quiz-v2-advanced-clear">
            Clear
          </Button>
        )
      }
    >
      <SearchField
        value={query}
        onChange={setQuery}
        label="Search concepts"
        placeholder="Search concepts or units"
        size="sm"
        status={query ? `${found.length} found` : ""}
        testid="quiz-v2-advanced-search"
      />
      <div className={PICK_LIST} data-testid="quiz-v2-advanced-concepts">
        {found.length === 0 ? (
          <p className="m-0 px-3 py-4 text-md text-text-muted" data-testid="quiz-v2-advanced-concepts-empty">
            {tiles.length === 0 ? "This course has no concepts yet." : "No concepts match that search."}
          </p>
        ) : (
          shelves(found).map((shelf) => {
            const ids = shelf.tiles.map((t) => t.concept_id);
            const allOn = ids.every((id) => selected.includes(id));
            return (
              <div key={shelf.name} role="group" aria-label={shelf.name}>
                <div className="sticky top-0 z-1 flex items-center justify-between gap-3 border-b border-border bg-bg-subtle px-3 py-1.5">
                  <span className="label-micro">{shelf.name}</span>
                  <Button
                    variant="link"
                    onClick={() => onSet(ids, !allOn)}
                    aria-label={`${allOn ? "Clear" : "Select all of"} ${shelf.name}`}
                    data-testid={`quiz-v2-advanced-unit-${shelf.name}`}
                  >
                    {allOn ? "Clear" : "Select all"}
                  </Button>
                </div>
                {shelf.tiles.map((tile) => (
                  <PickRow
                    key={tile.concept_id}
                    role="checkbox"
                    checked={selected.includes(tile.concept_id)}
                    onPick={() => onToggle(tile.concept_id)}
                    name={tile.name}
                    note={statusLine(tile)}
                    testid={`quiz-v2-advanced-concept-${tile.concept_id}`}
                  />
                ))}
              </div>
            );
          })
        )}
      </div>
    </Field>
  );
}
