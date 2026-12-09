"use client";

/**
 * The quiz home for one course: start a quiz, review what's due, and the
 * student's past quizzes, with the Advanced panel over it.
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
import { DueCard } from "./DueCard";
import { HistoryList } from "./HistoryList";
import {
  defaultLength,
  defaultPreset,
  filesOf,
  historyLine,
  lengthOptions,
  linkedTiles,
  offeredPresets,
  questionsIn,
  quizRequest,
  resumeLine,
  reviewRequest,
  subjectConcepts,
  subjectOptions,
  twinRequest,
} from "./launcherModel";
import { StartCard } from "./StartCard";
import { useAdvancedForm } from "./useAdvancedForm";
import { useLibraryFiles, type LauncherPast, type Loaded } from "./useLauncherData";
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
  const [advanced, setAdvanced] = React.useState(false);

  const options = subjectOptions(tiles, entry.concepts, Boolean(courseId));
  const chosen = options.find((o) => o.key === subject) ?? options[0];
  const simpleLength = length ?? defaultLength(config);
  const preset = defaultPreset(config, tiles);
  const simpleConcepts = subjectConcepts(
    chosen.subject,
    tiles,
    entry.concepts,
    questionsIn(config, simpleLength),
  );

  const form = useAdvancedForm({
    concepts: linkedTiles(tiles, entry.concepts).map((t) => t.concept_id),
    length: simpleLength,
    preset,
  });
  const library = useLibraryFiles(userId, advanced);
  const files = filesOf(library.documents, courseId, tiles);
  const twin = useTwin(userId, courseId, (setId) =>
    onOpen("twin", twinRequest(config, setId, courseId)),
  );
  const libraryShown = useFlag("hide_library") !== "on";

  const base = { courseId, entry: entry.entry };
  const busy = starting !== null;
  const due = props.reviews.value;

  return (
    <>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <StartCard
          options={options}
          subject={chosen.key}
          onSubject={setSubject}
          lengths={lengthOptions(config)}
          length={simpleLength}
          onLength={setLength}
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
              quizRequest(config, { ...base, concepts: simpleConcepts, length: simpleLength, preset }),
            )
          }
          onAdvanced={() => setAdvanced(true)}
        />
        <DueCard
          plan={due}
          loading={!props.reviews.ready}
          busy={busy}
          starting={starting === "review"}
          onStart={() => {
            if (due) onOpen("review", reviewRequest(config, due, courseId, preset));
          }}
          focused={entry.reviews}
        />
      </div>
      <HistoryList
        loading={!props.past.ready}
        resume={resumeLine(props.past.value.resume)}
        rows={props.past.value.history.map((row) => historyLine(row, props.past.value.readAt))}
        hrefFor={props.hrefFor}
      />
      {advanced && !props.covered && (
        <AdvancedPanel
          form={form}
          tiles={tiles}
          lengths={lengthOptions(config)}
          presets={offeredPresets(config, tiles)}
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
