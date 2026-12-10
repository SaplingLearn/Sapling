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
 * The drawings live in ./motifs, one file each. The colours stay here and
 * reach them as `p`, so the palette is written once; the frame's shared
 * <defs> (a soft shadow, a tighter lift, a dot grid) are id-prefixed per
 * instance because /news renders many of these on one page.
 *
 * Motifs will come from a database, so `art.motif` may name a drawing this
 * build does not have: that renders a neutral branch on the frame instead
 * of throwing.
 */

import { useId } from 'react';
import Image from 'next/image';

import type { ArticleArt as Art, ArtMotif } from '@/lib/landing/journalArticles';

import { CanopyMotif } from './motifs/canopy';
import { GraphMotif } from './motifs/graph';
import { GuideMotif } from './motifs/guide';
import { LoopMotif } from './motifs/loop';
import { SpacingMotif } from './motifs/spacing';
import { SyllabusMotif } from './motifs/syllabus';
import { TeachBackMotif } from './motifs/teachback';
import type { MotifEntry, MotifProps, Palette } from './motifs/types';
import { VaultMotif } from './motifs/vault';

/** Mastery-tier palette, shared with the landing acts. */
const PALETTE: Palette = {
  green: '#68951F',
  deep: '#445D22',
  mid: '#7B9E51',
  amber: '#C89B5E',
  coral: '#E27A63',
  ink: '#535B4A',
  muted: '#697062',
  paper: '#FDFCF9',
  night: '#0F1508',
  grey: '#9A9A9A',
};

function Frame({ label, u, children }: { label: string; u: string; children: React.ReactNode }) {
  const p = PALETTE;
  return (
    <div className="absolute inset-0 [background:radial-gradient(ellipse_80%_70%_at_45%_45%,_#EDF0E9_0%,_#E6EBE1_60%,_#DEE4D8_100%)]">
      <svg width="100%" height="100%" viewBox="0 0 243 158" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <filter id={`${u}-shadow`} x="-25%" y="-25%" width="150%" height="160%">
            <feDropShadow dx="0" dy="1.6" stdDeviation="2.2" floodColor={p.deep} floodOpacity="0.16" />
          </filter>
          <filter id={`${u}-lift`} x="-30%" y="-30%" width="160%" height="170%">
            <feDropShadow dx="0" dy="0.7" stdDeviation="0.8" floodColor={p.deep} floodOpacity="0.2" />
          </filter>
          <pattern id={`${u}-dots`} width="9" height="9" patternUnits="userSpaceOnUse">
            <circle cx="4.5" cy="4.5" r="0.45" fill={p.deep} fillOpacity="0.17" />
          </pattern>
        </defs>
        <rect width="243" height="158" fill={`url(#${u}-dots)`} />
        {children}
      </svg>
      <span
        className="absolute left-[5%] top-[6%] font-sans text-[11.5px] tracking-[0.01em]" style={{ color: p.deep }}
      >
        {label}
      </span>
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
      <path d="M58 124C92 112 118 96 140 80S176 56 196 50" fill="none" stroke={p.deep} strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
      {leaves.map((leaf) => (
        <g key={`${leaf.x}`} transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.rot})`}>
          <path d="M0 0C6 -9 18 -9 24 0C18 9 6 9 0 0Z" fill={leaf.fill} fillOpacity="0.55" />
          <path d="M1 0H21" stroke={p.paper} strokeOpacity="0.7" strokeWidth="0.6" />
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
  loop: { label: 'Clov · The learning loop', Draw: LoopMotif },
  guide: { label: 'Study guide · Midterm 2', Draw: GuideMotif },
  vault: { label: 'Encryption · At rest', Draw: VaultMotif },
};

const FALLBACK: MotifEntry = { label: 'Sapling Journal', Draw: FallbackMotif };

/** The drawing for a motif key, or the neutral branch for one this build lacks. */
function motifFor(key: string): MotifEntry {
  return Object.hasOwn(MOTIFS, key) ? MOTIFS[key as ArtMotif] : FALLBACK;
}

function MotifArt({ motif, ls }: { motif: string; ls: number }) {
  // useId's colons and guillemets are not safe inside url(#…).
  const u = `aa${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { label, Draw } = motifFor(motif);
  return (
    <Frame label={label} u={u}>
      <Draw ls={ls} p={PALETTE} u={u} />
    </Frame>
  );
}

export function ArticleArt({
  art,
  sizes,
  priority = false,
  variant = 'card',
}: {
  art: Art;
  /** Passed through to next/image for photo posts. */
  sizes?: string;
  priority?: boolean;
  /** `hero` shrinks in-drawing labels to suit the magnified box. */
  variant?: 'card' | 'hero';
}) {
  if (art.kind === 'photo') {
    return <Image src={art.src} alt="" fill sizes={sizes} priority={priority} style={{ objectFit: 'cover' }} />;
  }
  return <MotifArt motif={art.motif} ls={variant === 'hero' ? 0.52 : 1} />;
}
