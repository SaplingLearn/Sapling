"use client";

/**
 * The one tool drawn on the map at a time: a trace, a route, a what-if or a
 * key filter (build spec 7.3). Starting one clears the others. Each answer is
 * the server's (`POST /api/graph-mode/{id}/route | trace | what-if`): the
 * browser asks, then draws what came back.
 */
import React from "react";
import { getRoute, getTrace, getWhatIf } from "@/lib/graphMode/api";
import {
  conceptsFor, reach, resolveRoute, resolveWhatIf,
  type MapConcept, type MapModel, type Route, type WhatIf, type WhatIfAnswer,
} from "@/lib/graphMode/mapModel";
import type { Stage } from "@/lib/graphMode/status";

export type Tool =
  | { kind: "none" }
  | { kind: "trace"; chain: MapConcept[] }
  | { kind: "route"; route: Route }
  | { kind: "key"; stage: Stage };

const NONE: Tool = { kind: "none" };

type Ctx = {
  model: MapModel;
  userId: string | null | undefined;
  semester: string;
  /** A tool that could not be answered says so here. */
  notify: (text: string) => void;
};

/** What a what-if has picked, with the server's answer for exactly that pick. */
type Pretend = { ids: string[]; answer: WhatIfAnswer | null };

/** A tool the server is still answering: the map shows it is on its way. */
export type Asking = "route" | "trace" | "whatif" | null;

export function useMapTools({ model, userId, semester, notify }: Ctx) {
  const [tool, setTool] = React.useState<Tool>(NONE);
  const [pretend, setPretend] = React.useState<Pretend | null>(null);
  const [asking, setAsking] = React.useState<Asking>(null);
  // Only the newest request may answer: a slow reply must not redraw the map
  // for a tool the student has already left.
  const asked = React.useRef(0);
  const term = semester || undefined;

  /** A new request: the one before it may no longer answer, or say it is on its way. */
  const ask = React.useCallback((what: Asking) => {
    asked.current += 1;
    setAsking(what);
    return asked.current;
  }, []);
  /** The newest request is answered (or failed): nothing is on its way. */
  const answered = React.useCallback((mine: number) => {
    if (mine !== asked.current) return false;
    setAsking(null);
    return true;
  }, []);

  const clear = React.useCallback(() => {
    ask(null);
    setTool(NONE);
    setPretend(null);
  }, [ask]);

  const route = React.useCallback(async (id: string): Promise<Route | null> => {
    if (!userId) return null;
    const mine = ask("route");
    try {
      const found = resolveRoute(model, id, await getRoute(userId, id, term));
      if (!answered(mine) || !found) return null;
      setPretend(null);
      setTool({ kind: "route", route: found });
      return found;
    } catch {
      if (answered(mine)) notify("There is no route to draw for that one.");
      return null;
    }
  }, [model, userId, term, notify, ask, answered]);

  const trace = React.useCallback(async (id: string): Promise<MapConcept[] | null> => {
    if (!userId) return null;
    const mine = ask("trace");
    try {
      const { chain } = await getTrace(userId, id, term);
      if (!answered(mine)) return null;
      const found = chain ? conceptsFor(model, chain) : [];
      if (found.length < 2) {
        notify("Nothing weak sits under that one.");
        return null;
      }
      setPretend(null);
      setTool({ kind: "trace", chain: found });
      return found;
    } catch {
      if (answered(mine)) notify("That trace didn't load. Try again.");
      return null;
    }
  }, [model, userId, term, notify, ask, answered]);

  /** Set what is pretended and ask what it opens. Returns the resolved answer. */
  const setPicked = React.useCallback(async (ids: string[]): Promise<WhatIf | null> => {
    const want: Asking = ids.length && userId ? "whatif" : null;
    const mine = ask(want);
    setTool(NONE);
    // Draw the pick at once; what it opens follows when the server answers.
    // The last pick's answer is not this one's: until it comes, nothing opens.
    setPretend({ ids, answer: null });
    if (!want || !userId) return resolveWhatIf(model, ids, null);
    try {
      const answer = await getWhatIf(userId, ids, term);
      if (!answered(mine)) return null;
      setPretend({ ids, answer });
      return resolveWhatIf(model, ids, answer);
    } catch {
      if (answered(mine)) notify("That what-if didn't load. Try again.");
      return null;
    }
  }, [model, userId, term, notify, ask, answered]);

  const pickKey = React.useCallback((stage: Stage | null) => {
    ask(null);
    setPretend(null);
    setTool(stage ? { kind: "key", stage } : NONE);
  }, [ask]);

  const whatIf: WhatIf | null = React.useMemo(
    () => (pretend ? resolveWhatIf(model, pretend.ids, pretend.answer) : null),
    [model, pretend],
  );
  /** Everything further along from what is pretended: drawn half-lit (M29). */
  const whatIfFurther = React.useMemo(() => {
    const out = new Set<string>();
    for (const id of pretend?.ids ?? []) for (const c of reach(model, id, "post")) out.add(c.id);
    return out;
  }, [model, pretend]);

  const pretendIds = pretend?.ids ?? null;
  // One object for as long as nothing in it changes: the map's scene and
  // every handler built on the tools depend on it.
  return React.useMemo(
    () => ({ tool, whatIf, whatIfFurther, pretendIds, asking, clear, route, trace, setPicked, pickKey }),
    [tool, whatIf, whatIfFurther, pretendIds, asking, clear, route, trace, setPicked, pickKey],
  );
}
