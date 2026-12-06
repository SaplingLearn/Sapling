"use client";
/**
 * The two notes the loop raises when it is working with less than it wants
 * (spec §13 A26, A128): the course has no check items — or none YET, because
 * the student's upload is still being drafted — and this session's course
 * materials could not be retrieved.
 *
 * Both are served once per session, by whichever route noticed: the check-in,
 * a served turn, or a hint turn (K33).
 */

import { useCallback, useState } from "react";
import type { NoCheckItems } from "./types";

export interface LoopDegraded {
  noCheckItems: NoCheckItems | null;
  setNoCheckItems: (state: NoCheckItems | null) => void;
  materialsNote: boolean;
  setMaterialsNote: (on: boolean) => void;
  reset: () => void;
}

export function useLoopDegraded(): LoopDegraded {
  const [noCheckItems, setNoCheckItems] = useState<NoCheckItems | null>(null);
  const [materialsNote, setMaterialsNote] = useState(false);
  const reset = useCallback(() => {
    setNoCheckItems(null);
    setMaterialsNote(false);
  }, []);
  return { noCheckItems, setNoCheckItems, materialsNote, setMaterialsNote, reset };
}
