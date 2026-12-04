'use client';

/**
 * The desk (screens variant b, from 1280 px): six sheets lying where
 * layout.ts puts them, each one app page at the page's own size under a
 * strip with the page's name, the calendar the largest. They are dealt from
 * a stack once, as the desk comes into view (useAssemble).
 *
 * The sheets are pictures: a pointer does nothing to them, so nothing
 * promises a click. A keyboard can reach each one (role img, in the tab
 * order, with a name and a sentence); the focused sheet is picked up:
 * above the desk, square, ringed, down to its page's natural stop. What is
 * inside is inert and hidden. The pages mount the first time the desk comes within a screen.
 */
import dynamic from 'next/dynamic';
import { useId, useRef, useState } from 'react';
import { useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { FRONT, WINDOWS, type DeskWindow, type WindowId } from './layout';
import { POS, RAISED, RAISED_BOX, ROT, SHEET, SHEET_BODY, SHEET_FRONT, Z } from './look';
import { SheetHead } from './SheetHead';
import { windowSummary } from './summaries';
import { useAssemble } from './useAssemble';

const Crop = dynamic(() => import('./crops').then((m) => m.Crop), { ssr: false, loading: () => null });

interface WindowProps {
  win: DeskWindow;
  store: number;
  mounted: boolean;
  raised: boolean;
  onFocusWin: (id: WindowId | null, el: HTMLElement) => void;
  setRef: (el: HTMLLIElement | null) => void;
}

function Window({ win, store, mounted, raised, onFocusWin, setRef }: WindowProps) {
  const summaryId = useId();
  return (
    <li ref={setRef} data-window={win.id} className={cn('absolute', POS[win.id], Z[win.id], raised && [RAISED, RAISED_BOX[win.id]])}>
      <div
        role="img"
        tabIndex={0}
        aria-label={win.label}
        aria-describedby={summaryId}
        onFocus={(e) => onFocusWin(win.id, e.currentTarget)}
        onBlur={(e) => onFocusWin(null, e.currentTarget)}
        className={cn(SHEET, win.id === FRONT && SHEET_FRONT, raised ? 'rotate-0' : ROT[win.id])}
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
  /** The deal plays (motion allowed). */
  active: boolean;
  /** The thread concept's mastery. */
  store: number;
  className?: string;
}

export function Desk({ active, store, className }: DeskProps) {
  const deskRef = useRef<HTMLUListElement>(null);
  const winsRef = useRef<(HTMLElement | null)[]>([]);
  const { seen } = useStage(deskRef);
  // The keyboard-focused sheet (a pointer's focus raises nothing).
  const [raised, setRaised] = useState<WindowId | null>(null);
  const deal = useAssemble(deskRef, winsRef, active);
  const onFocusWin = (id: WindowId | null, el: HTMLElement) => {
    const keyboard = !!id && el.matches(':focus-visible');
    if (keyboard) deal(true);
    setRaised(keyboard ? id : null);
  };

  return (
    <ul ref={deskRef} aria-label="Six pages of the app" className={cn('relative m-0 list-none p-0', className)}>
      {WINDOWS.map((win, i) => (
        <Window
          key={win.id}
          win={win}
          store={store}
          mounted={seen}
          raised={raised === win.id}
          onFocusWin={onFocusWin}
          setRef={(el) => {
            winsRef.current[i] = el;
          }}
        />
      ))}
    </ul>
  );
}
