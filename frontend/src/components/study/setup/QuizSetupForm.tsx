"use client";

/**
 * The Study hub's "Start a quiz" dialog, its body (design board "ModalQuiz"):
 * on the left what the quiz is on, its length and style (with the custom mix's
 * question types), and "Copy an exam's format"; on the right "Your quiz", what
 * those choices come to. The shell, its states and its footer are
 * ./QuizSetupDialog.tsx.
 *
 * The pieces are the Quizzes page's own (quizV2/launcher): the tiles are a
 * radio group with arrow keys (`ChoiceTiles`), "My own pick" is the Advanced
 * panel's concept picker (search, units, Select all, the count) and its file
 * list (a file ticks the concepts it covers), and Copy an exam's format is its
 * Library picker. The quiz never uploads: a student with no files is sent to
 * Library.
 */

import React from "react";
import { BookOpen, CalendarDays, Check, Plus, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile, QuizV2Config, QuizV2TypeKey } from "@/lib/quizV2/types";

import { RoadmapRing } from "../RoadmapParts";
import type { Status } from "../studyModel";
import { ChoiceTiles } from "../../quizV2/launcher/ChoiceTiles";
import { ConceptPicker } from "../../quizV2/launcher/ConceptPicker";
import { Field } from "../../quizV2/launcher/Field";
import { FilePicker, TwinPicker } from "../../quizV2/launcher/FilePickers";
import { lengthTiles, type LauncherFile } from "../../quizV2/launcher/launcherModel";
import type { AdvancedForm } from "../../quizV2/launcher/useAdvancedForm";
import type { LibraryFiles } from "../../quizV2/launcher/useLauncherData";
import { tierOf, type Tier } from "../../quizV2/setup/ConceptCard";
import {
  CUSTOM_PRESET,
  OWN_KEY,
  masteryLabel,
  mixText,
  styleSub,
  stylePresets,
  subjectKey,
  subjectOptions,
  subjectPhrase,
  topConcepts,
  type QuizSettings,
  type ResolvedQuiz,
} from "./quizModel";
import type { ToolContext } from "./types";

export interface QuizSetupFormProps {
  ctx: ToolContext;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  /** The dialog's choices (a hand pick's concepts are `advanced.concepts`). */
  draft: QuizSettings;
  resolved: ResolvedQuiz;
  onDraft: (next: QuizSettings) => void;
  /** The hand-picked concepts, the files that tick them, the file to copy. */
  advanced: AdvancedForm;
  library: LibraryFiles["status"];
  files: LauncherFile[];
  /** Null when Library is hidden for this student. */
  libraryHref: string | null;
  /** "Copy an exam's format" is open: Start copies the chosen file. */
  copyOpen: boolean;
  onCopyOpen: (open: boolean) => void;
  /** A file is being read: the copy's choices are held. */
  reading: boolean;
}

const SUBJECT_ICON: Record<string, LucideIcon> = { own: Check, course: BookOpen };

export function QuizSetupForm(props: QuizSetupFormProps) {
  const { ctx, config, tiles, draft, onDraft, advanced } = props;
  const subjectId = React.useId();
  const lengthId = React.useId();
  const styleId = React.useId();
  const picked = advanced.concepts.filter((id) => tiles.some((t) => t.concept_id === id)).length;
  const options = subjectOptions(ctx, tiles, picked);
  const chosen = subjectKey(draft.subject);
  const examTitle = ctx.exam?.title ?? (draft.subject.kind === "exam" ? draft.subject.title : null);
  const styles = stylePresets(config, tiles).map((p) => ({ key: p.key, label: p.name, sub: styleSub(p, examTitle) }));

  const pickSubject = (key: string) => {
    const option = options.find((o) => o.key === key);
    if (option) onDraft({ ...draft, subject: option.subject });
  };
  const pickStyle = (key: string) => {
    // The custom mix opens on the mix the quiz had, so it starts from a
    // sensible set rather than an empty one.
    const seeded = key === CUSTOM_PRESET && draft.types.length === 0 ? props.resolved.types : draft.types;
    onDraft({ ...draft, preset: key, types: seeded });
  };

  return (
    <div className="flex min-w-0 flex-[999_1_--spacing(120)] flex-col gap-5" data-testid="quiz-v2-setup">
      <Field label="Studying for" labelId={subjectId}>
        <ChoiceTiles
          options={options.map((o) => ({ ...o, icon: SUBJECT_ICON[o.key] ?? CalendarDays }))}
          value={chosen}
          onChange={pickSubject}
          labelledBy={subjectId}
          testid="quiz-v2-subject"
          layout="stack"
        />
      </Field>
      {chosen === OWN_KEY && (
        <div className="grid items-start gap-x-6 gap-y-5 md:grid-cols-2">
          <ConceptPicker
            tiles={tiles}
            selected={advanced.concepts}
            onToggle={advanced.toggleConcept}
            onSet={advanced.setConcepts}
            onClear={advanced.clearConcepts}
          />
          <FilePicker
            status={props.library}
            files={props.files}
            selected={advanced.fileIds}
            onToggle={(file) => advanced.toggleFile(file, props.files)}
            libraryHref={props.libraryHref}
          />
        </div>
      )}
      <Field label="Length" labelId={lengthId}>
        <ChoiceTiles
          options={lengthTiles(config)}
          value={props.resolved.length}
          onChange={(length) => onDraft({ ...draft, length })}
          labelledBy={lengthId}
          testid="quiz-v2-length"
          optionTestid={(key) => `quiz-v2-length-${key}`}
          layout="compact"
        />
      </Field>
      <Field label="Style" labelId={styleId}>
        <ChoiceTiles options={styles} value={props.resolved.preset} onChange={pickStyle} labelledBy={styleId} testid="quiz-v2-style" layout="stack" />
      </Field>
      {props.resolved.preset === CUSTOM_PRESET && (
        <TypePicker config={config} picked={draft.types} onChange={(types) => onDraft({ ...draft, types })} />
      )}
      <CopyFormat {...props} />
    </div>
  );
}

/** The custom mix: every question type the config has, any number ticked. */
function TypePicker({ config, picked, onChange }: { config: QuizV2Config; picked: QuizV2TypeKey[]; onChange: (types: QuizV2TypeKey[]) => void }) {
  const labelId = React.useId();
  return (
    <Field label="Question types" labelId={labelId} hint="Pick at least two">
      <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5" data-testid="quiz-v2-types">
        {config.types.map((type) => {
          const on = picked.includes(type.key);
          return (
            <button
              key={type.key}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => onChange(on ? picked.filter((k) => k !== type.key) : [...picked, type.key])}
              className={cn(
                "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-md text-text",
                "transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                on ? "border-brand-forest bg-sap-50 font-semibold" : "border-border bg-bg-panel hover:bg-bg-subtle",
              )}
              data-testid={`quiz-v2-type-${type.key}`}
            >
              {on && <Check size={14} strokeWidth={2.2} aria-hidden="true" className="text-brand-forest" />}
              {type.name}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

/** "Copy an exam's format": a disclosure over the Library picker. */
function CopyFormat(props: QuizSetupFormProps) {
  const { advanced, files } = props;
  const panelId = React.useId();
  const file = files.find((f) => f.id === advanced.twinFileId) ?? null;
  return (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        aria-expanded={props.copyOpen}
        aria-controls={panelId}
        onClick={() => props.onCopyOpen(!props.copyOpen)}
        disabled={props.reading}
        className={cn(
          "flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-strong bg-transparent px-3",
          "text-md font-semibold text-brand-forest hover:bg-bg-subtle disabled:cursor-not-allowed",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        )}
        data-testid="quiz-v2-twin-open"
      >
        <Plus size={16} aria-hidden="true" className={cn("transition-transform", props.copyOpen && "rotate-45")} />
        Copy an exam&apos;s format
      </button>
      {props.copyOpen && (
        <div id={panelId} className="flex flex-col gap-3.5 rounded-md border border-border p-3.5" data-testid="quiz-v2-twin">
          <p className="m-0 text-md text-text-dim">
            Sapling reads a past exam, homework or guide and writes new questions in the same shape.
          </p>
          <TwinPicker
            status={props.library}
            files={files}
            fileId={file?.id ?? null}
            kind={advanced.twinKind ?? file?.kind ?? "exam"}
            onPick={advanced.pickTwin}
            onKind={advanced.setTwinKind}
            reading={props.reading}
            libraryHref={props.libraryHref}
          />
        </div>
      )}
    </div>
  );
}

// ── "Your quiz" ─────────────────────────────────────────────────────────────

const STATUS_OF: Record<Tier, Status> = { mastered: "mastered", learning: "progress", struggling: "review", new: "new" };

export function QuizSummaryPanel({ config, draft, resolved, copying }: {
  config: QuizV2Config;
  draft: QuizSettings;
  resolved: ResolvedQuiz;
  /** The name of the file being copied, once one is chosen; "" before. */
  copying: string | null;
}) {
  const top = topConcepts(resolved.concepts);
  return (
    <aside aria-label="Your quiz" className="flex min-w-0 flex-[1_1_--spacing(70)] flex-col gap-3.5 self-start rounded-lg bg-bg-inset p-4.5">
      <span className="label-micro">Your quiz</span>
      <span className="font-serif text-3xl leading-tight text-text">
        {copying !== null ? `Up to ${resolved.questions} questions` : `${resolved.questions} questions`}
      </span>
      <span className="text-md text-text-dim">
        {copying !== null
          ? copying ? `In the format of ${copying}` : "Choose a file to copy"
          : `About ${resolved.minutes} min · on ${subjectPhrase(draft.subject, resolved.concepts.length)}`}
      </span>
      {copying === null && top.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
          <span className="label-micro">Most questions go to</span>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {top.map((tile) => (
              <li key={tile.concept_id} className="flex items-center gap-2.5 text-md">
                <RoadmapRing concept={{ st: STATUS_OF[tierOf(tile.mastery)], m: Math.round(tile.mastery * 100) }} small check={false} />
                <span className="min-w-0 flex-1 truncate">{tile.name}</span>
                <span className="text-sm text-text-muted">{masteryLabel(tile)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col gap-1.5 border-t border-border pt-3">
        <span className="label-micro">Question mix</span>
        <span className="text-md text-text-dim" data-testid="quiz-v2-setup-mix">
          {copying !== null ? "The file's own question types" : mixText(config, resolved.types) || "Pick at least two types"}
        </span>
      </div>
      <span className="text-sm text-text-muted">A wrong first answer shows you why.</span>
    </aside>
  );
}
