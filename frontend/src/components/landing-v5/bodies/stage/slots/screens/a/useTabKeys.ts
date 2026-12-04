'use client';

/**
 * Keyboard for a tab list (WAI-ARIA tabs, automatic activation): one tab in
 * the tab order (the selected one), the arrow keys of the list's own
 * direction move to the previous or next tab and show its page, Home and End
 * go to the first and last. Focus follows the selection.
 */
import { useCallback, useRef, type KeyboardEvent } from 'react';

const KEYS = {
  vertical: { prev: 'ArrowUp', next: 'ArrowDown' },
  horizontal: { prev: 'ArrowLeft', next: 'ArrowRight' },
} as const;

export function useTabKeys(count: number, index: number, onPick: (i: number) => void, orientation: 'vertical' | 'horizontal') {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const k = KEYS[orientation];
      const to =
        e.key === k.prev ? (index - 1 + count) % count
        : e.key === k.next ? (index + 1) % count
        : e.key === 'Home' ? 0
        : e.key === 'End' ? count - 1
        : null;
      if (to === null) return;
      e.preventDefault();
      onPick(to);
      tabs.current[to]?.focus();
    },
    [count, index, onPick, orientation],
  );
  const tabRef = useCallback((i: number) => (el: HTMLButtonElement | null) => {
    tabs.current[i] = el;
  }, []);
  return { onKeyDown, tabRef };
}
