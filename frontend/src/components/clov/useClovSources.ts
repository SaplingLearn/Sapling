"use client";
/**
 * What Clov reads: every document on the screen, so an original in one half
 * and its notes in the other are read together. The student can leave one out,
 * or add another that is open behind them.
 */
import React from "react";

import { MAX_SOURCES } from "@/lib/clovApi";

/** An open document. */
export interface ClovTab {
  id: string;
  docId: string;
  view: "notes" | "original";
  name: string;
}

export interface ClovSources {
  chosen: ClovTab[];
  /** Open, and not read. */
  others: ClovTab[];
  full: boolean;
  leaveOut: (id: string) => void;
  add: (id: string) => void;
}

/** `screen`: the ids on the page, the one being worked in first. */
export function useClovSources(tabs: ClovTab[], screen: string[]): ClovSources {
  const [left, setLeft] = React.useState<string[]>([]);
  const [added, setAdded] = React.useState<string[]>([]);
  // Left out holds for as long as it is on the page, so that a document opened
  // again is read again.
  const gone = left.filter(id => !screen.includes(id));
  if (gone.length) setLeft(left.filter(id => !gone.includes(id)));

  const ids = [...new Set([...screen, ...added])].filter(id => !left.includes(id));
  const chosen = ids.flatMap(id => tabs.find(tab => tab.id === id) ?? []).slice(0, MAX_SOURCES);
  return {
    chosen,
    others: tabs.filter(tab => !chosen.includes(tab)),
    full: chosen.length >= MAX_SOURCES,
    leaveOut: id => {
      setAdded(prev => prev.filter(one => one !== id));
      if (screen.includes(id)) setLeft(prev => [...prev, id]);
    },
    add: id => {
      setLeft(prev => prev.filter(one => one !== id));
      setAdded(prev => [...prev.filter(one => one !== id), id]);
    },
  };
}
