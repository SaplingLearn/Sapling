"use client";

/**
 * The quiz the Quizzes page proposes, and everything the student can change
 * about it. It holds what was the quiz home's Start card and Advanced panel
 * state, unchanged: what the quiz is on, its length and style (the setup
 * dialog's Start card), the hand-picked concepts and files and Copy an exam
 * (the Advanced panel), and the request each of their buttons sends.
 *
 * The green block draws the same plan the setup dialog edits, so "Start quiz"
 * on the block starts exactly what the dialog's Start would.
 */

import React from "react";

import { useFlag } from "@/context/FlagsContext";
import type { QuizV2Entry } from "@/lib/quizV2/entry";
import type { QuizV2ConceptTile, QuizV2Config, QuizV2GenerateRequest } from "@/lib/quizV2/types";

import {
  defaultLength,
  defaultPreset,
  filesOf,
  linkedTiles,
  minutesFor,
  offeredPresets,
  questionsIn,
  quizRequest,
  subjectConcepts,
  subjectOptions,
  subjectPurpose,
  twinRequest,
  type LauncherFile,
  type SubjectOption,
} from "../launcher/launcherModel";
import { useAdvancedForm, type AdvancedForm } from "../launcher/useAdvancedForm";
import { useLibraryFiles, type LibraryFiles } from "../launcher/useLauncherData";
import { useTwin, type Twin } from "../launcher/useTwin";
import type { StartKind } from "./useQuizStart";

export interface QuizPlan {
  options: SubjectOption[];
  chosen: SubjectOption;
  setSubject: (key: string) => void;
  length: string;
  setLength: (key: string) => void;
  preset: string;
  setPreset: (key: string) => void;
  presets: ReturnType<typeof offeredPresets>;
  /** The mix a quiz gets when the student picks none: a quick review's. */
  defaultPreset: string;
  /** The concepts the quiz is on, as tiles, in the order they are sent. */
  concepts: QuizV2ConceptTile[];
  questions: number;
  minutes: number;
  /** The mix's name ("Best for next exam"). */
  styleName: string;
  /** Why it cannot start, or null. */
  blocked: string | null;
  /** The request the plan's Start sends. */
  request: () => QuizV2GenerateRequest;
  /** The Advanced panel's form, files and Copy an exam. */
  form: AdvancedForm;
  library: LibraryFiles;
  files: LauncherFile[];
  libraryHref: string | null;
  twin: Twin;
  /** The request the Advanced panel's Start sends. */
  advancedRequest: () => QuizV2GenerateRequest;
}

export const NO_CONCEPTS = "This course has no concepts yet. Add your course material in Library first.";

export function useQuizPlan(opts: {
  userId: string;
  courseId: string | null;
  entry: QuizV2Entry;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  /** The Advanced panel has been opened: read the Library from now on. */
  filesWanted: boolean;
  /** The subject the plan opens on (a `SubjectOption` key); unset or unknown:
   *  the first option, as `/quiz` opens. */
  subject?: string | null;
  onOpen: (kind: StartKind, body: QuizV2GenerateRequest) => void;
}): QuizPlan {
  const { userId, courseId, entry, config, tiles, onOpen } = opts;
  const [subject, setSubject] = React.useState<string | null>(opts.subject ?? null);
  const [length, setLength] = React.useState<string | null>(null);
  const [style, setStyle] = React.useState<string | null>(null);

  const options = subjectOptions(tiles, entry.concepts, Boolean(courseId));
  const chosen = options.find((o) => o.key === subject) ?? options[0];
  const planLength = length ?? defaultLength(config);
  const presets = offeredPresets(config, tiles);
  const fallbackPreset = defaultPreset(config, tiles);
  const preset = style && presets.some((p) => p.key === style) ? style : fallbackPreset;
  const ids = subjectConcepts(chosen.subject, tiles, entry.concepts, questionsIn(config, planLength));
  const concepts = ids.flatMap((id) => tiles.find((t) => t.concept_id === id) ?? []);
  const base = { courseId, entry: entry.entry };

  const form = useAdvancedForm({
    concepts: linkedTiles(tiles, entry.concepts).map((t) => t.concept_id),
    length: planLength,
    preset,
  });
  const library = useLibraryFiles(userId, opts.filesWanted);
  const libraryShown = useFlag("hide_library") !== "on";
  const twin = useTwin(userId, courseId, (setId) => onOpen("twin", twinRequest(config, setId, courseId)));

  return {
    options,
    chosen,
    setSubject,
    length: planLength,
    setLength,
    preset,
    setPreset: setStyle,
    presets,
    defaultPreset: fallbackPreset,
    concepts,
    questions: questionsIn(config, planLength),
    minutes: minutesFor(config, preset, planLength),
    styleName: config.presets.find((p) => p.key === preset)?.name ?? "",
    blocked: ids.length === 0 ? NO_CONCEPTS : null,
    request: () =>
      quizRequest(config, {
        ...base,
        concepts: ids,
        length: planLength,
        preset,
        purpose: subjectPurpose(chosen.subject, chosen.label),
      }),
    form,
    library,
    files: filesOf(library.documents, courseId, tiles),
    libraryHref: libraryShown ? "/library" : null,
    twin,
    advancedRequest: () =>
      quizRequest(config, {
        ...base,
        concepts: form.concepts.filter((id) => tiles.some((t) => t.concept_id === id)),
        length: form.length,
        preset: form.preset,
      }),
  };
}
