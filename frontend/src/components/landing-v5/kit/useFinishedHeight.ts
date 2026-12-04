'use client';

/**
 * The height a growing frame will reach, measured from an unseen copy of
 * its finished state that is in the page only while it is measured (kit/
 * TutorFrame: the whole transcript). Measured once per width of `boxRef`:
 * the copy (on `ghostRef`) is shown while `measuring`, its height is taken
 * once it has some and its fonts are in, and then it leaves the page, so
 * nothing in it can be reached by Tab or heard as live. The result is the
 * live content's `minHeight`.
 */
import { useEffect, useRef, useState } from 'react';

/** How long a copy may keep changing height (its fonts and maths landing)
 *  before the measure is taken as final. */
const SETTLE_MS = 1200;

export function useFinishedHeight<T extends HTMLElement>() {
  const boxRef = useRef<T>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [measured, setMeasured] = useState<{ w: number; h: number } | null>(null);
  const measuring = width > 0 && measured?.w !== width;

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      setWidth((was) => (was === w ? was : w));
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const ghost = ghostRef.current;
    if (!measuring || !ghost) return;
    let live = true;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let h = 0;
    const done = () => {
      if (live && h > 0) setMeasured({ w: width, h });
    };
    const ro = new ResizeObserver(() => {
      if (!ghost.offsetHeight) return;
      h = ghost.offsetHeight;
      clearTimeout(settle);
      settle = setTimeout(() => {
        if (document.fonts) void document.fonts.ready.then(done);
        else done();
      }, SETTLE_MS);
    });
    ro.observe(ghost);
    return () => {
      live = false;
      clearTimeout(settle);
      ro.disconnect();
    };
  }, [measuring, width]);

  return { boxRef, ghostRef, measuring, minHeight: measured?.h ?? null };
}
