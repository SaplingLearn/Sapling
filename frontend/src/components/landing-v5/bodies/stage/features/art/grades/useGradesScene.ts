'use client';

/**
 * What the Grades recording's student does to the gradebook (./reel's acts),
 * and the state the gradebook's pieces are handed: the course as the server
 * sends it before and after the sync, the scores tried in the predictor, the
 * Midterms group the composition's press lit, and the pointer.
 *
 * Every step goes through the app's own pieces: the pointer's presses are
 * clicks on their own buttons (Sync Gradescope, the Midterms label), and the
 * drag is input on the predictor's own slider, so the gradebook changes
 * exactly as it does in the app. Only the network is the recording's: the
 * sync is a promise Gradescope's answer (`land`) settles, and the course it
 * then reads is the sample's (lib/landing/features/grades). Two touches are
 * the recording's own, for the eye: the grade counts up to its new value,
 * and Graded work takes the new row in when the page reaches it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { GradescopeRecording } from '@/components/Gradebook/CourseGradescope';
import type { HypotheticalScore } from '@/components/Gradebook/predictorRow';
import type { GradescopeSyncResult } from '@/lib/api/gradescope';
import { GRADES_AFTER, GRADES_BEFORE, GRADES_FINAL_TRY, GRADES_LINK, GRADES_NEW_ROW, GRADES_SYNCED_AT } from '@/lib/landing/features/grades';
import type { GradebookCourse } from '@/lib/types';
import { graded, letterFor } from './model';
import { POINTER_REST, type PointerState } from './Pointer';
import { ACT, DRAG_SECONDS } from './reel';

const BEFORE = graded(GRADES_BEFORE);
const AFTER = graded(GRADES_AFTER);
const SYNCED: GradescopeSyncResult = { inserted: 1, updated: 0, skipped: 0, failed: 0 };

/** How long the grade takes to count up to its new value, ms. */
const COUNT_MS = 750;
/** The slider's score before the drag: the row's own default, half marks. */
const FINAL_FROM = 50;

const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

/** Sets a React-controlled input's value as typing would, and tells React. */
function input(el: HTMLInputElement, value: number) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, String(value));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

const buttonNamed = (page: HTMLElement, name: string) =>
  [...page.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) ?? null;

function finalSlider(page: HTMLElement): HTMLInputElement | null {
  const sliders = page.querySelectorAll<HTMLInputElement>('[data-testid="gradebook-predictor"] input[type="range"]');
  return [...sliders].find((s) => s.parentElement?.parentElement?.textContent?.includes('Final exam')) ?? null;
}

/** Where on the page (page px, the page at its top) a point on screen is.
 *  The page's scroll is the recording's `--rec-y`, inherited by `wrap`. */
function pagePoint(wrap: HTMLElement, sx: number, sy: number) {
  const box = wrap.getBoundingClientRect();
  const zoom = wrap.offsetWidth > 0 ? box.width / wrap.offsetWidth : 1;
  const scrolled = parseFloat(getComputedStyle(wrap).getPropertyValue('--rec-y')) || 0;
  return { x: (sx - box.left) / zoom, y: (sy - box.top - scrolled) / zoom, zoom };
}

export interface GradesScene {
  course: GradebookCourse;
  /** Graded work's rows: the new one only once the page has reached it. */
  listed: GradebookCourse['assignments'];
  hypotheticals: Map<string, HypotheticalScore>;
  setHypothetical: (id: string, score: HypotheticalScore) => void;
  resetHypotheticals: () => void;
  highlighted: string | null;
  focus: (categoryId: string) => void;
  gradescope: GradescopeRecording;
  onSynced: () => void;
  pointer: PointerState;
  onAct: (name: string) => void;
  onRestart: () => void;
}

/** `wrapRef`: the recorded page's content (all of it is inside). */
export function useGradesScene(wrapRef: RefObject<HTMLDivElement | null>): GradesScene {
  const [course, setCourse] = useState(BEFORE);
  const [shown, setShown] = useState<number | null>(null);
  const [withheld, setWithheld] = useState(false);
  const [hypotheticals, setHypotheticals] = useState<Map<string, HypotheticalScore>>(new Map());
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [pointer, setPointer] = useState(POINTER_REST);
  // Gradescope's answer, waiting for `land`; and the running tweens.
  const answer = useRef<((r: GradescopeSyncResult) => void) | null>(null);
  const frames = useRef<number[]>([]);

  const stopTweens = useCallback(() => {
    frames.current.forEach((f) => cancelAnimationFrame(f));
    frames.current = [];
  }, []);
  useEffect(() => stopTweens, [stopTweens]);

  /** Runs `step` with its progress (0..1) each frame for `ms`. */
  const tween = useCallback((ms: number, step: (p: number) => void) => {
    const start = performance.now();
    const slot = frames.current.length;
    const frame = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      step(p);
      if (p < 1) frames.current[slot] = requestAnimationFrame(frame);
    };
    frames.current[slot] = requestAnimationFrame(frame);
  }, []);

  const gradescope = useMemo<GradescopeRecording>(
    () => ({
      link: GRADES_LINK,
      now: GRADES_SYNCED_AT,
      sync: () => new Promise((resolve) => (answer.current = resolve)),
    }),
    [],
  );

  // The screen's refresh after a sync: the course as the server now has
  // it, its grade counted up from the old one.
  const onSynced = useCallback(() => {
    setCourse(AFTER);
    setWithheld(true);
    const from = BEFORE.percent ?? 0;
    const to = AFTER.percent ?? 0;
    setShown(from);
    tween(COUNT_MS, (p) => setShown(p >= 1 ? null : from + (to - from) * easeOut(p)));
  }, [tween]);

  const aim = useCallback(
    (el: Element | null, at: { x: number; y: number }) => {
      const wrap = wrapRef.current;
      if (!el || !wrap) return;
      const r = el.getBoundingClientRect();
      const p = pagePoint(wrap, r.left + r.width * at.x, r.top + r.height * at.y);
      setPointer((now) => ({ ...now, ...p, glide: true }));
    },
    [wrapRef],
  );

  const press = useCallback((el: HTMLElement | null) => {
    setPointer((now) => ({ ...now, presses: now.presses + 1 }));
    el?.click();
  }, []);

  const drag = useCallback(() => {
    const wrap = wrapRef.current;
    const slider = wrap && finalSlider(wrap);
    if (!wrap || !slider) return;
    setPointer((now) => ({ ...now, down: true, glide: false, presses: now.presses + 1 }));
    const max = Number(slider.max) || 100;
    tween(DRAG_SECONDS * 1000, (p) => {
      const value = Math.round(FINAL_FROM + (GRADES_FINAL_TRY - FINAL_FROM) * easeInOut(p));
      input(slider, value);
      // The thumb's middle: the track less a thumb's width, plus half one.
      const r = slider.getBoundingClientRect();
      const thumb = r.height;
      const at = pagePoint(wrap, r.left + thumb / 2 + (r.width - thumb) * (value / max), r.top + r.height / 2);
      setPointer((now) => ({ ...now, ...at }));
    });
  }, [wrapRef, tween]);

  const onAct = useCallback(
    (name: string) => {
      const page = wrapRef.current;
      if (!page) return;
      const midterms = page.querySelector<HTMLElement>('button[title="Jump to Midterms assignments"]');
      switch (name) {
        case ACT.aimSync:
          return aim(buttonNamed(page, 'Sync Gradescope'), { x: 0.4, y: 0.6 });
        case ACT.sync:
          return press(buttonNamed(page, 'Sync Gradescope'));
        case ACT.land:
          answer.current?.(SYNCED);
          answer.current = null;
          return;
        case ACT.aimMidterms:
          return aim(midterms, { x: 0.45, y: 0.5 });
        case ACT.openMidterms:
          return press(midterms);
        case ACT.arrive:
          return setWithheld(false);
        case ACT.calm:
          return setHighlighted(null);
        case ACT.aimFinal: {
          const slider = finalSlider(page);
          const max = Number(slider?.max) || 100;
          return aim(slider, { x: FINAL_FROM / max, y: 0.5 });
        }
        case ACT.drag:
          return drag();
        case ACT.release:
          setPointer((now) => ({ ...now, down: false, glide: true, x: now.x + 60, y: now.y + 90 }));
          return;
      }
    },
    [wrapRef, aim, press, drag],
  );

  const onRestart = useCallback(() => {
    stopTweens();
    answer.current = null;
    setCourse(BEFORE);
    setShown(null);
    setWithheld(false);
    setHypotheticals(new Map());
    setHighlighted(null);
    setPointer(POINTER_REST);
  }, [stopTweens]);

  const shownCourse = useMemo(
    () => (shown === null ? course : { ...course, percent: shown, letter: letterFor(course.letter_scale, shown) }),
    [course, shown],
  );
  const listed = useMemo(
    () => (withheld ? course.assignments.filter((a) => a.id !== GRADES_NEW_ROW.id) : course.assignments),
    [course, withheld],
  );

  return {
    course: shownCourse,
    listed,
    hypotheticals,
    setHypothetical: useCallback((id: string, score: HypotheticalScore) => setHypotheticals((now) => new Map(now).set(id, score)), []),
    resetHypotheticals: useCallback(() => setHypotheticals(new Map()), []),
    highlighted,
    focus: setHighlighted,
    gradescope,
    onSynced,
    pointer,
    onAct,
    onRestart,
  };
}
