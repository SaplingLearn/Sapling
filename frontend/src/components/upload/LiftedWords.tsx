"use client";
/**
 * The words on their way from the page to the tree: a copy of the page's own
 * picture of them, cut out along the highlighter's edge, carried along an arc.
 */
import React from "react";

import { cn } from "@/lib/cn";
import { MOTION, cssBezier } from "@/lib/designTokens";
import { paperUnder } from "@/components/pdf/paper";
import pdfPage from "@/components/pdf/PdfPage.module.css";
import type { PageBox } from "@/lib/pdf/openPdf";
import { arcFrames, type Point } from "@/lib/upload/readingCamera";
import { FLY_MS } from "@/lib/upload/readingScript";

/** Words cut from two lines travel side by side, this far apart (px). */
const WORD_GAP = 6;

export interface Flight {
  id: number;
  /** The page's canvas, and where it stands in the scene (px). */
  source: HTMLCanvasElement;
  page: { x: number; y: number; width: number; height: number };
  boxes: PageBox[];
  /** The leaf, in the scene (px). */
  to: Point;
}

/** Each line's picture, and where it goes in one row. */
function layOut({ page, boxes }: Flight) {
  const height = Math.max(...boxes.map(b => b.h * page.height));
  let x = 0;
  const parts = boxes.map(box => {
    const width = box.w * page.width * (height / (box.h * page.height));
    const part = { box, x, width };
    x += width + WORD_GAP;
    return part;
  });
  return { parts, width: x - WORD_GAP, height };
}

export function LiftedWords({ flight }: { flight: Flight }) {
  const slip = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const { parts, width, height } = layOut(flight);
  const left = flight.page.x + flight.boxes[0].x * flight.page.width;
  const top = flight.page.y + flight.boxes[0].y * flight.page.height;

  React.useLayoutEffect(() => {
    const { source, boxes, page, to } = flight;
    const row = layOut(flight);
    const ctx = canvas.current?.getContext("2d");
    if (canvas.current && ctx) {
      const sharp = source.width / page.width;
      canvas.current.width = Math.ceil(row.width * sharp);
      canvas.current.height = Math.ceil(row.height * sharp);
      for (const { box, x, width: w } of row.parts) {
        ctx.drawImage(
          source,
          box.x * source.width, box.y * source.height, box.w * source.width, box.h * source.height,
          x * sharp, 0, w * sharp, row.height * sharp,
        );
      }
    }
    const from = {
      x: page.x + boxes[0].x * page.width + row.width / 2,
      y: page.y + boxes[0].y * page.height + row.height / 2,
    };
    const motion = slip.current?.animate?.(
      arcFrames({ x: to.x - from.x, y: to.y - from.y }),
      { duration: FLY_MS, easing: cssBezier(MOTION.ease.inOut), fill: "both" },
    );
    return () => motion?.cancel();
  }, [flight]);

  return (
    <div
      ref={slip}
      data-testid="reading-lifted-words"
      className="absolute isolate z-3 overflow-hidden rounded-xs bg-bg-panel shadow-md will-change-transform"
      style={{ left, top, width, height }}
    >
      <canvas ref={canvas} className="block size-full" />
      {parts.map(p => (
        <span
          key={p.x}
          ref={el => { if (el) el.dataset.paper = paperUnder(flight.source, p.box); }}
          className={cn("absolute inset-y-0", pdfPage.ink)}
          style={{ left: p.x, width: p.width }}
        />
      ))}
    </div>
  );
}
