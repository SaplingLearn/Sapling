'use client';

/**
 * Plays a feature card's recording (./reel) on its page, the way the study
 * guide's recording plays (ready/GuideRecording): while `playing` (its card
 * is at the front of a deck that is on screen) and the page is on screen
 * with motion allowed, each frame scrolls the page (one custom property,
 * `--rec-y`, read by RecordingWindow) and sets its opacity for the fades,
 * and each act runs once as its moment passes. Stopped, the page goes back
 * to its top and the take starts over: `take` changes, and the recording
 * keys its page on it so every piece is back at its first frame (and its
 * own state is reset in `onRestart`).
 *
 * It owns the window's and the page's refs: hand them to RecordingWindow.
 *
 * Under reduced motion it never runs: the page stands at its top, still.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useOnScreenMotion } from '@/components/landing-v5/kit/useOnScreenMotion';
import { FADE, glide, type Reel } from './reel';

/** Room left over a place the page scrolls to (px on screen). */
const AIR = 22;

interface Options {
  reel: Reel;
  /** Its card is at the front of a deck on screen. */
  playing: boolean;
  /** A shot's `call` act. */
  onAct?: (name: string) => void;
  /** A new take: put the recording's own state back to its first frame. */
  onRestart?: () => void;
}

export interface CardRecording {
  /** For RecordingWindow's `windowRef`. */
  windowRef: RefObject<HTMLDivElement | null>;
  /** For RecordingWindow's `pageRef`. */
  pageRef: RefObject<HTMLDivElement | null>;
  /** The take: key the recorded page on it. */
  take: number;
}

export function useCardRecording({ reel, playing, onAct, onRestart }: Options): CardRecording {
  const win = useRef<HTMLDivElement | null>(null);
  const page = useRef<HTMLDivElement | null>(null);
  const [take, setTake] = useState(0);
  // Looked at afresh each time its card comes to the front.
  const onScreen = useOnScreenMotion(win, 0, playing);
  const running = playing && onScreen;
  // The latest handlers, without restarting the loop when they change.
  const acts = useRef(onAct);
  const restarts = useRef(onRestart);
  useEffect(() => {
    acts.current = onAct;
    restarts.current = onRestart;
  });

  useEffect(() => {
    const el = win.current;
    const content = page.current;
    if (!running || !el || !content) return;
    const { shots } = reel;
    let raf = 0;
    let last = performance.now();
    let t = FADE;
    let targets: number[] = [];
    let done = new Set<string>();
    // The shot the last frame was on: a long frame can step past the end of
    // a hold, and the acts it skipped still run, in order, before the next.
    let seen = 0;
    const write = (y: number, fade: number) => {
      content.style.setProperty('--rec-y', y.toFixed(1));
      content.style.opacity = fade >= 1 ? '' : fade.toFixed(3);
    };
    const restart = (at: number) => {
      t = at;
      targets = [];
      done = new Set();
      seen = 0;
      restarts.current?.();
      setTake((k) => k + 1);
    };
    // Where shot `i` scrolls to, read when it starts to move (after the acts
    // before it have grown the page). The page's own scale is in the box.
    const targetOf = (i: number): number => {
      if (i <= 0) return 0;
      if (targets[i] !== undefined) return targets[i];
      const to = shots[i].to;
      const at = to ? content.querySelector(to) : null;
      const box = content.getBoundingClientRect();
      const most = Math.max(0, box.height - el.clientHeight);
      targets[i] = at ? Math.min(most, Math.max(0, at.getBoundingClientRect().top - box.top - AIR)) : targetOf(i - 1);
      return targets[i];
    };
    const act = (i: number, into: number) => {
      (shots[i].acts ?? []).forEach((a, j) => {
        const key = `${i}:${j}`;
        if (a.at > into || done.has(key)) return;
        done.add(key);
        if (a.click) content.querySelector<HTMLElement>(`[data-testid="${a.click}"]`)?.click();
        if (a.call) acts.current?.(a.call);
      });
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      if (t >= reel.length) restart(t - reel.length);
      const r = reel.at(t);
      const from = targetOf(r.shot - 1);
      const to = targetOf(r.shot);
      const y = r.moving < 0 ? to : from + (to - from) * glide(r.moving, to - from, shots[r.shot].move);
      write(r.fade < 1 && r.shot === 0 ? 0 : y, r.fade);
      for (; seen < r.shot; seen++) act(seen, Infinity);
      if (r.into >= 0) act(r.shot, r.into);
    };
    write(0, 1);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      write(0, 1);
      restart(FADE);
    };
  }, [running, reel]);

  return { windowRef: win, pageRef: page, take };
}
