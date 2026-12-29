"use client";

import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

import { cn } from "@/lib/cn";

const WIDTH = 132;

/** Whether the element has come near the list's visible part yet. */
function useSeen(ref: React.RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) setSeen(true); },
      { root: el.closest("nav"), rootMargin: "300px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, seen]);
  return seen;
}

interface Props {
  doc: PDFDocumentProxy;
  number: number;
  current: boolean;
  onSelect: (page: number) => void;
}

export function Thumbnail({ doc, number, current, onSelect }: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const seen = useSeen(ref);
  // Height over width; A4 until the page says otherwise.
  const [ratio, setRatio] = useState(Math.SQRT2);

  useEffect(() => {
    if (!seen) return;
    let live = true;
    let task: RenderTask | null = null;
    doc.getPage(number).then((page) => {
      const canvas = canvasRef.current;
      if (!live || !canvas) return;
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (WIDTH / natural.width) * (window.devicePixelRatio || 1) });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      setRatio(natural.height / natural.width);
      task = page.render({ canvas, viewport });
      task.promise.catch(() => {}); // cancelled, or a page that will not draw
    }).catch(() => {});
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, number, seen]);

  return (
    <button
      ref={ref}
      type="button"
      data-testid={`original-pages-page-${number}`}
      aria-label={`Page ${number}`}
      aria-current={current ? "page" : undefined}
      onClick={() => onSelect(number)}
      className="shrink-0 flex flex-col items-center gap-1 p-1 border-0 bg-transparent cursor-pointer rounded-sm"
    >
      <span
        className={cn("block w-33 overflow-hidden bg-white outline-solid", current ? "outline-2 outline-brand-forest" : "outline-1 outline-border-strong")}
        style={{ aspectRatio: `1 / ${ratio}` }}
      >
        <canvas ref={canvasRef} className="block w-full h-full" aria-hidden="true" />
      </span>
      <span className={cn("text-sm tabular-nums", current ? "font-bold text-brand-forest" : "text-text-muted")}>{number}</span>
    </button>
  );
}
