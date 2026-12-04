'use client';

/**
 * The desk (screens variant b, from 1024 px): six sheets lying where
 * layout.ts puts them, each the top of one app page at the page's own size
 * under a strip with the page's name, the calendar in front. They are dealt
 * from a stack once, as the desk comes into view (useAssemble).
 *
 * Hovering or focusing a sheet lifts it in place (translate and shadow, no
 * change of pile order, so it never covers another sheet's name); focus wins
 * over the pointer. A keyboard's focus ring is drawn above the whole desk
 * (RING), so no neighbour hides any of it.
 *
 * Each sheet is one picture with a name and a sentence (role img, in the
 * tab order); what is inside is inert and hidden. The pages mount the first
 * time the desk comes within a screen.
 */
import dynamic from 'next/dynamic';
import { useId, useRef, useState } from 'react';
import { useStage } from '@/components/landing-v5/kit';
import { cn } from '@/lib/cn';
import { FRONT, WINDOWS, windowById, type DeskWindow, type WindowId } from './layout';
import { POS, RING, RING_BOX, SHEET, SHEET_BODY, SHEET_FRONT, SHEET_LIFTED, Z } from './look';
import { SheetHead } from './SheetHead';
import { windowSummary } from './summaries';
import { useAssemble } from './useAssemble';

const Crop = dynamic(() => import('./crops').then((m) => m.Crop), { ssr: false, loading: () => null });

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
    <li ref={setRef} data-window={win.id} className={cn('absolute', POS[win.id], Z[win.id])}>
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

/** The keyboard's ring on the focused sheet's place, above every sheet. */
function Ring({ id }: { id: WindowId }) {
  return (
    <li aria-hidden data-ring={id} className={cn(RING_BOX, POS[id])} style={{ rotate: `${windowById(id).rest}deg` }}>
      <span className={RING} />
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
  const [hovered, setHovered] = useState<WindowId | null>(null);
  const [focused, setFocused] = useState<{ id: WindowId; ring: boolean } | null>(null);
  const lifted = focused?.id ?? hovered;
  const deal = useAssemble(deskRef, winsRef, active);
  const onFocusWin = (id: WindowId | null, el: HTMLElement) => {
    const ring = !!id && el.matches(':focus-visible');
    if (ring) deal(true);
    setFocused(id ? { id, ring } : null);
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
      {focused?.ring && <Ring id={focused.id} />}
    </ul>
  );
}
