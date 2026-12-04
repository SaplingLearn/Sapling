'use client';

/**
 * The desk (screens variant b, from 1024 px): six windows lying where
 * layout.ts puts them, each a crop of one page at the page's own size, the
 * calendar in front. The scroll deals them from a stack (useAssemble);
 * hovering or focusing one lifts it to the top with its label, and the
 * front window wears its label while nothing else is lifted.
 *
 * Each window is one picture with a name and a sentence (role img, in the
 * tab order so a keyboard can lift it too); what is inside is inert and
 * hidden. The crops mount the first time the desk comes within a screen.
 */
import dynamic from 'next/dynamic';
import { useId, useRef, useState, type RefObject } from 'react';
import { useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { FRONT, WINDOWS, type DeskWindow, type WindowId } from './layout';
import { LABEL_TAB, LABEL_OFF, LABEL_ON, SHEET, SHEET_FRONT, SHEET_LIFTED } from './look';
import { windowSummary } from './summaries';
import { useAssemble } from './useAssemble';

const Crop = dynamic(() => import('./crops').then((m) => m.Crop), { ssr: false, loading: () => null });

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

interface WindowProps {
  win: DeskWindow;
  store: number;
  mounted: boolean;
  lifted: boolean;
  labelled: boolean;
  onHover: (id: WindowId | null) => void;
  onFocusWin: (id: WindowId | null) => void;
  setRef: (el: HTMLLIElement | null) => void;
}

function Window({ win, store, mounted, lifted, labelled, onHover, onFocusWin, setRef }: WindowProps) {
  const summaryId = useId();
  return (
    <li
      ref={setRef}
      data-window={win.id}
      className="absolute"
      style={{ left: pct(win.rect.x), top: pct(win.rect.y), width: pct(win.rect.w), height: pct(win.rect.h), zIndex: lifted ? 30 : win.z }}
    >
      <div
        role="img"
        tabIndex={0}
        aria-label={win.label}
        aria-describedby={summaryId}
        onPointerEnter={() => onHover(win.id)}
        onPointerLeave={() => onHover(null)}
        onFocus={() => onFocusWin(win.id)}
        onBlur={() => onFocusWin(null)}
        className={cn(SHEET, labelled && SHEET_FRONT, lifted && SHEET_LIFTED)}
      >
        <span id={summaryId} hidden>
          {windowSummary(win.id, store)}
        </span>
        <div inert aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]">
          {mounted && <Crop id={win.id} store={store} />}
        </div>
        <span aria-hidden className={cn(LABEL_TAB, labelled ? LABEL_ON : LABEL_OFF)}>
          {win.label}
        </span>
      </div>
    </li>
  );
}

export interface DeskProps {
  /** The pinned track the scroll is measured on. */
  trackRef: RefObject<HTMLElement | null>;
  /** The deal plays (a window that pins, motion allowed). */
  active: boolean;
  /** The thread concept's mastery. */
  store: number;
  className?: string;
}

export function Desk({ trackRef, active, store, className }: DeskProps) {
  const deskRef = useRef<HTMLUListElement>(null);
  const winsRef = useRef<(HTMLElement | null)[]>([]);
  const { seen } = useStage(deskRef);
  // The pointer's window wins over the focused one; either lifts.
  const [hovered, setHovered] = useState<WindowId | null>(null);
  const [focused, setFocused] = useState<WindowId | null>(null);
  const lifted = hovered ?? focused;
  useAssemble(trackRef, deskRef, winsRef, active);

  return (
    <ul ref={deskRef} data-deal={active ? 'on' : 'off'} aria-label="Six pages of the app" className={cn('group/desk relative m-0 list-none p-0', className)}>
      {WINDOWS.map((win, i) => (
        <Window
          key={win.id}
          win={win}
          store={store}
          mounted={seen}
          lifted={lifted === win.id}
          labelled={lifted === win.id || (lifted === null && win.id === FRONT)}
          onHover={setHovered}
          onFocusWin={setFocused}
          setRef={(el) => {
            winsRef.current[i] = el;
          }}
        />
      ))}
    </ul>
  );
}
