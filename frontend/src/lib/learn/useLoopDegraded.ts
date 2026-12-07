"use client";
/**
 * The note the loop raises when it is working with less than it wants
 * (spec §13 A26, A128): the course has no check items — or none YET, because
 * the student's upload is still being drafted.
 *
 * Served once per session, by whichever route noticed: the check-in, a served
 * turn, or a hint turn (K33).
 */

import { useCallback, useState } from "react";
import type { NoCheckItems } from "./types";

export interface LoopDegraded {
  noCheckItems: NoCheckItems | null;
  setNoCheckItems: (state: NoCheckItems | null) => void;
  reset: () => void;
}

export function useLoopDegraded(): LoopDegraded {
  const [noCheckItems, setNoCheckItems] = useState<NoCheckItems | null>(null);
  const reset = useCallback(() => setNoCheckItems(null), []);
  return { noCheckItems, setNoCheckItems, reset };
}
