"use client";

/**
 * The Advanced panel: everything about a quiz the home's card does not ask.
 *
 * It opens on one of two jobs, each from its own button on the Start card,
 * and its title says which:
 *
 * - **Pick concepts**: hand-picked concepts (and files, which tick the
 *   concepts they cover), a length and a style. "Start quiz".
 * - **Copy an exam's format**: one file from Library, and a new question
 *   like each one in it. "Make practice".
 *
 * A dialog, not a page: the student is still on the quiz home, and Cancel
 * puts them back where they were. Picking concepts is wide rather than
 * tall: the concepts, the files, and a narrow column with the length and
 * the style sit side by side. Then a footer with whatever there is to say
 * on the left, Cancel, and the one primary button last.
 */

import React from "react";

import Dialog from "@/components/Dialog";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile, QuizV2Preset } from "@/lib/quizV2/types";

import { Raised } from "../kit";
import { ConceptPicker } from "./ConceptPicker";
import { Field } from "./Field";
import { FilePicker, TwinPicker } from "./FilePickers";
import { HomeButton, NOTE_PLACE } from "./homeKit";
import type { LauncherFile } from "./launcherModel";
import { ChoiceTiles, styleTiles, type ChoiceTile } from "./ChoiceTiles";
import type { AdvancedForm, AdvancedMode } from "./useAdvancedForm";
import type { LibraryFiles } from "./useLauncherData";
import type { Twin } from "./useTwin";

export interface AdvancedPanelProps {
  form: AdvancedForm;
  tiles: QuizV2ConceptTile[];
  lengths: ChoiceTile[];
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
  const picked = form.concepts.filter((id) => props.tiles.some((t) => t.concept_id === id)).length;
  const twinFile = files.find((f) => f.id === form.twinFileId) ?? null;
  const twinKind = form.twinKind ?? twinFile?.kind ?? "exam";
  const working = props.busy || twin.reading;
  const blocked = blockedReason({ ...form, twinFileId: twinFile?.id ?? null }, picked);
  const styleId = React.useId();
  const lengthId = React.useId();

  const submit = () => {
    if (form.mode === "pick") props.onStart();
    else if (twinFile) twin.make(twinFile.id, twinKind);
  };

  return (
    <Dialog
      open
      onClose={props.onClose}
      title={form.mode === "pick" ? "Pick concepts" : "Copy an exam's format"}
      width={form.mode === "pick" ? "min(1040px, calc(100vw - 32px))" : "min(640px, calc(100vw - 32px))"}
      // A file being read ends in a quiz opening: not something to close on.
      dismissible={!twin.reading}
    >
      <div className="flex flex-col gap-5 text-md text-text" data-testid="quiz-v2-advanced">
        <div className="flex flex-col gap-4.5">
          {form.mode === "pick" ? (
            // Three columns: what to cover (the concepts, and the files that
            // tick them), then how: the length, and the style as a list.
            <div className="grid items-start gap-x-6 gap-y-4.5 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_--spacing(60)]">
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
              <div className="flex min-w-0 flex-col gap-4.5 md:col-span-2 lg:col-span-1">
                <Field label="Length" labelId={lengthId}>
                  <ChoiceTiles
                    options={props.lengths}
                    value={form.length}
                    onChange={form.setLength}
                    labelledBy={lengthId}
                    testid="quiz-v2-advanced-length"
                    optionTestid={(key) => `quiz-v2-advanced-length-${key}`}
                    layout="compact"
                  />
                </Field>
                <Field label="Style" labelId={styleId}>
                  <ChoiceTiles
                    options={styleTiles(props.presets)}
                    value={form.preset}
                    onChange={form.setPreset}
                    labelledBy={styleId}
                    testid="quiz-v2-advanced-mix"
                    layout="row"
                  />
                </Field>
              </div>
            </div>
          ) : (
            <TwinPicker
              status={props.library}
              files={files}
              fileId={twinFile?.id ?? null}
              kind={twinKind}
              onPick={form.pickTwin}
              onKind={form.setTwinKind}
              reading={twin.reading}
              libraryHref={props.libraryHref}
            />
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <FooterNote
            reading={twin.reading}
            // The twin's own failure, on the tab it belongs to.
            error={form.mode === "twin" ? twin.note : null}
            blocked={blocked}
          />
          <HomeButton variant="ghost" onClick={props.onClose} disabled={twin.reading} data-testid="quiz-v2-advanced-cancel">
            Cancel
          </HomeButton>
          <Raised
            tone="accent"
            fill="solid"
            size="lg"
            className="h-10"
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

/**
 * The one thing the footer has to say, on its left: that a file is being
 * read, what went wrong reading the last one, or why the button is off.
 */
function FooterNote({ reading, error, blocked }: { reading: boolean; error: string | null; blocked: string | null }) {
  if (reading) {
    return (
      <p role="status" className={cn(NOTE_PLACE, "text-md text-text-dim")} data-testid="quiz-v2-twin-reading">
        Reading your file. This can take a minute.
      </p>
    );
  }
  if (error) {
    return (
      <p role="alert" className={cn(NOTE_PLACE, "text-md text-err")} data-testid="quiz-v2-twin-error">
        {error}
      </p>
    );
  }
  if (!blocked) return null;
  return (
    <p className={cn(NOTE_PLACE, "text-sm text-text-muted")} data-testid="quiz-v2-advanced-why">
      {blocked}
    </p>
  );
}

function submitLabel(mode: AdvancedMode, reading: boolean, busy: boolean): string {
  if (reading) return "Reading…";
  if (busy) return "Starting…";
  return mode === "pick" ? "Start quiz" : "Make practice";
}
