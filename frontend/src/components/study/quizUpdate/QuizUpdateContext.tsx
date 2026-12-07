"use client";
/**
 * Hands the progress update (`useHubDelta`) to the hub's panels without
 * threading it through their props. Off the `quiz_v2` flag, or with no
 * `?after=`, nothing is loaded and every reader below gets `null`: the hub
 * is then what it was.
 */

import React from "react";
import { useSearchParams } from "next/navigation";

import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { useHubDelta, type HubUpdate } from "./useHubDelta";

const Ctx = React.createContext<HubUpdate | null>(null);

export const useQuizUpdate = (): HubUpdate | null => React.useContext(Ctx);

/**
 * One shape whether the flag is on or off: the flags arrive after the first
 * paint, and a provider that appeared around the hub at that moment would
 * remount everything inside it.
 */
export function QuizUpdateProvider({ children }: { children: React.ReactNode }) {
  const on = useFlag("quiz_v2") === "on";
  const { userId } = useUser();
  const sessionId = useSearchParams()?.get("after") ?? null;
  const update = useHubDelta(userId, on ? sessionId : null);
  return <Ctx.Provider value={update}>{children}</Ctx.Provider>;
}
