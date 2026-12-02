'use client';

/**
 * The act between the hero and the product: a course's concepts as points in
 * space (lib/landing/engine/constellation). The stage pins while the reader
 * scrolls through four screens: a hundred strangers, the lines that join
 * them as you study, the colours mastery gives them, and the whole map,
 * named and theirs to turn. Then the page lets go, and the next section is
 * that same semester as the app draws it.
 *
 * The scroll only scrubs: nothing is hijacked, and scrolling back plays it
 * backwards. Under reduced motion there is no pinned run: one screen, the
 * finished picture, and the last line.
 */
import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '@/components/landing/anim';
import { Rotate3d } from 'lucide-react';
import { TIER_LABEL, type MasteryTier } from '@/lib/graph/nodeStyle';
import { XTIER } from '@/lib/landing/course';
import { CONSTELLATION_LABELS, type Constellation } from '@/lib/landing/engine/constellation/scene';
import { cn } from '@/lib/cn';
import { useNearby } from './motion';
import { WRAP } from './parts';

const TIERS: MasteryTier[] = ['mastered', 'learning', 'struggling', 'unexplored'];

/** What each screen says, and the stretch of the pinned scroll (0..1) it
 *  holds. The last is the scene's title card: centred, and larger. */
const BEATS = [
  { lead: 'A hundred names you don’t know', accent: 'yet.', line: 'Every concept in your course starts as a stranger.', from: -1, to: 0.14 },
  { lead: 'You study. They', accent: 'connect.', line: 'Every quiz, note and card draws a line.', from: 0.2, to: 0.4 },
  { lead: 'Mastery is the', accent: 'color.', line: null, from: 0.46, to: 0.68 },
  { lead: 'See what you', accent: 'know.', line: 'Your whole semester, one living map, updated as you learn.', from: 0.76, to: 2 },
];
const TITLE_CARD = BEATS.length - 1;
/** How much of the scroll a beat takes to fade in or out. */
const FADE = 0.07;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (from: number, to: number, v: number) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

export function ConstellationAct() {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Constellation | null>(null);
  const beats = useRef<(HTMLDivElement | null)[]>([]);
  const labels = useRef<(HTMLSpanElement | null)[]>([]);
  const near = useNearby(sectionRef, '80% 0px');

  // Where the reader is, written to the scene and to the three captions.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const still = prefersReducedMotion();
    let raf = 0;
    const measure = () => {
      raf = 0;
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight;
      const enter = still ? 1 : clamp01(1 - rect.top / vh);
      const through = still ? 1 : clamp01(-rect.top / Math.max(1, rect.height - vh));
      sceneRef.current?.set(enter, through);
      BEATS.forEach((beat, i) => {
        const el = beats.current[i];
        if (!el) return;
        const shown = smooth(beat.from, beat.from + FADE, through) * (1 - smooth(beat.to, beat.to + FADE, through)) * (i === 0 ? smooth(0.55, 0.95, enter) : 1);
        el.style.opacity = shown.toFixed(3);
        el.style.transform = `translateY(${((1 - shown) * 14).toFixed(1)}px)`;
        el.style.visibility = shown < 0.01 ? 'hidden' : 'visible';
      });
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    queue();
    return () => {
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      cancelAnimationFrame(raf);
    };
  }, []);

  // The scene itself: three.js is fetched when the reader nears the act.
  useEffect(() => {
    const stage = stageRef.current;
    if (!near || !stage) return;
    let cancelled = false;
    void import('@/lib/landing/engine/constellation/scene').then(({ mountConstellation }) => {
      if (cancelled) return;
      sceneRef.current = mountConstellation(stage, labels.current);
      // Hand it the reader's place at once, not at the next scroll.
      window.dispatchEvent(new Event('resize'));
    });
    return () => {
      cancelled = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [near]);

  return (
    <section
      ref={sectionRef}
      id="constellation"
      aria-label="How a course becomes a map"
      data-testid="landing-constellation"
      className="relative z-1 h-[340vh] motion-reduce:h-svh"
    >
      <div className="sticky top-0 h-svh overflow-hidden">
        <div ref={stageRef} aria-hidden className="absolute inset-0" />

        {/* The names the scene moves: course codes, then a few concepts. */}
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {CONSTELLATION_LABELS.map((label, i) => (
            <span
              key={label.text}
              ref={(el) => { labels.current[i] = el; }}
              className={cn(
                'absolute left-0 top-0 whitespace-nowrap opacity-0 [text-shadow:0_0_6px_var(--ld-page),_0_0_2px_var(--ld-page)] [will-change:transform,opacity]',
                // A phone's frame has room for the three course codes only.
                label.hub ? 'text-base font-semibold text-moss-900 sm:text-lg' : 'hidden text-base text-moss-700 sm:inline',
              )}
            >
              {label.text}
            </span>
          ))}
        </div>

        {/* The foot of the frame fades to the page's ground, so the words
            there are read on the ground and not across the picture. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[44%] [background:linear-gradient(0deg,_var(--ld-page)_0%,_var(--ld-page)_30%,_transparent_100%)]" />

        {/* The captions, at the foot of the frame, under the picture. */}
        <div className={cn(WRAP, 'pointer-events-none absolute inset-x-0 bottom-[clamp(28px,_6vh,_64px)]')}>
          <div className="relative h-[clamp(150px,_24vh,_230px)]">
            {BEATS.map((beat, i) => {
              const title = i === TITLE_CARD;
              return (
                <div
                  key={beat.accent}
                  ref={(el) => { beats.current[i] = el; }}
                  className={cn(
                    'absolute inset-x-0 bottom-0 flex flex-col opacity-0',
                    title ? 'items-center gap-4 text-center motion-reduce:opacity-100' : 'gap-3',
                  )}
                >
                  <h2
                    className={cn(
                      'm-0 font-display font-semibold tracking-[-0.02em] text-moss-900 text-balance',
                      title ? 'text-[length:clamp(2.6rem,_6.6vw,_6rem)] leading-[1]' : 'text-[length:clamp(1.9rem,_3.7vw,_3.4rem)] leading-[1.06]',
                    )}
                  >
                    {beat.lead} <em className="text-brand-forest">{beat.accent}</em>
                  </h2>
                  {beat.line ? (
                    <p className="m-0 text-[length:clamp(16px,_1.25vw,_19px)] leading-[1.5] text-moss-700">{beat.line}</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-[length:clamp(15px,_1.15vw,_17px)] text-moss-700">
                      {TIERS.map((t) => (
                        <li key={t} className="flex items-center gap-2">
                          <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: XTIER[t] }} />
                          {TIER_LABEL[t]}
                        </li>
                      ))}
                    </ul>
                  )}
                  {title && (
                    <p aria-hidden className="m-0 flex items-center gap-2 text-base text-brand-forest motion-reduce:hidden">
                      <Rotate3d className="h-4 w-4" strokeWidth={1.6} />
                      Drag to orbit
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
