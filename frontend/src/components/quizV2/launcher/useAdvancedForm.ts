"use client";

/**
 * What the Advanced panel holds.
 *
 * Kept by the home rather than by the panel, so closing the panel, or a
 * quiz that could not be opened, does not throw the student's picks away.
 */

import React from "react";

import type { QuizV2SourceSetKind } from "@/lib/quizV2/types";

import { withFile, type LauncherFile } from "./launcherModel";

/** `pick`: an ordinary quiz on chosen concepts. `twin`: copy one file. */
export type AdvancedMode = "pick" | "twin";

export interface AdvancedForm {
  mode: AdvancedMode;
  setMode: (mode: AdvancedMode) => void;
  /** The ticked concepts, in the order they were ticked. */
  concepts: string[];
  toggleConcept: (id: string) => void;
  /** Tick or untick several at once (a unit's "Select all"). */
  setConcepts: (ids: string[], on: boolean) => void;
  clearConcepts: () => void;
  /** The ticked files. */
  fileIds: string[];
  toggleFile: (file: LauncherFile, all: LauncherFile[]) => void;
  length: string;
  setLength: (key: string) => void;
  preset: string;
  setPreset: (key: string) => void;
  /** The one file a twin is made from. */
  twinFileId: string | null;
  /** What that file is read as; null follows the file's own category. */
  twinKind: QuizV2SourceSetKind | null;
  pickTwin: (fileId: string) => void;
  setTwinKind: (kind: QuizV2SourceSetKind) => void;
}

export function useAdvancedForm(defaults: {
  /** The concepts a link named: ticked when the panel first opens. */
  concepts: string[];
  length: string;
  preset: string;
}): AdvancedForm {
  const [mode, setMode] = React.useState<AdvancedMode>("pick");
  // Null until the student changes a tick, so a link's concepts, which
  // arrive with the course's tiles, are still what the panel opens on.
  const [picked, setPicked] = React.useState<string[] | null>(null);
  const [fileIds, setFileIds] = React.useState<string[]>([]);
  const [length, setLength] = React.useState<string | null>(null);
  const [preset, setPreset] = React.useState<string | null>(null);
  const [twinFileId, setTwinFileId] = React.useState<string | null>(null);
  const [twinKind, setTwinKind] = React.useState<QuizV2SourceSetKind | null>(null);

  const concepts = picked ?? defaults.concepts;

  return {
    mode,
    setMode,
    concepts,
    toggleConcept: (id) =>
      setPicked(concepts.includes(id) ? concepts.filter((c) => c !== id) : [...concepts, id]),
    setConcepts: (ids, on) =>
      setPicked(
        on
          ? [...concepts, ...ids.filter((id) => !concepts.includes(id))]
          : concepts.filter((id) => !ids.includes(id)),
      ),
    clearConcepts: () => {
      setPicked([]);
      setFileIds([]);
    },
    fileIds,
    toggleFile: (file, all) => {
      const on = !fileIds.includes(file.id);
      const next = on ? [...fileIds, file.id] : fileIds.filter((id) => id !== file.id);
      setFileIds(next);
      setPicked(
        withFile(
          concepts,
          file,
          on,
          all.filter((f) => f.id !== file.id && next.includes(f.id)),
        ),
      );
    },
    length: length ?? defaults.length,
    setLength,
    preset: preset ?? defaults.preset,
    setPreset,
    twinFileId,
    twinKind,
    pickTwin: (fileId) => {
      setTwinFileId(fileId);
      // The kind follows the file until the student says otherwise.
      setTwinKind(null);
    },
    setTwinKind,
  };
}
