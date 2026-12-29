"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";

import { imagePercent, type Size, type ZoomMode } from "@/lib/original/zoom";

/** An image's zoom: a fit follows the box, a percentage stays. */
export function useImageZoom(boxRef: RefObject<HTMLDivElement | null>) {
  const [natural, setNatural] = useState<Size | null>(null);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const [mode, setMode] = useState<ZoomMode>("width");

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setBox({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [boxRef]);

  const measure = useCallback((image: HTMLImageElement) => {
    setNatural({ width: image.naturalWidth, height: image.naturalHeight });
  }, []);

  const percent = natural ? imagePercent(mode, natural, box) : 100;
  return { natural, measure, zoom: { percent, mode, set: setMode } };
}
