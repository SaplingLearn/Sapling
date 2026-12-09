"use client";

/**
 * The quiz home for one course, laid out as a bento grid: the concept map
 * as the tall tile on the left; Start a quiz across the right, with Due for
 * review and Your mastery under it; History the full width below. The
 * Advanced panel opens over it from More options.
 *
 * The map, the mastery card and History are one picture: the map lights the
 * concepts the Start card would quiz, and while the student points at a
 * History row it lights that quiz's concepts instead.
 *
 * It holds what the student has chosen and nothing else. The page above it
 * (`QuizLauncher`) reads the data and opens the session; every start here
 * ends in one `onOpen` call with the request to send.
 */

import React from "react";

import { useFlag } from "@/context/FlagsContext";
import type { QuizV2Entry } from "@/lib/quizV2/entry";
import type {
  QuizV2ConceptTile,
  QuizV2Config,
  QuizV2GenerateRequest,
  QuizV2ReviewPlan,
} from "@/lib/quizV2/types";

import { AdvancedPanel } from "./AdvancedPanel";
import { ConceptMap } from "./ConceptMap";
import { DueCard } from "./DueCard";
import { HistoryList, type HistoryPreview } from "./HistoryList";
import {
  defaultLength,
  defaultPreset,
  filesOf,
  historyLine,
  lengthChips,
  lengthOptions,
  linkedTiles,
  masterySummary,
  minutesFor,
  offeredPresets,
  questionsIn,
  quizRequest,
  resumeLine,
  reviewRequest,
  startSummary,
  subjectConcepts,
  subjectOptions,
  twinRequest,
} from "./launcherModel";
import { MasteryCard } from "./MasteryCard";
import { StartCard } from "./StartCard";
import { useAdvancedForm } from "./useAdvancedForm";
import { useConceptLinks, useLibraryFiles, type LauncherPast, type Loaded } from "./useLauncherData";
import { useTwin } from "./useTwin";

/** Which of the home's buttons a quiz is being opened from. */
export type StartKind = "auto" | "simple" | "review" | "advanced" | "twin";

export interface LauncherHomeProps {
  userId: string;
  courseId: string | null;
  entry: QuizV2Entry;
  config: QuizV2Config;
  tiles: QuizV2ConceptTile[];
  reviews: Loaded<QuizV2ReviewPlan | null>;
  past: Loaded<LauncherPast>;
  /** The start in flight, if any. */
  starting: StartKind | null;
  onOpen: (kind: StartKind, body: QuizV2GenerateRequest) => void;
  /** Where a past session opens. */
  hrefFor: (sessionId: string) => string;
  /** The page is showing something over the home: keep the panel closed. */
  covered: boolean;
}

export function LauncherHome(props: LauncherHomeProps) {
  const { userId, courseId, entry, config, tiles, starting, onOpen } = props;
  const [subject, setSubject] = React.useState<string | null>(null);
  const [length, setLength] = React.useState<string | null>(null);
  const [style, setStyle] = React.useState<string | null>(null);
  const [advanced, setAdvanced] = React.useState(false);
  const [preview, setPreview] = React.useState<HistoryPreview | null>(null);

  const options = subjectOptions(tiles, entry.concepts, Boolean(courseId));
  const chosen = options.find((o) => o.key === subject) ?? options[0];
  const simpleLength = length ?? defaultLength(config);
  const preset = defaultPreset(config, tiles);
  const presets = offeredPresets(config, tiles);
  const simplePreset = style && presets.some((p) => p.key === style) ? style : preset;
  const simpleConcepts = subjectConcepts(
    chosen.subject,
    tiles,
    entry.concepts,
    questionsIn(config, simpleLength),
  );

  const form = useAdvancedForm({
    concepts: linkedTiles(tiles, entry.concepts).map((t) => t.concept_id),
    length: simpleLength,
    preset: simplePreset,
  });
  const library = useLibraryFiles(userId, advanced);
  const files = filesOf(library.documents, courseId, tiles);
  const twin = useTwin(userId, courseId, (setId) =>
    onOpen("twin", twinRequest(config, setId, courseId)),
  );
  const libraryShown = useFlag("hide_library") !== "on";
  const edges = useConceptLinks(userId, true);

  const base = { courseId, entry: entry.entry };
  const busy = starting !== null;
  const due = props.reviews.value;
  const dueIds = new Set((due?.due ?? []).map((c) => c.concept_id));
  const lit = new Set(preview ? preview.ids : simpleConcepts);
  const mastery = masterySummary(tiles, lit, dueIds);

  return (
    <>
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)_minmax(0,1fr)]">
        <StartCard
          className="sm:col-span-2 xl:col-start-2 xl:row-start-1"
          options={options}
          subject={chosen.key}
          onSubject={setSubject}
          presets={presets}
          preset={simplePreset}
          onPreset={setStyle}
          lengths={lengthChips(config)}
          length={simpleLength}
          onLength={setLength}
          summary={startSummary(simpleConcepts.length, minutesFor(config, simplePreset, simpleLength))}
          blocked={
            simpleConcepts.length === 0
              ? "This course has no concepts yet. Add your course material in Library first."
              : null
          }
          busy={busy}
          starting={starting === "simple"}
          onStart={() =>
            onOpen(
              "simple",
              quizRequest(config, {
                ...base,
                concepts: simpleConcepts,
                length: simpleLength,
                preset: simplePreset,
              }),
            )
          }
          onAdvanced={() => setAdvanced(true)}
        />
        <DueCard
          className="xl:col-start-2 xl:row-start-2"
          plan={due}
          loading={!props.reviews.ready}
          busy={busy}
          starting={starting === "review"}
          onStart={() => {
            if (due) onOpen("review", reviewRequest(config, due, courseId, preset));
          }}
          focused={entry.reviews}
        />
        <MasteryCard
          className="xl:col-start-3 xl:row-start-2"
          of={preview ? (preview.ids.length === 1 ? "this concept" : `these ${preview.ids.length}`) : chosen.label}
          summary={mastery}
        />
        <div className="flex h-96 flex-col sm:col-span-2 xl:col-span-1 xl:col-start-1 xl:row-span-2 xl:row-start-1 xl:h-auto">
          <ConceptMap
            tiles={tiles}
            edges={edges}
            lit={lit}
            tone={preview ? "history" : "start"}
            caption={preview ? preview.label : chosen.label}
          />
        </div>
      </div>
      <HistoryList
        loading={!props.past.ready}
        resume={resumeLine(props.past.value.resume)}
        rows={props.past.value.history.map((row) => historyLine(row, props.past.value.readAt))}
        hrefFor={props.hrefFor}
        onPreview={setPreview}
      />
      {advanced && !props.covered && (
        <AdvancedPanel
          form={form}
          tiles={tiles}
          lengths={lengthOptions(config)}
          presets={presets}
          library={library.status}
          files={files}
          libraryHref={libraryShown ? "/library" : null}
          twin={twin}
          busy={busy}
          onStart={() =>
            onOpen(
              "advanced",
              quizRequest(config, {
                ...base,
                concepts: form.concepts.filter((id) => tiles.some((t) => t.concept_id === id)),
                length: form.length,
                preset: form.preset,
              }),
            )
          }
          onClose={() => setAdvanced(false)}
        />
      )}
    </>
  );
}
