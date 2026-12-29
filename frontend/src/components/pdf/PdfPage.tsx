"use client";
/**
 * One page of a PDF, drawn on a canvas, with a highlighter over any words
 * named in `boxes` (`lib/pdf/openPdf` finds them).
 *
 * The page keeps its last picture until the next one is whole, so a new width
 * never flashes white. A page that will not draw stays an empty sheet of its
 * own size; `onDrawn` and `data-state` say how it went.
 */
import React from "react";

import { cn } from "@/lib/cn";
import type { PageBox, PdfPages } from "@/lib/pdf/openPdf";

import { paperUnder } from "./paper";
import styles from "./PdfPage.module.css";

/** US Letter, until the page has said its own size. */
const FALLBACK_SIZE = { width: 612, height: 792 };
/** The highlighter reaches a little past the words, in page fractions of a line's height. */
const OVERHANG = 0.12;

export interface PdfPageProps {
  pdf: PdfPages;
  /** From 1. */
  page: number;
  /** In CSS pixels. */
  width: number;
  boxes?: PageBox[];
  /** What a screen reader calls the page. Without one the page is decoration. */
  label?: string;
  className?: string;
  /** The page is on the canvas, or (`false`) never will be. */
  onDrawn?: (ok: boolean) => void;
}

export function PdfPage({ pdf, page, width, boxes, label, className, onDrawn }: PdfPageProps) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [size, setSize] = React.useState(FALLBACK_SIZE);
  const [state, setState] = React.useState<"drawing" | "drawn" | "failed">("drawing");
  const told = React.useRef(onDrawn);
  React.useEffect(() => { told.current = onDrawn; });

  React.useEffect(() => {
    const ac = new AbortController();
    const settle = (ok: boolean) => {
      if (ac.signal.aborted) return;
      setState(ok ? "drawn" : "failed");
      told.current?.(ok);
    };
    void (async () => {
      try {
        const own = await pdf.pageSize(page);
        if (ac.signal.aborted || !canvas.current) return;
        setSize(own);
        await pdf.render(page, canvas.current, width, ac.signal);
        settle(true);
      } catch {
        settle(false);
      }
    })();
    return () => ac.abort();
  }, [pdf, page, width]);

  return (
    <div
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-state={state}
      data-page={page}
      className={cn("relative isolate overflow-hidden bg-bg-panel", className)}
      style={{ width, height: (width * size.height) / size.width }}
    >
      <canvas ref={canvas} className="block size-full" />
      {boxes?.map((b, i) => {
        const over = b.h * OVERHANG;
        const overX = (over * size.height) / size.width;
        return (
          <span
            key={`${b.x}-${b.y}-${i}`}
            data-testid="pdf-page-mark"
            ref={el => { if (el) el.dataset.paper = paperUnder(canvas.current, b); }}
            className={cn(styles.mark, styles.ink)}
            style={{
              left: `${(b.x - overX) * 100}%`,
              top: `${(b.y - over) * 100}%`,
              width: `${(b.w + 2 * overX) * 100}%`,
              height: `${(b.h + 2 * over) * 100}%`,
              "--mark-delay": `calc(var(--dur) * ${i})`,
            } as React.CSSProperties}
          />
        );
      })}
    </div>
  );
}
