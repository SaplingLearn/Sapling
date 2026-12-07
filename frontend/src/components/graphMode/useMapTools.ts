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

export function useMapTools({ model, userId, semester, notify }: Ctx) {
  const [tool, setTool] = React.useState<Tool>(NONE);
  const [pretend, setPretend] = React.useState<Pretend | null>(null);
  // Only the newest request may answer: a slow reply must not redraw the map
  // for a tool the student has already left.
  const asked = React.useRef(0);
  const term = semester || undefined;

  const clear = React.useCallback(() => {
    asked.current += 1;
    setTool(NONE);
    setPretend(null);
  }, []);

  const route = React.useCallback(async (id: string): Promise<Route | null> => {
    if (!userId) return null;
    const mine = (asked.current += 1);
    try {
      const found = resolveRoute(model, id, await getRoute(userId, id, term));
      if (mine !== asked.current || !found) return null;
      setPretend(null);
      setTool({ kind: "route", route: found });
      return found;
    } catch {
      if (mine === asked.current) notify("There is no route to draw for that one.");
      return null;
    }
  }, [model, userId, term, notify]);

  const trace = React.useCallback(async (id: string): Promise<MapConcept[] | null> => {
    if (!userId) return null;
    const mine = (asked.current += 1);
    try {
      const { chain } = await getTrace(userId, id, term);
      if (mine !== asked.current) return null;
      const found = chain ? conceptsFor(model, chain) : [];
      if (found.length < 2) {
        notify("Nothing weak sits under that one.");
        return null;
      }
      setPretend(null);
      setTool({ kind: "trace", chain: found });
      return found;
    } catch {
      if (mine === asked.current) notify("That trace didn't load. Try again.");
      return null;
    }
  }, [model, userId, term, notify]);

  /** Set what is pretended and ask what it opens. Returns the resolved answer. */
  const setPicked = React.useCallback(async (ids: string[]): Promise<WhatIf | null> => {
    const mine = (asked.current += 1);
    setTool(NONE);
    // Draw the pick at once; what it opens follows when the server answers.
    setPretend((cur) => ({ ids, answer: cur && ids.length ? cur.answer : null }));
    if (!ids.length || !userId) {
      setPretend({ ids, answer: null });
      return resolveWhatIf(model, ids, null);
    }
    try {
      const answer = await getWhatIf(userId, ids, term);
      if (mine !== asked.current) return null;
      setPretend({ ids, answer });
      return resolveWhatIf(model, ids, answer);
    } catch {
      if (mine === asked.current) notify("That what-if didn't load. Try again.");
      return null;
    }
  }, [model, userId, term, notify]);

  const pickKey = React.useCallback((stage: Stage | null) => {
    asked.current += 1;
    setPretend(null);
    setTool(stage ? { kind: "key", stage } : NONE);
  }, []);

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

  return { tool, whatIf, whatIfFurther, pretendIds: pretend?.ids ?? null, clear, route, trace, setPicked, pickKey };
}
