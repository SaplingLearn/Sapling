'use client';

// A client component because the shared pieces read the drawing's look from
// React context (LookContext in styles.ts), which server components cannot
// use. It still renders to HTML on the server; the /news/[slug] page passes
// it a plain `art` object across the boundary.

/**
 * A journal post's artwork, at any size.
 *
 * Two posts ship photographs; the rest are illustrated with a drawn motif
 * taken from what the article actually argues — the forgetting curve for the
 * spacing piece, a verdict list for TeachBack, a syllabus becoming a calendar
 * for the ingest release. Before #601 those rendered an empty tinted panel on
 * /news and the article pages showed no artwork at all.
 *
 * The same component serves the landing card (~243px), the /news card
 * (~330px) and the article hero (~880px), which is a 3.6x magnification of
 * the same 243-unit drawing. Strokes take that happily; text does not — at
 * card size the labels are 7.5px, at hero they came out bigger than the
 * article's own body copy. So text is the one thing that does not scale
 * with the box: the plate label is a fixed-size span outside the SVG, and
 * in-drawing labels shrink in user units via `variant="hero"`.
 *
 * Callers supply the box: absolutely fills a `position: relative` parent,
 * cropping to whatever aspect ratio that parent sets. Every drawing keeps
 * what matters inside x 22..221, y 28..150, so the 16/10 card, the 3/2
 * landing story and the 4/3 thumbnail all crop cleanly; the plate label
 * owns the top-left corner.
 *
 * The drawings live in ./motifs, one file each. How they look is the art
 * style (./styles.ts): palette, board and texture, strokes, radii, shadows,
 * card surface and type. It reaches each drawing as `p` and, for the shared
 * pieces, through LookContext, so a drawing writes neither a colour nor a
 * stroke weight. The frame's shared <defs> (the board, a soft shadow, a
 * tighter lift, the texture, the hand-drawn wobble) are id-prefixed per
 * instance because /news renders many of these on one page.
 *
 * Motifs and styles come from a database, so `art.motif` may name a drawing
 * this build does not have (that renders a neutral branch on the frame
 * instead of throwing) and `art.style` a style it does not have (that draws
 * in DEFAULT_ART_STYLE).
 */

import { useId } from 'react';
import Image from 'next/image';

import { cn } from '@/lib/cn';
import type { ArticleArt as Art, ArtMotif } from '@/lib/landing/journalArticles';

import { ApproachMotif } from './motifs/approach';
import { CanopyMotif } from './motifs/canopy';
import { ContextMotif } from './motifs/context';
import { GraphMotif } from './motifs/graph';
import { GuideMotif } from './motifs/guide';
import { LoopMotif } from './motifs/loop';
import { SpacingMotif } from './motifs/spacing';
import { SyllabusMotif } from './motifs/syllabus';
import { TeachBackMotif } from './motifs/teachback';
import type { MotifEntry, MotifProps } from './motifs/types';
import { VaultMotif } from './motifs/vault';
import { WaitlistMotif } from './motifs/waitlist';
import { artStyleFor, type Look, LookContext, lookFor } from './styles';

/** The plate label's size per face: Caveat's small x-height needs more. */
const PLATE_CLASS = {
  sans: 'font-sans text-[11.5px] tracking-[0.01em]',
  serif: 'font-serif text-[11.5px] tracking-[0.01em]',
  hand: 'font-[family-name:var(--font-caveat)] text-[15px] font-semibold',
} as const;

/** The frame's shared <defs>: the board, its texture, two shadows and the hand-drawn wobble. */
function FrameDefs({ p, u }: { p: Look; u: string }) {
  const { colors, shadow, background, sketch } = p.style;
  const [centre, middle, edge] = colors.background.stops;
  const flood = (base: number) => (shadow.on ? Math.min(1, base * shadow.opacity) : 0);
  return (
    <defs>
      <radialGradient id={`${u}-board`} cx="0.45" cy="0.45" r="1" gradientTransform="translate(0.45 0.45) scale(0.8 0.7) translate(-0.45 -0.45)">
        <stop offset="0" stopColor={centre} />
        <stop offset="0.6" stopColor={middle} />
        <stop offset="1" stopColor={edge} />
      </radialGradient>
      <filter id={`${u}-shadow`} x="-25%" y="-25%" width="150%" height="160%">
        <feDropShadow dx="0" dy="1.6" stdDeviation="2.2" floodColor={colors.shadow} floodOpacity={flood(0.16)} />
      </filter>
      <filter id={`${u}-lift`} x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="0.7" stdDeviation="0.8" floodColor={colors.shadow} floodOpacity={flood(0.2)} />
      </filter>
      <pattern id={`${u}-dots`} width="9" height="9" patternUnits="userSpaceOnUse">
        <circle cx="4.5" cy="4.5" r="0.45" fill={colors.background.texture} fillOpacity={background.textureOpacity} />
      </pattern>
      <filter id={`${u}-grain`} x="0" y="0" width="243" height="158" filterUnits="userSpaceOnUse">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch" result="n" />
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.8 0 0 0 -0.62" result="a" />
        <feFlood floodColor={colors.background.texture} />
        <feComposite in2="a" operator="in" />
      </filter>
      {sketch > 0 && (
        <filter id={`${u}-sketch`} x="0" y="0" width="243" height="158" filterUnits="userSpaceOnUse">
          <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="3" result="w" />
          <feDisplacementMap in="SourceGraphic" in2="w" scale={sketch * 2} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      )}
    </defs>
  );
}

function Frame({ label, p, u, children }: { label: string | null; p: Look; u: string; children: React.ReactNode }) {
  const { background, sketch } = p.style;
  return (
    <div className="absolute inset-0">
      <svg width="100%" height="100%" viewBox="0 0 243 158" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <FrameDefs p={p} u={u} />
        <rect width="243" height="158" fill={`url(#${u}-board)`} />
        {background.texture === 'dots' && <rect width="243" height="158" fill={`url(#${u}-dots)`} />}
        {background.texture === 'grain' && <rect width="243" height="158" filter={`url(#${u}-grain)`} opacity={background.textureOpacity} />}
        <g filter={sketch > 0 ? `url(#${u}-sketch)` : undefined}>{children}</g>
      </svg>
      {label !== null && (
        <span className={cn('absolute left-[5%] top-[6%]', PLATE_CLASS[p.style.label.font])} style={{ color: p.style.colors.plate }}>
          {label}
        </span>
      )}
    </div>
  );
}

/** An unknown motif: a quiet branch with three leaves in the mastery tiers. */
function FallbackMotif({ p }: MotifProps) {
  const leaves = [
    { x: 103.5, y: 103.5, rot: -70, fill: p.green },
    { x: 140, y: 80, rot: 24, fill: p.mid },
    { x: 168.8, y: 61.3, rot: -78, fill: p.amber },
    { x: 196, y: 50, rot: -16, fill: p.green },
  ];
  return (
    <g>
      <path d="M58 124C92 112 118 96 140 80S176 56 196 50" fill="none" stroke={p.deep} strokeOpacity={p.so(0.35)} strokeWidth={p.sw(1.6)} strokeLinecap={p.cap} />
      {leaves.map((leaf) => (
        <g key={`${leaf.x}`} transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.rot})`}>
          <path d="M0 0C6 -9 18 -9 24 0C18 9 6 9 0 0Z" fill={leaf.fill} fillOpacity={p.fo(0.55)} />
          <path d="M1 0H21" stroke={p.paper} strokeOpacity={p.so(0.7)} strokeWidth={p.sw(0.6)} />
        </g>
      ))}
    </g>
  );
}

const MOTIFS: Record<ArtMotif, MotifEntry> = {
  graph: { label: 'CS 112 · Knowledge graph', Draw: GraphMotif },
  spacing: { label: 'Spaced review · Intervals', Draw: SpacingMotif },
  teachback: { label: 'Teachback · The verdict', Draw: TeachBackMotif },
  syllabus: { label: 'Syllabus · One upload', Draw: SyllabusMotif },
  canopy: { label: 'Canopy · The shared map', Draw: CanopyMotif },
  loop: { label: 'Tutor · The learning loop', Draw: LoopMotif },
  guide: { label: 'Study guide · Midterm 2', Draw: GuideMotif },
  vault: { label: 'Encryption · At rest', Draw: VaultMotif },
  approach: { label: 'Our approach · How learning sticks', Draw: ApproachMotif },
  context: { label: 'Course context · CS 112', Draw: ContextMotif },
  waitlist: { label: 'Waitlist · Your knowledge tree', Draw: WaitlistMotif },
};

const FALLBACK: MotifEntry = { label: 'Sapling Journal', Draw: FallbackMotif };

/** The drawing for a motif key, or the neutral branch for one this build lacks. */
function motifFor(key: string): MotifEntry {
  return Object.hasOwn(MOTIFS, key) ? MOTIFS[key as ArtMotif] : FALLBACK;
}

function MotifArt({ motif, style, ls, plate }: { motif: string; style: string | undefined; ls: number; plate: boolean }) {
  // useId's colons and guillemets are not safe inside url(#…).
  const u = `aa${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { label, Draw } = motifFor(motif);
  const p = lookFor(artStyleFor(style));
  return (
    <LookContext.Provider value={p}>
      <Frame label={plate ? label : null} p={p} u={u}>
        <Draw ls={ls} p={p} u={u} />
      </Frame>
    </LookContext.Provider>
  );
}

export function ArticleArt({
  art,
  sizes,
  priority = false,
  variant = 'card',
  label = true,
}: {
  art: Art;
  /** Passed through to next/image for photo posts. */
  sizes?: string;
  priority?: boolean;
  /** `hero` shrinks in-drawing labels to suit the magnified box. */
  variant?: 'card' | 'hero';
  /**
   * `false` drops the plate label, for a drawing used as UI art beside its
   * own heading (the waitlist screens). The journal always shows it.
   */
  label?: boolean;
}) {
  if (art.kind === 'photo') {
    return <Image src={art.src} alt="" fill sizes={sizes} priority={priority} style={{ objectFit: 'cover' }} />;
  }
  return <MotifArt motif={art.motif} style={art.style} ls={variant === 'hero' ? 0.52 : 1} plate={label} />;
}
