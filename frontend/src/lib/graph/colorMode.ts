"use client";

/**
 * The graph colour mode, stored once for the whole app and synced across
 * every mounted graph: the `storage` event carries it between tabs, a
 * same-tab custom event between graphs on one page. Flipping it on the
 * dashboard flips it in Graph Mode too.
 *
 * It lives here rather than beside `KnowledgeGraph` so a screen can honour
 * the choice without importing the d3 renderer. `KnowledgeGraph` re-exports
 * these names, so either import works.
 */
import React from "react";
import type { GraphColorMode } from "@/lib/graph/nodeStyle";

// Exported for the unit tests; e2e journeys mirror the literal by comment
// convention (they cannot import from src/).
export const GRAPH_COLOR_STORAGE_KEY = "sapling.kg.colors";
export const GRAPH_COLOR_SYNC_EVENT = "sapling:kg-colors-change";

export function parseColorMode(v: unknown): GraphColorMode {
  return v === "mastery" ? "mastery" : "course";
}

function readColorMode(): GraphColorMode {
  try {
    return parseColorMode(window.localStorage.getItem(GRAPH_COLOR_STORAGE_KEY));
  } catch {
    return "course";
  }
}

/** The stored colour mode, synced across every mounted graph. Exported for
 *  a host that draws its own switch (the dashboard stage's key). */
export function useGraphColorMode(): [GraphColorMode, (m: GraphColorMode) => void] {
  // SSR and the first client paint both render "course", so hydration
  // matches; the effect then applies the stored choice.
  const [mode, setMode] = React.useState<GraphColorMode>("course");
  React.useEffect(() => {
    setMode(readColorMode());
    const onStorage = (e: StorageEvent) => {
      if (e.key === GRAPH_COLOR_STORAGE_KEY) setMode(parseColorMode(e.newValue));
    };
    const onSync = (e: Event) => setMode(parseColorMode((e as CustomEvent).detail));
    window.addEventListener("storage", onStorage);
    window.addEventListener(GRAPH_COLOR_SYNC_EVENT, onSync);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(GRAPH_COLOR_SYNC_EVENT, onSync);
    };
  }, []);
  const update = React.useCallback((next: GraphColorMode) => {
    setMode(next);
    try {
      window.localStorage.setItem(GRAPH_COLOR_STORAGE_KEY, next);
    } catch {
      // quota / privacy mode — the toggle still works for this page
    }
    window.dispatchEvent(new CustomEvent(GRAPH_COLOR_SYNC_EVENT, { detail: next }));
  }, []);
  return [mode, update];
}
