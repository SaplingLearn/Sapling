"use client";
/** Every place some words stand in a file, page after page, and the one in front. */
import React from "react";

import type { PageBox, PdfPages } from "@/lib/pdf/openPdf";

/** Typing goes on for this long before the file is searched. */
const PAUSE_MS = 150;
/** One letter can stand in a book more often than anyone will look at. */
const MOST = 1000;

export interface Hit { page: number; boxes: PageBox[] }

interface Search { query: string; hits: Hit[]; done: boolean; at: number | null }
const NOTHING: Search = { query: "", hits: [], done: true, at: null };

export interface Find {
  open: boolean;
  query: string;
  hits: Hit[];
  /** The one in front, from 0. */
  at: number | null;
  searching: boolean;
  show: () => void;
  close: () => void;
  change: (query: string) => void;
  /** To the next one (1) or the one before (-1), round the end. */
  move: (step: 1 | -1) => void;
}

/** `page`: the page being read, where the search starts from. */
export function useFind(pdf: PdfPages, page: number): Find {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [found, setFound] = React.useState<Search>(NOTHING);
  const reading = React.useRef(page);
  React.useEffect(() => { reading.current = page; }, [page]);

  const wanted = open ? query.trim() : "";
  React.useEffect(() => {
    if (!wanted) return;
    let live = true;
    const timer = setTimeout(async () => {
      const from = reading.current;
      const hits: Hit[] = [];
      let at: number | null = null;
      for (let n = 1; n <= pdf.pageCount && hits.length < MOST; n++) {
        const boxes = await pdf.findOn(n, wanted).catch(() => []);
        if (!live) return;
        if (!boxes.length) continue;
        if (at === null && n >= from) at = hits.length;
        hits.push(...boxes.map(b => ({ page: n, boxes: b })));
        const now = { query: wanted, hits: [...hits], done: false, at };
        // The student may have moved on through the first ones already.
        setFound(prev => ({ ...now, at: prev.query === wanted && prev.at !== null ? prev.at : at }));
      }
      setFound(prev => {
        const kept = prev.query === wanted ? prev.at : null;
        return { query: wanted, hits, done: true, at: kept ?? at ?? (hits.length ? 0 : null) };
      });
    }, PAUSE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [pdf, wanted]);

  // Until the search for new words starts, those of the last one are not theirs.
  const current = wanted && found.query === wanted ? found : NOTHING;
  return {
    open, query, hits: current.hits, at: current.at,
    searching: !!wanted && !(found.query === wanted && found.done),
    show: React.useCallback(() => setOpen(true), []),
    close: React.useCallback(() => { setOpen(false); setQuery(""); setFound(NOTHING); }, []),
    change: setQuery,
    move: React.useCallback((step: 1 | -1) => setFound(prev => {
      const count = prev.hits.length;
      return count ? { ...prev, at: ((prev.at ?? 0) + step + count) % count } : prev;
    }), []),
  };
}
