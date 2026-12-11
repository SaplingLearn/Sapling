"use client";
/**
 * "Describe a set": the student says what they want to practise in their own
 * words, the server answers with the course concepts that fit and a name, and
 * the ones on this course's map are handed to `onSorted`. Nothing is saved by
 * describing. When nothing matched, the selection stays as it was and `note`
 * says so.
 *
 * Shared by the Flashcards list's Make cards prompt (Hero.tsx) and the Study
 * hub's Flashcards setup (study/setup/CardsSetupDialog.tsx).
 *
 *   - 3 to 300 characters (`SUGGEST_MIN` / `SUGGEST_MAX`; the server answers
 *     422 outside them), and only when there is something to sort into.
 *   - The latest request wins; the answer is matched against the map as it is
 *     when the answer lands.
 *   - docs/safety/crisis-support.md: a description the crisis screen answered
 *     shows the support card (`crisisDialog`, which the caller mounts) and
 *     sorts nothing.
 *   - A failure toasts (429's and 422's sentences through humanizeError).
 */
import React from "react";
import { useUser } from "@/context/UserContext";
import { humanizeError } from "@/lib/errorMessage";
import { SUGGEST_MAX, SUGGEST_MIN, suggestFlashcardSet } from "@/lib/flashcardSetsApi";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useCrisisSupport } from "@/components/safety/CrisisSupportCard";
import { useToast } from "../../ToastProvider";
import { describeNote, namesOnMap, type MapColumn } from "./flashcardsModel";

export interface DescribeSetInput {
  courseId: string;
  columns: MapColumn[];
  /** False when there is nothing to sort a description into (no course, or
   *  a course with no concepts yet). */
  canSort: boolean;
  /** The described concepts that are on the map, the suggested name, and the
   *  line that says what the sort did. */
  onSorted: (names: string[], name: string, note: string) => void;
}

export function useDescribeSet({ courseId, columns, canSort, onSorted }: DescribeSetInput) {
  const toast = useToast();
  const { userId } = useUser();
  const [text, setText] = React.useState("");
  const [sorting, setSorting] = React.useState(false);
  /** Why the last sort went nowhere. */
  const [note, setNote] = React.useState("");
  const req = useLatestRequest();
  const crisis = useCrisisSupport();
  const map = React.useRef(columns);
  const sorted = React.useRef(onSorted);
  React.useEffect(() => {
    map.current = columns;
    sorted.current = onSorted;
  });

  const description = text.trim().slice(0, SUGGEST_MAX);
  const ready = canSort && description.length >= SUGGEST_MIN && !sorting;

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    const run = req.begin();
    setSorting(true);
    setNote("");
    try {
      const r = await suggestFlashcardSet(userId, description, courseId);
      if (!run.isCurrent()) return;
      if (crisis.intercept(r)) return; // nothing was sorted
      const { found } = namesOnMap((r.concepts || []).map(c => c.name), map.current);
      const said = describeNote(found.length, r.considered || 0);
      if (found.length) sorted.current(found, r.name || "", said);
      else setNote(said);
    } catch (err) {
      if (!run.isCurrent()) return;
      console.error("flashcard set suggest failed", err);
      toast.error(humanizeError(err, "Couldn't sort that into a set. Try again."));
    } finally {
      if (run.isCurrent()) setSorting(false);
    }
  };

  return { text, setText, sorting, ready, note, setNote, submit, crisisDialog: crisis.dialog, maxLength: SUGGEST_MAX };
}
