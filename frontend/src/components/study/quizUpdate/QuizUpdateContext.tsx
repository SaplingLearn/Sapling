"use client";
/**
 * Hands the progress update (`useHubDelta`) to the hub's panels without
 * threading it through their props. With no `?after=`, nothing is loaded
 * and every reader below gets `null`: the hub is then what it was.
 */

import React from "react";
import { useSearchParams } from "next/navigation";

import { useUser } from "@/context/UserContext";
import { useHubDelta, type HubUpdate } from "./useHubDelta";

const Ctx = React.createContext<HubUpdate | null>(null);

export const useQuizUpdate = (): HubUpdate | null => React.useContext(Ctx);

export function QuizUpdateProvider({ children }: { children: React.ReactNode }) {
  const { userId } = useUser();
  const sessionId = useSearchParams()?.get("after") ?? null;
  const update = useHubDelta(userId, sessionId);
  return <Ctx.Provider value={update}>{children}</Ctx.Provider>;
}
