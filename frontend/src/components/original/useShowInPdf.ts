"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { EventBus } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";

import { useToast } from "@/components/ToastProvider";
import { PLACED } from "@/components/workspace/WorkspaceContext";

// pdf.js's FindState.
const FOUND = 0;
const NOT_FOUND = 1;

/** How long the words stay marked. */
const MARK_MS = 6000;

/**
 * What to look for, one after the other. The words were read from the file by
 * another program than the one that draws it, so a hyphen or a formula in the
 * middle can differ: then one end of them is enough to find the place.
 */
export function triesFor(quote: string): string[] {
  const words = quote.split(/\s+/);
  return words.length < 8 ? [quote] : [quote, words.slice(0, 5).join(" "), words.slice(-5).join(" ")];
}

/** Take the reader to some words of the PDF, by pdf.js's own find. */
export function useShowInPdf(
  busRef: RefObject<EventBus | null>,
  containerRef: RefObject<HTMLElement | null>,
  ready: boolean,
  /** The student has find open: its marks are theirs. */
  finding: boolean,
): (quote: string) => void {
  const toast = useToast();
  /** Asked for before the file was open. */
  const waiting = useRef<string | null>(null);
  const stop = useRef<() => void>(() => {});

  const run = useCallback((quote: string) => {
    const bus = busRef.current;
    if (!bus) return;
    stop.current();
    const tries = triesFor(quote);
    const look = () => bus.dispatch("find", {
      source: null, type: "", query: tries[0], caseSensitive: false, entireWord: false,
      highlightAll: false, findPrevious: false, matchDiacritics: false,
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onState = ({ state }: { state: number }) => {
      if (state === FOUND) {
        bus.off("updatefindcontrolstate", onState);
        timer = setTimeout(() => bus.dispatch("findbarclose", { source: null }), MARK_MS);
      } else if (state === NOT_FOUND) {
        tries.shift();
        if (tries.length) { look(); return; }
        stop.current();
        toast.info("Those words could not be found on the page.");
      }
    };
    stop.current = () => {
      clearTimeout(timer);
      bus.off("updatefindcontrolstate", onState);
    };
    bus.on("updatefindcontrolstate", onState);
    containerRef.current?.dispatchEvent(new Event(PLACED));
    look();
  }, [busRef, containerRef, toast]);

  // A search of the student's own takes the marks over.
  useEffect(() => { if (finding) stop.current(); }, [finding]);
  useEffect(() => () => stop.current(), []);
  useEffect(() => {
    if (!ready || waiting.current === null) return;
    const quote = waiting.current;
    waiting.current = null;
    run(quote);
  }, [ready, run]);

  return useCallback(quote => { if (ready) run(quote); else waiting.current = quote; }, [ready, run]);
}
