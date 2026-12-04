'use client';

/**
 * Temporary comparison harness: the prototype skill's picker
 * (~/.claude/skills/prototype/PICKER.md), shared by every live comparison on
 * the landing page. The split hero flips its placements with it (at the
 * top), and the page flips the body below the hero with it (at the bottom).
 * Number keys and the arrow keys switch, R replays. `keys` says whether this
 * picker answers the keyboard now: two pickers can be on the page, and each
 * listens only while its part of the page is the one on screen, so the
 * number keys never move both. Delete with the comparisons.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import styles from './ProtoPicker.module.css';

export interface ProtoItem {
  key: string;
  /** The picker's label. */
  name: string;
  /** What the variant changes: the item's tooltip. */
  axis?: string;
}

export interface ProtoPickerProps {
  items: readonly ProtoItem[];
  index: number;
  onPick: (i: number) => void;
  /** Re-mounts the current variant; no replay button without it. */
  onReplay?: () => void;
  /** Bottom centre (the skill's default), the top when the work being
   *  judged holds the bottom centre, or inline in the page's flow (a
   *  section's own variants). */
  position?: 'top' | 'bottom' | 'inline';
  /** The nav's accessible name (default "Prototype variants"). */
  label?: string;
  /** Whether the keyboard drives this picker now (default true). */
  keys?: boolean;
}

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

/** The page's own controls keep their keys: the picker's shortcuts fire only
 *  when nothing on the page has focus, or focus is on the picker itself. */
const pageHasKey = (e: KeyboardEvent, own: HTMLElement | null) => {
  if (e.defaultPrevented) return true;
  const t = e.target;
  if (!(t instanceof Element) || t === document.body || t === document.documentElement) return false;
  return !own?.contains(t);
};

export function ProtoPicker({ items, index, onPick, onReplay, position = 'bottom', keys = true, label = 'Prototype variants' }: ProtoPickerProps) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const nav = useRef<HTMLElement | null>(null);
  const [box, setBox] = useState({ x: 0, w: 0 });
  const [ready, setReady] = useState(false);
  const n = items.length;

  useLayoutEffect(() => {
    const measure = () => {
      const el = buttons.current[index];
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
    if (!keys) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || pageHasKey(e, nav.current)) return;
      const num = Number.parseInt(e.key, 10);
      if (num >= 1 && num <= n) onPick(num - 1);
      else if (e.key === 'ArrowRight') onPick((index + 1) % n);
      else if (e.key === 'ArrowLeft') onPick((index - 1 + n) % n);
      else if ((e.key === 'r' || e.key === 'R') && onReplay) onReplay();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [keys, index, n, onPick, onReplay]);

  return (
    <nav ref={nav} className={styles.picker} data-position={position} data-ready={ready || undefined} aria-label={label}>
      <span className={styles.highlight} aria-hidden="true" style={{ width: box.w, transform: `translateX(${box.x}px)` }} />
      {items.map((item, i) => (
        <button
          key={item.key}
          ref={(el) => { buttons.current[i] = el; }}
          type="button"
          title={item.axis}
          className={styles.item}
          data-active={i === index || undefined}
          aria-current={i === index ? 'true' : undefined}
          onClick={() => onPick(i)}
        >
          {item.name}
        </button>
      ))}
      {onReplay && (
        <>
          <span className={styles.divider} aria-hidden="true" />
          <button type="button" className={cn(styles.item, styles.replay)} aria-label="Replay animation (R)" onClick={onReplay}>
            ↻
          </button>
        </>
      )}
    </nav>
  );
}
