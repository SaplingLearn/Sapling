"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";
import type { EventBus } from "pdfjs-dist/legacy/web/pdf_viewer.mjs";

// pdf.js's FindState.PENDING.
const PENDING = 3;

interface Result {
  current: number;
  total: number;
  pending: boolean;
}

const NONE: Result = { current: 0, total: 0, pending: false };

/** Find in the PDF, spoken to pdf.js's find controller over its event bus. */
export function useFind(
  busRef: RefObject<EventBus | null>,
  ready: boolean,
  /** The bar's find button, where focus returns. */
  buttonRef: RefObject<HTMLButtonElement | null>,
) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result>(NONE);
  // Counts the times find was asked for: each one takes the caret to the box.
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    const bus = busRef.current;
    if (!ready || !bus) return;
    const onCount = (event: { matchesCount: { current: number; total: number } }) =>
      setResult((prev) => ({ ...prev, ...event.matchesCount }));
    const onState = (event: { state: number; matchesCount: { current: number; total: number } }) =>
      setResult({ ...event.matchesCount, pending: event.state === PENDING });
    bus.on("updatefindmatchescount", onCount);
    bus.on("updatefindcontrolstate", onState);
    return () => {
      bus.off("updatefindmatchescount", onCount);
      bus.off("updatefindcontrolstate", onState);
    };
  }, [busRef, ready]);

  const send = useCallback((type: "" | "again", text: string, back = false) => {
    busRef.current?.dispatch("find", {
      source: null,
      type,
      query: text,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: back,
      matchDiacritics: false,
    });
  }, [busRef]);

  const show = useCallback(() => {
    setOpen(true);
    setAsked((n) => n + 1);
  }, []);

  const change = useCallback((text: string) => {
    setQuery(text);
    if (!text) setResult(NONE);
    send("", text);
  }, [send]);

  const move = useCallback((back: boolean) => {
    if (query) send("again", query, back);
  }, [query, send]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setResult(NONE);
    busRef.current?.dispatch("findbarclose", { source: null });
    buttonRef.current?.focus();
  }, [busRef, buttonRef]);

  return { open, asked, query, result, show, change, move, close };
}

export type Find = ReturnType<typeof useFind>;
