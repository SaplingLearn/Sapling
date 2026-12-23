"use client";

/**
 * The Study hub's Quiz options dialog, its body (design "More options" 4a):
 * the three things the hub's bar does not set. The bar sets the style and
 * the length; what the quiz covers is the hub's own pick. The shell, its
 * states and its footer are ./QuizSetupDialog.tsx.
 *
 * - **Concepts**: "Follow the Study page" (the hub's pick) or "My own pick"
 *   (./QuizSetupLists.tsx `OwnPick`: concepts by hand, or the files that
 *   tick them).
 * - **Question mix**: the bar's style's own mix, or a custom mix of at least
 *   two question types.
 * - **Copy an exam's format**: a disclosure over the Library files; open, Start
 *   reads the chosen file and writes new questions in its shape.
 *
 * The two choices are tiles drawn as the hub bar's are (a picture square that
 * fills forest green when picked), a radio group each with arrow keys
 * (`ChoiceTiles`).
 */

import React from "react";
import { BookOpen, CalendarCheck, Check, ListChecks, Plus, SlidersHorizontal } from "lucide-react";

import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile, QuizV2Config, QuizV2TypeKey } from "@/lib/quizV2/types";

import { ChoiceTiles, styleTiles } from "../../quizV2/launcher/ChoiceTiles";
import { Field } from "../../quizV2/launcher/Field";
import type { AdvancedForm } from "../../quizV2/launcher/useAdvancedForm";
import { CopyFiles, OwnPick, type LibraryProps } from "./QuizSetupLists";
import {
  CUSTOM_PRESET,
  customTypes,
  followSub,
  hubSubject,
  ownSub,
  presetOf,
  type QuizSettings,
  type ResolvedQuiz,
} from "./quizModel";
import type { ToolContext } from "./types";

export interface QuizSetupFormProps extends LibraryProps {
  ctx: ToolContext;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  /** The dialog's choices (a hand pick's concepts are `advanced.concepts`). */
  draft: QuizSettings;
  resolved: ResolvedQuiz;
  onDraft: (next: QuizSettings) => void;
  /** The style the bar set (the mix "The style's mix" goes back to). */
  baseStyle: string | null;
  /** The hand-picked concepts, the files that tick them, the file to copy. */
  advanced: AdvancedForm;
  /** "Copy an exam's format" is open: Start copies the chosen file. */
  copyOpen: boolean;
  onCopyOpen: (open: boolean) => void;
  /** A file is being read: the copy's choices are held. */
  reading: boolean;
}

const FOLLOW = "follow";
const OWN = "own";
const STYLE = "style";

export function QuizSetupForm(props: QuizSetupFormProps) {
  const { config } = props;
  return (
    <div className="flex flex-col gap-5.5" data-testid="quiz-v2-setup">
      <ConceptsField {...props} />
      {config.presets.some((p) => p.key === CUSTOM_PRESET) && <MixField {...props} />}
      <CopyFormat {...props} />
    </div>
  );
}

function ConceptsField(props: QuizSetupFormProps) {
  const { ctx, tiles, draft, onDraft, advanced, resolved } = props;
  const labelId = React.useId();
  const own = draft.subject.kind === "own";
  const picked = advanced.concepts.filter((id) => tiles.some((t) => t.concept_id === id)).length;
  const options = [
    { key: FOLLOW, label: "Follow the Study page", sub: followSub(ctx, tiles, resolved.questions), icon: ctx.exam ? CalendarCheck : BookOpen },
    { key: OWN, label: "My own pick", sub: ownSub(picked), icon: ListChecks },
  ];
  const pick = (key: string) =>
    onDraft({ ...draft, subject: key === OWN ? { kind: "own", concepts: [] } : hubSubject(ctx) });
  return (
    <Field label="Concepts" labelId={labelId}>
      <ChoiceTiles options={options} value={own ? OWN : FOLLOW} onChange={pick} labelledBy={labelId} testid="study-setup-quiz-concepts" />
      {own && (
        <OwnPick tiles={tiles} advanced={advanced} library={props.library} files={props.files} libraryHref={props.libraryHref} />
      )}
    </Field>
  );
}

function MixField({ config, tiles, draft, onDraft, baseStyle, resolved }: QuizSetupFormProps) {
  const labelId = React.useId();
  const custom = resolved.preset === CUSTOM_PRESET;
  // The bar's style: what "The style's mix" is, and what a custom mix starts from.
  const base = presetOf({ ...draft, preset: baseStyle }, config, tiles);
  const style = config.presets.find((p) => p.key === base);
  const options = [
    { key: STYLE, label: "The style's mix", sub: style?.name ?? "", icon: style ? styleTiles([style])[0].icon : SlidersHorizontal },
    { key: CUSTOM_PRESET, label: "Custom mix", sub: "Pick the types", icon: SlidersHorizontal },
  ];
  const pick = (key: string) => {
    if (key !== CUSTOM_PRESET) {
      onDraft({ ...draft, preset: baseStyle });
      return;
    }
    // The custom mix opens on the style's mix, so it starts from a sensible
    // set rather than an empty one.
    const seeded = draft.types.length > 0 ? draft.types : customTypes(config, style?.types ?? []);
    onDraft({ ...draft, preset: CUSTOM_PRESET, types: seeded });
  };
  return (
    <Field label="Question mix" labelId={labelId}>
      <ChoiceTiles options={options} value={custom ? CUSTOM_PRESET : STYLE} onChange={pick} labelledBy={labelId} testid="study-setup-quiz-mix" />
      {custom && <TypePicker config={config} picked={draft.types} onChange={(types) => onDraft({ ...draft, types })} />}
    </Field>
  );
}

/** The custom mix: every question type the config has, any number ticked
 *  (the footer says why Start is off under two). */
function TypePicker({ config, picked, onChange }: { config: QuizV2Config; picked: QuizV2TypeKey[]; onChange: (types: QuizV2TypeKey[]) => void }) {
  return (
    <div role="group" aria-label="Question types, pick at least two" className="flex flex-wrap gap-1.5" data-testid="quiz-v2-types">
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
  );
}

/** "Copy an exam's format": a dashed disclosure over the Library files. */
function CopyFormat(props: QuizSetupFormProps) {
  const panelId = React.useId();
  const lineId = React.useId();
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
        <div id={panelId} className="flex flex-col gap-3 rounded-md border border-border bg-bg-subtle p-3.5" data-testid="quiz-v2-twin">
          <p id={lineId} className="m-0 text-md text-text-dim">
            Pick a past exam, homework or guide from Library. Sapling writes new questions in the same shape.
          </p>
          <CopyFiles
            advanced={props.advanced}
            reading={props.reading}
            labelledBy={lineId}
            library={props.library}
            files={props.files}
            libraryHref={props.libraryHref}
          />
        </div>
      )}
    </div>
  );
}
