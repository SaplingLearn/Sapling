'use client';

/**
 * The features, after the page has followed one concept round the loop: every
 * tool Sapling has, one card each, as a fanned deck under a row of tabs
 * (owner, 2026-12-09: a section called Features, built like StudyFetch's).
 *
 *   Features
 *   One place to study                    Upload your course materials once…
 *   ( Tutor | Quizzes | Flashcards | Study guides | Notes | … )
 *            ┌──────────────────────────────┐╲
 *    🐿      │ Tutor            ┌─────────┐ │ ╲╲
 *            │ It asks,         │ picture │ │  ╲╲╲   the next four cards,
 *            │ you answer       │         │ │   │││  fanned out behind
 *            │ [Join the beta]  └─────────┘ │  ╱╱╱
 *            └──────────────────────────────┘╱╱
 *
 * A tab brings its card to the front: the cards before it slide off the
 * window's left and rejoin the deck at the back (stack.ts, useStackMotion).
 * A card that shows behind the front one can be clicked to the front too.
 * The deck turns to its next card every few seconds while it is on screen,
 * always (owner, 2026-12-09: it switches on its own): picking a card only
 * starts the wait over from that card, and a pointer resting on the deck
 * does not hold it. It waits while the keyboard is in it, and WCAG 2.2.2
 * wants a way to stop anything that moves on its own, so a Pause / Play is
 * there for the keyboard, unseen until Tab reaches it (as the reel's is).
 *
 * The front card's picture plays its tool in use, a recording of the app's
 * own screen (FeatureArt, ./art), while the deck is on screen: the card is
 * marked `data-play`, and a card the deck turns away from starts over.
 *
 * Under 1024 px there is no fan: the tabs scroll sideways and the one card
 * stacks its words over its picture. Under reduced motion nothing moves:
 * the deck stands fanned and a tab swaps the front card in place.
 *
 * The tabs are a tablist (arrow keys, Home and End move and pick); each
 * card is its tab's panel, and the cards behind the front one are inert.
 */
import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui';
import { ENTER, useEntrance } from '@/components/landing-v5/kit/Entrance';
import { fitOneLine } from '@/components/landing-v5/kit/oneLine';
import { D2, LABEL, SENTENCE, WRAP } from '@/components/landing-v5/kit/typography';
import { useOnScreenMotion } from '@/components/landing-v5/kit/useOnScreenMotion';
import { cn } from '@/lib/cn';
import { POINT } from '../../../squirrel/poses/point';
import { Squirrel } from '../../../squirrel/Squirrel';
import { HALF_SEAMS } from '../seams';
import { FeatureArt } from './FeatureArt';
import { FEATURES, faceOf, panelId, tabId, wellOf, type Feature } from './features';
import { FAN_DROP, OVER_FLIGHT, restPose, slotOf, transformOf } from './stack';
import { useStackMotion } from './useStackMotion';

/** How long the deck rests on a card before it turns to the next (ms): its
 *  picture plays for about four seconds, then a moment to read it. */
export const TURN_EVERY_MS = 6500;

/** How much of the deck must show before it plays and turns. */
const IN_VIEW = 0.35;

const SQUIRREL = { point: POINT };
const COUNT = FEATURES.length;

const FOCUS = 'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]';

/** The card's size, on the stage: 900 by 480 on a wide window, smaller with
 *  the window down to the fan's narrowest. The stage keeps the fan's drop
 *  under the front card. */
const STAGE = [
  'relative mt-[clamp(24px,_4vh,_44px)]',
  '[--card-w:clamp(620px,_64vw,_900px)] [--card-h:clamp(410px,_35vw,_480px)]',
  'lg:h-[calc(var(--card-h)_+_var(--fan-drop))]',
].join(' ');

/** The strip's two ends, each solid until tabs are scrolled out past it.
 *  Only where the strip scrolls (under 1024 px): a wide window's tabs share
 *  the pill's width and nothing is masked. */
const STRIP_FADE =
  '[--fade-before:0px] [--fade-after:0px] max-lg:[mask-image:linear-gradient(to_right,transparent,black_var(--fade-before),black_calc(100%_-_var(--fade-after)),transparent)]';

function FeatureTabs({ active, onPick }: { active: number; onPick: (index: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // On a phone the strip scrolls sideways: the deck's own turn keeps the
  // current tab in it (the strip moves, never the page).
  useEffect(() => {
    const strip = list.current;
    const tab = strip?.querySelectorAll<HTMLElement>('[role="tab"]')[active];
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollTo?.({ left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' });
  }, [active]);
  // Which ends of the strip have tabs scrolled out past them (a phone,
  // where the eight tabs are wider than the window): those ends fade, so a
  // tab cut by the edge reads as more that way and not as a clipped word.
  const [more, setMore] = useState({ before: false, after: false });
  useEffect(() => {
    const strip = list.current;
    if (!strip) return;
    const read = () => {
      const before = strip.scrollLeft > 2;
      const after = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2;
      setMore((was) => (was.before === before && was.after === after ? was : { before, after }));
    };
    read();
    strip.addEventListener('scroll', read, { passive: true });
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    watch?.observe(strip);
    // The tabs too: when the page's face arrives after first paint they
    // change width inside a strip that keeps its own, and a tab newly cut
    // by the edge would wait for a scroll to get its fade.
    strip.querySelectorAll('[role="tab"]').forEach((tab) => watch?.observe(tab));
    return () => {
      strip.removeEventListener('scroll', read);
      watch?.disconnect();
    };
  }, []);
  const go = (index: number) => {
    const next = (index + COUNT) % COUNT;
    onPick(next);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowRight: active + 1, ArrowLeft: active - 1, Home: 0, End: COUNT - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };
  return (
    // The pill is the strip's frame; the strip scrolls inside it, so its
    // fading ends leave the pill's own edge whole.
    <div className="relative z-2 rounded-full border border-moss-200 bg-bg-panel">
      <div
        ref={list}
        role="tablist"
        aria-label="Features"
        onKeyDown={onKeyDown}
        className={cn(
          'flex gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          STRIP_FADE,
          more.before && '[--fade-before:32px]',
          more.after && '[--fade-after:32px]',
        )}
      >
        {FEATURES.map((feature, i) => {
          const on = i === active;
          return (
            <button
              key={feature.id}
              type="button"
              role="tab"
              id={tabId(feature.id)}
              aria-selected={on}
              aria-controls={panelId(feature.id)}
              tabIndex={on ? 0 : -1}
              onClick={() => onPick(i)}
              className={cn(
                'h-12 shrink-0 cursor-pointer whitespace-nowrap rounded-full border-0 px-5 text-base font-semibold lg:h-[52px] lg:min-w-0 lg:flex-1 lg:px-2 lg:text-lg',
                '[transition:background-color_var(--dur)_var(--ease-out),color_var(--dur)_var(--ease-out)]',
                on ? 'bg-moss-100 text-moss-900' : 'bg-transparent text-moss-700 hover:bg-moss-50 hover:text-moss-900',
                FOCUS,
              )}
            >
              {feature.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FeatureCard({
  feature,
  slot,
  playing,
  onPick,
  onBeta,
  ctaLabel,
}: {
  feature: Feature;
  slot: number;
  /** The deck is on screen and motion is allowed: the front card's picture plays. */
  playing: boolean;
  onPick: () => void;
  onBeta: () => void;
  ctaLabel?: string;
}) {
  const front = slot === 0;
  const pose = restPose(slot, COUNT);
  const style = {
    '--face': faceOf(feature.hue),
    '--well': wellOf(feature.hue),
    '--pose': transformOf(pose),
    '--seen': pose.opacity,
    '--z': pose.z,
  } as CSSProperties;
  return (
    <div
      id={panelId(feature.id)}
      role="tabpanel"
      aria-labelledby={tabId(feature.id)}
      aria-hidden={front ? undefined : true}
      data-card
      data-front={front || undefined}
      data-play={(front && playing) || undefined}
      data-testid={`landing-feature-${feature.id}`}
      onClick={front ? undefined : onPick}
      style={style}
      className={cn(
        'overflow-hidden rounded-xl bg-[var(--face)]',
        '[transition:box-shadow_var(--dur-slower)_var(--ease-out)]',
        'lg:absolute lg:left-1/2 lg:top-0 lg:z-[var(--z)] lg:h-[var(--card-h)] lg:w-[var(--card-w)] lg:origin-bottom lg:opacity-[var(--seen)] lg:[transform:var(--pose)] lg:will-change-transform',
        front ? 'shadow-lg' : 'shadow-md max-lg:hidden lg:cursor-pointer',
        pose.opacity === 0 && 'lg:pointer-events-none',
      )}
    >
      <div inert={!front || undefined} className="grid h-full lg:grid-cols-[9fr_11fr]">
        <div className="flex flex-col justify-between gap-8 p-[clamp(24px,_2.8vw,_40px)]">
          <div className="flex flex-col gap-3.5">
            <p className="m-0 text-base font-semibold text-moss-700">{feature.name}</p>
            <h3 className="m-0 text-balance font-display text-[length:clamp(1.75rem,_2.5vw,_2.5rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-moss-900">
              {feature.title}
            </h3>
            <p className="m-0 max-w-[36ch] text-pretty text-base leading-[1.55] text-moss-700 xl:text-lg">{feature.line}</p>
          </div>
          <div>
            <Button
              variant="primary"
              size="lg"
              onClick={onBeta}
              data-testid={`landing-feature-cta-${feature.id}`}
              className={cn('h-11 rounded-md px-6 text-base shadow-none active:scale-[0.97]', FOCUS)}
            >
              {ctaLabel ?? 'Join the beta'}
            </Button>
          </div>
        </div>
        <div
          role="img"
          aria-label={feature.picture}
          className="m-3 grid place-items-center overflow-hidden rounded-lg bg-[var(--well)] p-4 max-lg:mt-0 max-lg:py-6 lg:m-4 lg:ml-0 xl:p-6"
        >
          <div aria-hidden className="contents">
            <FeatureArt id={feature.id} playing={front && playing} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function StageFeatures({ onBeta, ctaLabel }: { onBeta: () => void; ctaLabel?: string }) {
  const copy = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  useEntrance(copy);
  const [active, setActive] = useState(0);
  // The deck turns on its own unless it is paused (the keyboard's button).
  const [turning, setTurning] = useState(true);
  // The keyboard is in the deck: it waits for it.
  const [held, setHeld] = useState(false);
  const moving = useOnScreenMotion(stage, IN_VIEW);
  useStackMotion(stage, active, COUNT);

  useEffect(() => {
    if (!turning || held || !moving) return;
    const next = window.setTimeout(() => setActive((a) => (a + 1) % COUNT), FEATURES[active].stay ?? TURN_EVERY_MS);
    return () => window.clearTimeout(next);
  }, [turning, held, moving, active]);

  // A pick starts the wait over from the picked card (the effect above
  // runs again on `active`); it never stops the deck.
  const pick = (index: number) => setActive(index);
  // Only the keyboard's focus holds the deck: a click leaves focus on its
  // tab too, and that must not stop it.
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (e.target.matches(':focus-visible')) setHeld(true);
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
  };

  return (
    <section id="features" aria-labelledby="features-title" className={cn('relative z-1', HALF_SEAMS)}>
      <div className={WRAP}>
        <header ref={copy} className={cn(ENTER.group, 'flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-12')}>
          <div className="flex min-w-0 flex-col gap-3">
            <p className={cn(LABEL, ENTER.label)}>Features</p>
            <h2 id="features-title" ref={fitOneLine} className={cn(D2, ENTER.statement)}>
              One place to study
            </h2>
          </div>
          <p className={cn(SENTENCE, ENTER.sentence, 'max-w-[36ch] shrink-0 lg:mb-1.5')}>
            Upload your course materials once and every tool works from them
          </p>
        </header>

        <div
          className="relative mt-[clamp(32px,_5vh,_56px)]"
          onFocus={onFocus}
          onBlur={onBlur}
        >
          <FeatureTabs active={active} onPick={pick} />
          <button
            type="button"
            onClick={() => setTurning((on) => !on)}
            aria-label={turning ? 'Pause the features' : 'Play the features'}
            data-testid="landing-features-pause"
            className={cn(
              'absolute right-0 top-full z-3 mt-2 grid size-10 place-items-center rounded-full border border-moss-200 bg-bg-panel/90 text-moss-900 shadow-sm backdrop-blur-sm',
              // Keyboard only: unseen and unclickable until Tab reaches it.
              'pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100',
              FOCUS,
            )}
          >
            {turning ? <Pause aria-hidden size={16} strokeWidth={2.2} /> : <Play aria-hidden size={16} strokeWidth={2.2} />}
          </button>

          <div ref={stage} style={{ '--fan-drop': `${FAN_DROP}px`, '--over': OVER_FLIGHT } as CSSProperties} className={STAGE} data-testid="landing-features-stack">
            {/* Beside the deck, its feet on the front card's foot line,
                pointing at it: a whole pose (the lean is cut flat at its
                hips, drawn to stand behind an edge, and read as severed out
                here). Above the cards, so one in flight passes behind it. */}
            <Squirrel
              pose="point"
              poses={SQUIRREL}
              testId="squirrel-features"
              className="absolute bottom-[var(--fan-drop)] left-0 z-[var(--over)] h-[clamp(112px,_11vw,_168px)] w-auto max-lg:hidden"
            />
            {FEATURES.map((feature, i) => (
              <FeatureCard
                key={feature.id}
                feature={feature}
                slot={slotOf(i, active, COUNT)}
                playing={moving}
                onPick={() => pick(i)}
                onBeta={onBeta}
                ctaLabel={ctaLabel}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
