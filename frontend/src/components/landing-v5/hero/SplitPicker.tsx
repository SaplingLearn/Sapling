'use client';

/**
 * Temporary: flips the split hero between its candidate placements
 * (splitPlacements.ts). The prototype skill's picker: number keys and the
 * arrow keys switch, R replays (the tree grows again). It sits at the top:
 * the hero's own design switch holds the bottom centre. Deleted with
 * splitPlacements.ts.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { SPLIT_PLACEMENTS } from './splitPlacements';
import styles from './SplitPicker.module.css';

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

export function SplitPicker({ index, onPick, onReplay }: { index: number; onPick: (i: number) => void; onReplay: () => void }) {
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const [box, setBox] = useState({ x: 0, w: 0 });
  const [ready, setReady] = useState(false);
  const n = SPLIT_PLACEMENTS.length;

  useLayoutEffect(() => {
    const measure = () => {
      const el = items.current[index];
      if (el) setBox({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [index]);

  // The slide is enabled only after first paint, so load doesn't animate.
  useEffect(() => {
    let b = 0;
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setReady(true)); });
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const num = Number.parseInt(e.key, 10);
      if (num >= 1 && num <= n) onPick(num - 1);
      else if (e.key === 'ArrowRight') onPick((index + 1) % n);
      else if (e.key === 'ArrowLeft') onPick((index - 1 + n) % n);
      else if (e.key === 'r' || e.key === 'R') onReplay();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, n, onPick, onReplay]);

  return (
    <nav className={styles.picker} data-position="top" data-ready={ready || undefined} aria-label="Prototype variants">
      <span className={styles.highlight} aria-hidden="true" style={{ width: box.w, transform: `translateX(${box.x}px)` }} />
      {SPLIT_PLACEMENTS.map((p, i) => (
        <button
          key={p.key}
          ref={(el) => { items.current[i] = el; }}
          type="button"
          title={p.axis}
          className={styles.item}
          data-active={i === index || undefined}
          aria-current={i === index ? 'true' : undefined}
          onClick={() => onPick(i)}
        >
          {p.name}
        </button>
      ))}
      <span className={styles.divider} aria-hidden="true" />
      <button type="button" className={cn(styles.item, styles.replay)} aria-label="Replay animation (R)" onClick={onReplay}>
        ↻
      </button>
    </nav>
  );
}
