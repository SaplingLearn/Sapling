'use client';

/**
 * The pieces every hero layout is built from: the section with its colour
 * wash, the wordmark, the tagline, the CTA, the bottom fade and the drag
 * hint. Each piece carries its own entrance (it rises once the intro
 * overlay has cleared); a layout only places and sizes it.
 */
import type { ReactNode, Ref } from 'react';
import { Rotate3d } from 'lucide-react';
import { Button } from '@/components/ui';
import { SaplingWordmark } from '@/components/SaplingWordmark';
import { cn } from '@/lib/cn';

export interface HeroProps {
  /** True once the intro overlay has cleared and the hero may rise. */
  heroMounted: boolean;
  /** The tagline, as far as it has typed itself in. */
  heroText2: string;
  onBeta: () => void;
  /** "Sign up" while open access is on (docs/design/open-access-gate.md). */
  ctaLabel?: string;
}

/** What the tree's floating dots are told to keep clear of: the tagline. It
 *  is the one piece of copy they would hurt — thin type with nothing behind
 *  it. They are welcome round and behind the wordmark (it is heavy, and in
 *  front of them), and the CTA covers its own ground. `copy` is the element
 *  the tagline is laid out in, `stage` the tree's container; the box is in
 *  fractions of the stage, from layout boxes, so transforms don't move it. */
export function taglineBox(tagline: HTMLElement | null, copy: HTMLElement, stage: HTMLElement) {
  if (!tagline) return [];
  const w = stage.clientWidth, h = stage.clientHeight;
  return [{
    x: (copy.offsetLeft + tagline.offsetLeft) / w,
    y: (copy.offsetTop + tagline.offsetTop) / h,
    w: tagline.offsetWidth / w,
    h: tagline.offsetHeight / h,
  }];
}

/** The hero heading's text: the wordmark's name plus what the product is. */
export const HERO_HEADING = 'Sapling, the AI study companion for college courses';

/** The tagline as it reads once it has typed itself in. */
export const HERO_TAGLINE = 'Grow Your Knowledge';

const risen = (on: boolean) => (on ? 'opacity-100 [transform:translateY(0)]' : 'opacity-0 [transform:translateY(25px)]');

// The wordmark's own API sizes it in pixels; this makes it fill its box.
const FLUID = { width: '100%' } as const;

/**
 * The hero's section. With motion allowed it is a runway (HERO_RUNWAY): its
 * screen stays pinned while the first stretch of scroll plays the hero out
 * in place (lib/landing/engine/tree/departure.ts, useDeparture), then
 * scrolls away. Under reduced motion it is one screen that scrolls like any
 * other. `className` lays out the pinned screen.
 */
export function HeroSection({ className, children, ref }: { className?: string; children: ReactNode; ref?: Ref<HTMLElement> }) {
  return (
    <section
      ref={ref}
      className={cn(
        'landing-page antialiased relative [font-family:var(--font-inter),_sans-serif] [color:var(--text,_#1a1a1a)] [background:transparent]',
        HERO_RUNWAY,
        HERO_PHONE,
      )}
    >
      <div className={cn('sticky top-0 min-h-svh motion-safe:h-svh overflow-clip', className)}>
        <div aria-hidden className="absolute inset-0 pointer-events-none z-0">
          <div className="sapling-mesh-blob sapling-mesh-blob--1" />
          <div className="sapling-mesh-blob sapling-mesh-blob--2" />
        </div>
        {children}
      </div>
    </section>
  );
}

/** On a phone the hero is one screen that scrolls away: its runway hands
 *  the tree's points to the 3D constellation, which a phone doesn't show
 *  (bodies/stage/phone), so pinning there would hold the page on an empty
 *  screen. useDeparture measures the runway, so none means no departure. */
export const HERO_PHONE = 'max-sm:motion-safe:h-svh';

/** One screen pinned plus departure.ts's PIN_SCREENS (1.8) of scroll; a
 *  literal for the class scanner, held to PIN_SCREENS by a test. */
export const HERO_RUNWAY = 'motion-safe:h-[280svh]';

export function Wordmark({
  on,
  className,
  ref,
  innerRef,
}: {
  on: boolean;
  className?: string;
  ref?: Ref<HTMLHeadingElement>;
  /** The element a layout may move on scroll, inside the entrance's own. */
  innerRef?: Ref<HTMLDivElement>;
}) {
  return (
    <h1
      ref={ref}
      className={cn('my-0 [transition:opacity_700ms_ease_300ms,_transform_700ms_ease_300ms]', risen(on), className)}
    >
      {/* The page's one heading says what Sapling is, in words: the wordmark
          is a picture, and "Sapling" alone names other products too. Read by
          screen readers and search engines; the drawn mark stays decorative. */}
      <span className="sr-only">{HERO_HEADING}</span>
      <div ref={innerRef}>
        <SaplingWordmark width={700} decorative style={FLUID} />
      </div>
    </h1>
  );
}

export function Tagline({ on, text, className, ref }: { on: boolean; text: string; className?: string; ref?: Ref<HTMLParagraphElement> }) {
  return (
    <p
      ref={ref}
      className={cn(
        'font-gummi font-medium tracking-tight leading-[1.2] text-[var(--text-dim)] [transition:all_700ms_cubic-bezier(0.22,1,0.36,1)_500ms]',
        risen(on),
        className,
      )}
    >
      {text || ' '}
    </p>
  );
}

export function Cta({
  on,
  onBeta,
  label = 'Join the beta',
  className,
  buttonClassName,
  ref,
}: {
  on: boolean;
  onBeta: () => void;
  label?: string;
  className?: string;
  /** Classes for the button itself: a layout may size it. */
  buttonClassName?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={ref} className={cn('[transition:all_700ms_cubic-bezier(0.22,1,0.36,1)_800ms]', risen(on), className)}>
      <Button variant="primary" size="xl" className={buttonClassName} onClick={onBeta}>
        {label}
      </Button>
    </div>
  );
}

/* Bottom legibility band — the one v5 idea the hero borrows. The opaque
   descent band below the hero starts on a flat #F2F4F0, and a blurred blob or
   the tree's ground cut dead at that edge reads as a seam. Fade everything to
   that exact colour before the boundary instead. Above the tree, below the
   copy. */
export function BottomFade({ ref }: { ref?: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={ref}
      aria-hidden
      className="absolute inset-x-0 bottom-0 z-10 pointer-events-none h-[14%] [background:linear-gradient(0deg,_#F2F4F0_0%,_rgba(242,244,240,0.9)_22%,_rgba(242,244,240,0.55)_55%,_rgba(242,244,240,0)_100%)]"
    />
  );
}

/** Says the tree can be turned. Pointer-only, so it is hidden from assistive
 *  tech, and from visitors who asked for reduced motion: they get a still
 *  tree that a drag does not turn. */
export function DragHint({ on, className }: { on: boolean; className?: string }) {
  return (
    <p
      aria-hidden
      className={cn(
        'flex items-center gap-2 my-0 font-suse text-[12px]/[16px] tracking-[0.04em] text-[var(--text-dim)] pointer-events-none motion-reduce:hidden [transition:opacity_1s_ease_1.6s]',
        on ? 'opacity-70' : 'opacity-0',
        className,
      )}
    >
      <Rotate3d className="w-4 h-4" strokeWidth={1.5} />
      Drag to turn the tree
    </p>
  );
}
