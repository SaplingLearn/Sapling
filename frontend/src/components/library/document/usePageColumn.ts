"use client";
import React from "react";

import type { PdfPages } from "@/lib/pdf/openPdf";
import { zoomedWidth, type ZoomMode } from "@/lib/original/zoom";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

import { layoutPages, pageAt, pageRead, pagesNear, type PageLayout, type PageShape } from "./pageLayout";

/** Further than this many screens away, a jump lands at once. */
const SMOOTH_SCREENS = 2;

/**
 * The pages' shapes. Page one stands in for the rest until all are known, so
 * a deck, where every page is alike, never moves.
 */
export function usePageShapes(pdf: PdfPages): PageShape[] | null {
  const [shapes, setShapes] = React.useState<PageShape[] | null>(null);
  React.useEffect(() => {
    let live = true;
    void (async () => {
      const first = await pdf.pageSize(1);
      if (!live) return;
      setShapes(Array.from({ length: pdf.pageCount }, () => first));
      const all = await Promise.all(
        Array.from({ length: pdf.pageCount }, (_, i) => pdf.pageSize(i + 1).catch(() => first)),
      );
      if (live) setShapes(all);
    })().catch(() => {});
    return () => { live = false; };
  }, [pdf]);
  return shapes;
}

export interface PageColumn {
  scroller: React.RefObject<HTMLDivElement | null>;
  onScroll: () => void;
  layout: PageLayout;
  /** The drawing width of a page, in CSS pixels. */
  width: number;
  /** The first and last page to draw. */
  near: [number, number];
  /** The page being read. */
  page: number;
  /** Brings a page in, or the part of it `at` (0..1) down from its top, and
   *  `across` it when the page is wider than the screen. */
  goTo: (page: number, at?: number, across?: number) => void;
}

interface View { top: number; height: number; width: number }

/** One scrolling column of pages: what to draw, where it is, how to move. */
export function usePageColumn(
  shapes: PageShape[],
  { gap, inset, maxWidth, zoom = "width" }: { gap: number; inset: number; maxWidth: number; zoom?: ZoomMode },
): PageColumn {
  const scroller = React.useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const [view, setView] = React.useState<View>({ top: 0, height: 0, width: 0 });
  // Where the last jump landed: near the end several pages share one scroll
  // position, and the one asked for is the one being read.
  const [jump, setJump] = React.useState<{ page: number; top: number } | null>(null);

  const measure = React.useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setView(v => (v.top === el.scrollTop && v.height === el.clientHeight && v.width === el.clientWidth
      ? v : { top: el.scrollTop, height: el.clientHeight, width: el.clientWidth }));
  }, []);

  React.useLayoutEffect(() => {
    measure();
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const fit = Math.min(maxWidth, Math.max(1, (view.width || maxWidth) - 2 * inset));
  const width = zoomedWidth(zoom, shapes[0], fit, view.height - 2 * inset);
  const layout = React.useMemo(() => layoutPages(shapes, width, gap), [shapes, width, gap]);

  // A new width resizes every page: keep the student on the one they were on.
  const placed = React.useRef({ layout, page: 1, into: 0, middle: 0.5 });
  React.useLayoutEffect(() => {
    const el = scroller.current;
    const was = placed.current;
    if (!el || was.layout === layout) return;
    const i = was.page - 1;
    el.scrollTop = layout.tops[i] + was.into * layout.heights[i];
    el.scrollLeft = was.middle * el.scrollWidth - el.clientWidth / 2;
    placed.current = { ...was, layout };
  }, [layout]);

  const onScroll = React.useCallback(() => {
    const el = scroller.current;
    if (el) {
      const page = pageAt(layout, el.scrollTop);
      placed.current = {
        layout, page, into: (el.scrollTop - layout.tops[page - 1]) / layout.heights[page - 1],
        middle: (el.scrollLeft + el.clientWidth / 2) / (el.scrollWidth || 1),
      };
    }
    measure();
  }, [layout, measure]);

  const goTo = React.useCallback((page: number, at = 0, across?: number) => {
    const el = scroller.current;
    if (!el) return;
    const i = Math.min(shapes.length, Math.max(1, page)) - 1;
    const height = layout.heights[i];
    // A page that fits is shown whole; a taller one is brought to the words.
    const down = height > el.clientHeight ? Math.max(0, at * height - el.clientHeight / 3) : 0;
    const end = Math.max(0, el.scrollHeight - el.clientHeight);
    const top = Math.min(end, Math.round(layout.tops[i] + down));
    const near = Math.abs(top - el.scrollTop) < SMOOTH_SCREENS * el.clientHeight;
    setJump({ page: i + 1, top });
    const wide = across !== undefined && el.scrollWidth > el.clientWidth;
    const left = wide ? { left: Math.max(0, inset + across * width - el.clientWidth / 2) } : {};
    el.scrollTo?.({ top, ...left, behavior: near && !reduced ? "smooth" : "auto" });
  }, [shapes.length, layout, reduced, inset, width]);

  const atEnd = view.top > 0 && view.top + view.height >= layout.total + 2 * inset - 1;
  const scrolledTo = atEnd ? shapes.length : pageRead(layout, view.top);
  return {
    scroller, onScroll, layout, width, goTo,
    near: pagesNear(layout, view.top, view.height),
    page: jump && Math.abs(jump.top - view.top) <= 1 ? jump.page : scrolledTo,
  };
}
