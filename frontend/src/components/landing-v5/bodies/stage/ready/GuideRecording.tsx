'use client';

/**
 * The Exam 2 guide in the app's own reader (components/studyGuide/reader:
 * the header's title, countdown chip and "How this guide spends its space"
 * bar, then each section with its blocks), played like a screen recording
 * of a student using it (./reel): the page scrolls to the weakest section,
 * a worked example's steps come up one by one, a check question is
 * answered, and the page goes on down to the mastered one-liner, then
 * fades and starts again.
 *
 * It is the morph's last picture (Pinned): the map's nodes land on the
 * space bar's segments, and the rest of the page comes in around them. The
 * painter says when it may play, on the root: `data-rec` "on" plays, "hold"
 * waits, "off" goes back to the top; and `--rec-on` scales the scroll, so
 * a page scrolled back up meets the bar where the nodes left it. The still
 * form plays it whenever it is on screen (`always`).
 *
 * Pared down from the reader's page (owner, 2026-12-08: "simplify, not too
 * much"): the title is the exam's name, the one chip its countdown, each
 * section is named by its concept, and the deck, the other chips, the
 * menu, the takeaways and each block's Regenerate are left out. Every word
 * is the reader's own.
 *
 * Nothing in it can be reached or clicked (inert): it is a picture, named
 * as one. It plays only while on screen, and not at all under reduced
 * motion (the page's top stands still). Each frame writes one custom
 * property and an opacity; the reader re-renders only for an act.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { SpacePanel } from '@/components/studyGuide/reader/GuideHeader';
import { ReaderProvider, type Reader } from '@/components/studyGuide/reader/ReaderContext';
import s from '@/components/studyGuide/reader/reader.module.css';
import { daysLeftLabel, daysUntil } from '@/components/studyGuide/reader/readerModel';
import { SectionView } from '@/components/studyGuide/reader/SectionView';
import { Chip } from '@/components/ui';
import { STAGE_GUIDE_READ_ON } from '@/lib/landing/bodies/stage/guide';
import type { CheckAnswer, GuideDetail } from '@/lib/studyGuide/types';
import { cn } from '@/lib/cn';
import { ONE_PALETTE } from './GuideLayer';
import { FADE, REEL_LENGTH, SHOTS, glide, reelAt } from './reel';

const still = () => {};

/** The reader as the guide screen hands it to every piece: read mode, a
 *  ready guide, nothing being written. */
const readerOf = (guide: GuideDetail): Reader => ({
  userId: 'sample-student',
  guide,
  mode: 'read',
  generating: false,
  rewriting: null,
  update: still,
  regenerateBlock: still,
  askTutor: async () => {},
  tutorBusy: false,
});

/** Room left over a place the page scrolls to (px on screen). */
const AIR = 22;

/** The window: the page scrolls under soft top and bottom edges. */
const WINDOW = cn(
  'relative overflow-hidden [--rec-on:1]',
  '[mask-image:linear-gradient(to_bottom,transparent,black_14px,black_calc(100%_-_44px),transparent)]',
);
/** The page, moved by the reel (and scaled by the painter's --rec-on); no
 *  block's Regenerate. */
const PAGE = '[translate:0_calc(var(--rec-y,0)_*_var(--rec-on,1)_*_-1px)] [&_[data-testid^=guide-block-regenerate]]:hidden [interpolate-size:allow-keywords]';

/** A worked example's step opens out as it is shown, from no height, so the
 *  button under it slides down instead of jumping (the reader's own step
 *  appears at once). Where a browser cannot animate to the step's own
 *  height, it fades in at full height. No minimum height: a step is a
 *  column's flex item, which would otherwise keep its content's height. */
const STEPS =
  '[&_[data-testid^=guide-block-]:has([data-testid^=guide-step-])_li]:overflow-clip [&_[data-testid^=guide-block-]:has([data-testid^=guide-step-])_li]:min-h-0 [&_[data-testid^=guide-block-]:has([data-testid^=guide-step-])_li]:[transition:height_380ms_var(--ease-out),padding_380ms_var(--ease-out),opacity_300ms_var(--ease-out)] [&_[data-testid^=guide-block-]:has([data-testid^=guide-step-])_li]:starting:h-0 [&_[data-testid^=guide-block-]:has([data-testid^=guide-step-])_li]:starting:py-0 [&_[data-testid^=guide-block-]:has([data-testid^=guide-step-])_li]:starting:opacity-0';

/** A check's result rises in as the answer lands. */
const RESULT =
  '[&_[data-testid^=guide-check-result-]]:[transition:opacity_320ms_var(--ease-out),translate_320ms_var(--ease-out)] [&_[data-testid^=guide-check-result-]]:starting:opacity-0 [&_[data-testid^=guide-check-result-]]:starting:translate-y-1';

export const RECORDING_LABEL =
  'A recording of the Exam 2 study guide in Sapling: the most room for Eigenvalues, a worked example played step by step, and a check question answered.';

interface RecordingProps {
  guide: GuideDetail;
  /** Play whenever on screen (the still form), not when the painter says. */
  always?: boolean;
  /** Hands the window to the painter (its `page`). */
  rootRef?: (el: HTMLDivElement | null) => void;
  /** The window's place and size. */
  className?: string;
  /** The page's scale in the window (a `zoom` class). */
  scale: string;
  style?: CSSProperties;
}

function useRunning(root: React.RefObject<HTMLDivElement | null>) {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let seen = false;
    const decide = () => setRunning(seen && !reduce.matches);
    const io = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      decide();
    });
    io.observe(el);
    reduce.addEventListener('change', decide);
    return () => {
      io.disconnect();
      reduce.removeEventListener('change', decide);
    };
  }, [root]);
  return running;
}

export function GuideRecording({ guide, always = false, rootRef, className, scale, style }: RecordingProps) {
  const root = useRef<HTMLDivElement | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const [answers, setAnswers] = useState<Record<string, CheckAnswer>>({});
  // A new take remounts the page: its worked example starts unrevealed.
  const [take, setTake] = useState(0);
  const running = useRunning(root);
  // Each section named by its concept ("Eigenvalues"), in its heading and
  // in the bar's key.
  const shown = useMemo(
    () => ({ ...guide, answers, content: { ...guide.content, sections: guide.content.sections.map((x) => ({ ...x, title: x.concept ?? x.title })) } }),
    [guide, answers],
  );
  const days = daysUntil(shown.due_date, STAGE_GUIDE_READ_ON);
  const reader = useMemo(() => readerOf(shown), [shown]);

  useEffect(() => {
    const el = root.current;
    const content = page.current;
    if (!running || !el || !content) return;
    let raf = 0;
    let last = performance.now();
    let t = FADE;
    let playing = false;
    let targets: number[] = [];
    let done = new Set<string>();
    const write = (y: number, fade: number) => {
      content.style.setProperty('--rec-y', y.toFixed(1));
      content.style.opacity = fade >= 1 ? '' : fade.toFixed(3);
    };
    const restart = (at: number) => {
      t = at;
      targets = [];
      done = new Set();
      setAnswers({});
      setTake((k) => k + 1);
    };
    // Where shot `i` scrolls to, read when it starts to move (after the
    // acts before it have grown the page).
    const targetOf = (i: number): number => {
      if (i <= 0) return 0;
      if (targets[i] !== undefined) return targets[i];
      const to = SHOTS[i].to;
      const at = to ? content.querySelector(to) : null;
      const box = content.getBoundingClientRect();
      const most = Math.max(0, box.height - el.clientHeight);
      targets[i] = at ? Math.min(most, Math.max(0, at.getBoundingClientRect().top - box.top - AIR)) : targetOf(i - 1);
      return targets[i];
    };
    const act = (i: number, into: number) => {
      (SHOTS[i].acts ?? []).forEach((a, j) => {
        const key = `${i}:${j}`;
        if (a.at > into || done.has(key)) return;
        done.add(key);
        if (a.click) content.querySelector<HTMLElement>(`[data-testid="${a.click}"]`)?.click();
        const answer = a.answer;
        if (answer) setAnswers((now) => ({ ...now, [answer.block]: { option_id: answer.option, correct: answer.correct } }));
      });
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const state = always ? 'on' : (el.dataset.rec ?? 'off');
      if (state === 'off') {
        if (playing) {
          playing = false;
          restart(FADE);
          write(0, 1);
        }
        return;
      }
      if (state === 'hold') return;
      playing = true;
      t += dt;
      if (t >= REEL_LENGTH) restart(t - REEL_LENGTH);
      const r = reelAt(t);
      const from = targetOf(r.shot - 1);
      const to = targetOf(r.shot);
      const y = r.moving < 0 ? to : from + (to - from) * glide(r.moving, to - from, SHOTS[r.shot].move);
      write(r.fade < 1 && r.shot === 0 ? 0 : y, r.fade);
      if (r.into >= 0) act(r.shot, r.into);
    };
    write(0, 1);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      write(0, 1);
      if (playing) restart(FADE);
    };
  }, [running, always]);

  const setRoot = useCallback(
    (el: HTMLDivElement | null) => {
      root.current = el;
      rootRef?.(el);
    },
    [rootRef],
  );

  return (
    <div ref={setRoot} role="img" aria-label={RECORDING_LABEL} data-rec={always ? 'on' : 'off'} className={cn(WINDOW, className)} style={{ ...ONE_PALETTE, ...style }}>
      <div ref={page} inert className={cn(PAGE, STEPS, RESULT)}>
        <div className={scale}>
          <ReaderProvider value={reader}>
            <div key={take} className={cn(s.shell, 'max-w-none pb-16')}>
              <article className={cn(s.article, 'basis-auto')}>
                {/* No rule under it: the first section's own rule follows. */}
                <header className={cn(s.header, 'border-b-0 pb-0')}>
                  <h2 className={cn('h-serif', s.title)}>{shown.scope_label}</h2>
                  {days !== null && (
                    <div className={s.chips}>
                      <Chip variant="err">{daysLeftLabel(days)}</Chip>
                    </div>
                  )}
                  <SpacePanel guide={shown} />
                </header>
                {shown.content.sections.map((section, i) => (
                  <SectionView key={section.id} section={section} index={i} phase="written" read={false} onToggleRead={still} onRetry={still} />
                ))}
              </article>
            </div>
          </ReaderProvider>
        </div>
      </div>
    </div>
  );
}
