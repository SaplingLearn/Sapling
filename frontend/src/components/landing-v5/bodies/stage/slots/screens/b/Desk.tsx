'use client';

/**
 * The desk (screens variant b, from 1024 px): six sheets lying where
 * layout.ts puts them, each the top of one app page at the page's own size
 * under a strip with the page's name, the calendar in front. The scroll
 * deals them from a stack (useAssemble); hovering or focusing one lifts it
 * to the top.
 *
 * Each sheet is one picture with a name and a sentence (role img, in the
 * tab order so a keyboard can lift it too); what is inside is inert and
 * hidden. A keyboard reaching a sheet while the desk is still a stack
 * finishes the deal first (`settle`), so focus never lands on a sheet that
 * is still moving. The pages mount the first time the desk comes within a
 * screen.
 */
import dynamic from 'next/dynamic';
import { useId, useRef, useState, type RefObject } from 'react';
import { useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { FRONT, WINDOWS, type DeskWindow, type WindowId } from './layout';
import { SHEET, SHEET_BODY, SHEET_FRONT, SHEET_LIFTED } from './look';
import { SheetHead } from './SheetHead';
import { windowSummary } from './summaries';
import { useAssemble } from './useAssemble';

const Crop = dynamic(() => import('./crops').then((m) => m.Crop), { ssr: false, loading: () => null });

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

interface WindowProps {
  win: DeskWindow;
  store: number;
  mounted: boolean;
  lifted: boolean;
  onHover: (id: WindowId | null) => void;
  onFocusWin: (id: WindowId | null, el: HTMLElement) => void;
  setRef: (el: HTMLLIElement | null) => void;
}

function Window({ win, store, mounted, lifted, onHover, onFocusWin, setRef }: WindowProps) {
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
        onFocus={(e) => onFocusWin(win.id, e.currentTarget)}
        onBlur={(e) => onFocusWin(null, e.currentTarget)}
        className={cn(SHEET, win.id === FRONT && SHEET_FRONT, lifted && SHEET_LIFTED)}
      >
        <span id={summaryId} hidden>
          {windowSummary(win.id, store)}
        </span>
        <SheetHead win={win} size="desk" />
        <div inert aria-hidden className={SHEET_BODY}>
          {mounted && <Crop id={win.id} store={store} />}
        </div>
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
  // The pointer's sheet wins over the focused one; either lifts.
  const [hovered, setHovered] = useState<WindowId | null>(null);
  const [focused, setFocused] = useState<WindowId | null>(null);
  const lifted = hovered ?? focused;
  const settle = useAssemble(trackRef, deskRef, winsRef, active);
  const onFocusWin = (id: WindowId | null, el: HTMLElement) => {
    if (id && el.matches(':focus-visible')) settle();
    setFocused(id);
  };

  return (
    <ul ref={deskRef} aria-label="Six pages of the app" className={cn('relative m-0 list-none p-0', className)}>
      {WINDOWS.map((win, i) => (
        <Window
          key={win.id}
          win={win}
          store={store}
          mounted={seen}
          lifted={lifted === win.id}
          onHover={setHovered}
          onFocusWin={onFocusWin}
          setRef={(el) => {
            winsRef.current[i] = el;
          }}
        />
      ))}
    </ul>
  );
}
