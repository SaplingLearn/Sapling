'use client';

/**
 * One page as a picture: a real screenshot from public/gallery, drawn at its
 * crop's scale and offset so the pane shows the page area only (the shot's
 * own sidebar stays outside the pane). The wide crop from 640 px up, the
 * phone crop below. Tells the pane when it has arrived (loaded, or failed:
 * then its alt text stands in), so a page is never shown half decoded.
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { SHOT_H, SHOT_W, type Crop } from '@/lib/landing/slots/screens-a/pages';

/** A crop as the image's width and offsets, in CSS pixels. */
const px = (c: Crop) => ({ w: `${SHOT_W * c.scale}px`, x: `${-c.x * c.scale}px`, y: `${-c.y * c.scale}px` });

export interface ShotProps {
  src: string;
  alt: string;
  wide: Crop;
  phone: Crop;
  onReady: () => void;
}

export function Shot({ src, alt, wide, phone, onReady }: ShotProps) {
  const img = useRef<HTMLImageElement>(null);
  // A cached image can be complete before the load listener could hear it.
  useEffect(() => {
    if (img.current?.complete) onReady();
  }, [onReady]);
  const w = px(wide);
  const p = px(phone);
  return (
    <img
      ref={img}
      src={src}
      alt={alt}
      width={SHOT_W}
      height={SHOT_H}
      decoding="async"
      draggable={false}
      onLoad={onReady}
      onError={onReady}
      className="pointer-events-none absolute left-0 top-0 h-auto max-w-none select-none w-[var(--pw)] translate-x-[var(--px)] translate-y-[var(--py)] sm:w-[var(--ww)] sm:translate-x-[var(--wx)] sm:translate-y-[var(--wy)]"
      style={{ '--ww': w.w, '--wx': w.x, '--wy': w.y, '--pw': p.w, '--px': p.x, '--py': p.y } as CSSProperties}
    />
  );
}
