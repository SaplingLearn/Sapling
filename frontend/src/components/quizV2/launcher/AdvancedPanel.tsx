"use client";

/**
 * The Advanced panel: everything about a quiz the home's card does not ask.
 *
 * Two ways to use it, and one button for each:
 *
 * - **Choose what to cover**: hand-picked concepts (and files, which tick
 *   the concepts they cover), a length and a question mix. "Start quiz".
 * - **Copy an exam's format**: one file from Library, and a new question
 *   like each one in it. "Make practice".
 *
 * A dialog, not a page: the student is still on the quiz home, and Cancel
 * puts them back where they were.
 */

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";
import type { QuizV2ConceptTile, QuizV2Preset } from "@/lib/quizV2/types";

import { Raised } from "../kit";
import { ConceptPicker } from "./ConceptPicker";
import { Field, closeOpenList } from "./Field";
import { FilePicker, TwinPicker } from "./FilePickers";
import type { LauncherFile } from "./launcherModel";
import type { AdvancedForm, AdvancedMode } from "./useAdvancedForm";
import type { LibraryFiles } from "./useLauncherData";
import type { Twin } from "./useTwin";

const MODES: { value: AdvancedMode; label: string }[] = [
  { value: "pick", label: "Choose what to cover" },
  { value: "twin", label: "Copy an exam's format" },
];

const FULL_WIDTH = { display: "block" } as const;

export interface AdvancedPanelProps {
  form: AdvancedForm;
  tiles: QuizV2ConceptTile[];
  lengths: { value: string; label: string }[];
  presets: QuizV2Preset[];
  library: LibraryFiles["status"];
  files: LauncherFile[];
  /** Null when Library is hidden for this student. */
  libraryHref: string | null;
  twin: Twin;
  /** A quiz is being opened. */
  busy: boolean;
  /** Start the hand-picked quiz. */
  onStart: () => void;
  onClose: () => void;
}

/** Why the panel's button cannot be pressed, or null when it can. */
function blockedReason(form: AdvancedForm, picked: number): string | null {
  if (form.mode === "pick") return picked === 0 ? "Pick at least one concept." : null;
  return form.twinFileId ? null : "Choose a file to copy.";
}

export function AdvancedPanel(props: AdvancedPanelProps) {
  const { form, twin, files } = props;
  const lengthId = React.useId();
  const picked = form.concepts.filter((id) => props.tiles.some((t) => t.concept_id === id)).length;
  const twinFile = files.find((f) => f.id === form.twinFileId) ?? null;
  const twinKind = form.twinKind ?? twinFile?.kind ?? "exam";
  const working = props.busy || twin.reading;
  const blocked = blockedReason({ ...form, twinFileId: twinFile?.id ?? null }, picked);

  const submit = () => {
    if (form.mode === "pick") props.onStart();
    else if (twinFile) twin.make(twinFile.id, twinKind);
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      title="Advanced quiz"
      width="min(720px, calc(100vw - 32px))"
      // A file being read ends in a quiz opening: not something to close on.
      dismissible={!twin.reading}
    >
      <div className="flex flex-col gap-5 text-md text-text" data-testid="quiz-v2-advanced">
        <div>
          <Toggle options={MODES} value={form.mode} onChange={form.setMode} testid="quiz-v2-advanced-mode" />
        </div>
        {form.mode === "pick" ? (
          <>
            <ConceptPicker
              tiles={props.tiles}
              selected={form.concepts}
              onToggle={form.toggleConcept}
              onSet={form.setConcepts}
              onClear={form.clearConcepts}
            />
            <FilePicker
              status={props.library}
              files={files}
              selected={form.fileIds}
              onToggle={(file) => form.toggleFile(file, files)}
              libraryHref={props.libraryHref}
            />
            <div className="flex flex-wrap gap-x-8 gap-y-5">
              <Field label="Length" labelId={lengthId}>
                <div>
                  <Toggle
                    options={props.lengths}
                    value={form.length}
                    onChange={form.setLength}
                    testid="quiz-v2-advanced-length"
                    labelledBy={lengthId}
                  />
                </div>
              </Field>
              <div className="min-w-60 flex-1" onKeyDown={closeOpenList}>
                <Field label="Question mix">
                  <CustomSelect
                    value={form.preset}
                    options={props.presets.map((p) => ({
                      value: p.key,
                      label: p.name,
                      description: p.blurb || undefined,
                      testId: `quiz-v2-advanced-mix-option-${p.key}`,
                    }))}
                    onChange={form.setPreset}
                    ariaLabel="Question mix"
                    style={FULL_WIDTH}
                    testId="quiz-v2-advanced-mix"
                  />
                </Field>
              </div>
            </div>
          </>
        ) : (
          <TwinPicker
            status={props.library}
            files={files}
            fileId={twinFile?.id ?? null}
            kind={twinKind}
            onPick={form.pickTwin}
            onKind={form.setTwinKind}
            reading={twin.reading}
            note={twin.note}
            libraryHref={props.libraryHref}
          />
        )}
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          {blocked && (
            <span className="mr-auto text-sm text-text-muted" data-testid="quiz-v2-advanced-why">
              {blocked}
            </span>
          )}
          <Button variant="ghost" onClick={props.onClose} disabled={twin.reading} data-testid="quiz-v2-advanced-cancel">
            Cancel
          </Button>
          <Raised
            tone="accent"
            fill="solid"
            size="lg"
            onClick={submit}
            disabled={Boolean(blocked) || working}
            data-testid="quiz-v2-advanced-start"
          >
            {submitLabel(form.mode, twin.reading, props.busy)}
          </Raised>
        </footer>
      </div>
    </Dialog>
  );
}

function submitLabel(mode: AdvancedMode, reading: boolean, busy: boolean): string {
  if (reading) return "Reading your file…";
  if (busy) return "Starting…";
  return mode === "pick" ? "Start quiz" : "Make practice";
}
