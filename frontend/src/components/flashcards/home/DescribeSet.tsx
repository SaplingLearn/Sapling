"use client";
/**
 * "Describe it": the set dialog's quick way to tick concepts. The student says
 * what they want to practise and Sort it ticks the ones that fit (the request,
 * its limits, the crisis screen and the toasts are useDescribeSet.ts). An
 * example fills the field and asks nothing by itself.
 */
import React from "react";
import { HERO_PRACTICE_NOTE } from "../flashcardsCopy";
import { Icon } from "../../Icon";
import { Button } from "../../ui/Button";
import { FIELD_NOTE, Field, TEXT_ACTION } from "../../studyGuide/home/Field";
import { cn } from "@/lib/cn";
import type { MapColumn } from "./flashcardsModel";
import { useDescribeSet } from "./useDescribeSet";

export function DescribeSet({ courseId, columns, canSort, examples, note, onSorted }: {
  courseId: string;
  columns: MapColumn[];
  canSort: boolean;
  examples: string[];
  /** What a sort said before the dialog was opened (a reload). */
  note: string;
  onSorted: (names: string[], name: string) => void;
}) {
  const input = React.useRef<HTMLInputElement | null>(null);
  /** What the last sort did. */
  const [said, setSaid] = React.useState(note);
  const describe = useDescribeSet({
    courseId, columns, canSort,
    onSorted: (names, name, line) => { setSaid(line); onSorted(names, name); },
  });
  const tryIt = (example: string) => {
    describe.setText(example);
    input.current?.focus();
  };
  const line = describe.note || said;
  return (
    <Field label="Describe it">
      <form className="m-0 flex min-w-0 gap-2" onSubmit={event => { void describe.submit(event); }}>
        <input
          ref={input}
          aria-label="Describe a set"
          className="box-border h-9.5 min-w-0 flex-1 rounded-md border border-border-strong bg-bg-input px-3 font-sans text-md text-text placeholder:text-text-muted disabled:cursor-not-allowed"
          placeholder="e.g. pointers and the recursion stuff for the midterm"
          value={describe.text}
          maxLength={describe.maxLength}
          autoComplete="off"
          disabled={!canSort}
          onChange={event => describe.setText(event.target.value)}
        />
        <Button type="submit" className="h-9.5" disabled={!describe.ready}>
          <Icon name="sparkle" size={14} /> {describe.sorting ? "Sorting…" : "Sort it"}
        </Button>
      </form>
      {canSort && examples.length > 0 && (
        <div className="-mx-2 flex flex-wrap" role="group" aria-label="Examples">
          {examples.map(example => (
            <button key={example} type="button" className={TEXT_ACTION} onClick={() => tryIt(example)}>{example}</button>
          ))}
        </div>
      )}
      <p className={cn(FIELD_NOTE, "m-0", line && "text-text")} role="status" data-testid="flashcards-build-note">{line || HERO_PRACTICE_NOTE}</p>
      {describe.crisisDialog}
    </Field>
  );
}
