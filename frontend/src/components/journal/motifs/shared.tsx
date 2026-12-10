/**
 * Small drawing pieces the journal motifs share: a paper card that casts the
 * frame's soft shadow, placeholder text bars, labels sized for the card and
 * scaled by `ls` for the hero, and the mastery ring every graph node wears.
 */

import type { Palette } from './types';

type Anchor = 'start' | 'middle' | 'end';

/** In-drawing text. `size` is the card-size px; `ls` shrinks it for the hero. */
export function Label({
  x,
  y,
  size,
  ls,
  fill,
  anchor = 'start',
  weight,
  spacing,
  mid = false,
  children,
}: {
  x: number;
  y: number;
  size: number;
  ls: number;
  fill: string;
  anchor?: Anchor;
  weight?: number;
  spacing?: number;
  /** Centre the text on `y` instead of sitting on it. */
  mid?: boolean;
  children: React.ReactNode;
}) {
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      className="font-sans"
      fontSize={size * ls}
      fontWeight={weight}
      letterSpacing={spacing === undefined ? undefined : spacing * ls}
      fill={fill}
      dominantBaseline={mid ? 'central' : undefined}
    >
      {children}
    </text>
  );
}

/** A paper card lifted off the board by the frame's shadow. */
export function Card({
  x,
  y,
  w,
  h,
  r = 6,
  p,
  u,
  stroke,
  dash,
  lift = 'shadow',
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  p: Palette;
  u: string;
  stroke?: string;
  dash?: string;
  lift?: 'shadow' | 'lift' | 'none';
}) {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={r}
        fill={p.paper}
        filter={lift === 'none' ? undefined : `url(#${u}-${lift})`}
      />
      <rect
        x={x + 0.25}
        y={y + 0.25}
        width={w - 0.5}
        height={h - 0.5}
        rx={r}
        fill="none"
        stroke={stroke ?? p.night}
        strokeOpacity={stroke ? 0.85 : 0.1}
        strokeWidth="0.6"
        strokeDasharray={dash}
      />
    </g>
  );
}

/** A placeholder line of text: a rounded bar. */
export function Bar({
  x,
  y,
  w,
  h = 2.6,
  fill,
  opacity = 0.18,
}: {
  x: number;
  y: number;
  w: number;
  h?: number;
  fill: string;
  opacity?: number;
}) {
  return <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} fillOpacity={opacity} />;
}

/** A mastery ring: hairline track, the score as an arc from 12 o'clock. */
export function Ring({
  cx,
  cy,
  r,
  frac,
  color,
  width,
  p,
}: {
  cx: number;
  cy: number;
  r: number;
  frac: number;
  color: string;
  width: number;
  p: Palette;
}) {
  const c = 2 * Math.PI * r;
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={p.night} strokeOpacity="0.09" strokeWidth={width} />
      {frac > 0 && (
        <circle
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
          strokeDasharray={`${c * frac} ${c}`}
          transform={`rotate(-90 ${cx} ${cy})`}
        />
      )}
    </g>
  );
}

/** Verdict marks, drawn around (0,0) and placed with a translate. */
export const MARK = {
  check: 'M-2.6 0.1 -0.7 2 2.7 -1.9',
  wave: 'M-3 0.7C-2 -1.4 -1 -1.4 0 0S2 1.4 3 -0.7',
  cross: 'M-2.2 -2.2 2.2 2.2M2.2 -2.2 -2.2 2.2',
} as const;

export function Mark({
  x,
  y,
  d,
  color,
  bg,
  r = 5,
  width = 1.4,
}: {
  x: number;
  y: number;
  d: string;
  color: string;
  bg?: string;
  r?: number;
  width?: number;
}) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill={bg ?? color} fillOpacity={bg ? 1 : 0.16} />
      <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/** A small padlock, body centred on (x, y). */
export function Lock({ x, y, s = 1, color, open = false }: { x: number; y: number; s?: number; color: string; open?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path
        d={open ? 'M-1.9 -1.2V-3.1A1.9 1.9 0 0 1 1.9 -3.1V-2.6' : 'M-1.9 -1.2V-2.9A1.9 1.9 0 0 1 1.9 -2.9V-1.2'}
        fill="none"
        stroke={color}
        strokeWidth="0.9"
        strokeLinecap="round"
      />
      <rect x="-2.9" y="-1.4" width="5.8" height="4.4" rx="1.1" fill={color} />
    </g>
  );
}

/**
 * A tinted pill around a short word. Its box follows the text, so it stays
 * snug at the hero, where the text is drawn smaller in viewBox units.
 */
export function Chip({
  x,
  y,
  text,
  size,
  ls,
  color,
  solid = false,
  anchor = 'start',
  textColor,
}: {
  /** Left edge, or centre with `anchor="middle"`, or right edge with `"end"`. */
  x: number;
  /** Vertical centre. */
  y: number;
  text: string;
  size: number;
  ls: number;
  color: string;
  solid?: boolean;
  anchor?: Anchor;
  /** Text colour on a solid chip (the paper colour). */
  textColor?: string;
}) {
  const s = size * ls;
  const w = text.length * s * 0.6 + s * 1.6;
  const h = s * 1.75;
  const left = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
  return (
    <g>
      <rect x={left} y={y - h / 2} width={w} height={h} rx={h / 2} fill={color} fillOpacity={solid ? 1 : 0.15} />
      <text
        x={left + w / 2}
        y={y + s * 0.04}
        textAnchor="middle"
        dominantBaseline="central"
        className="font-sans"
        fontSize={s}
        fontWeight={700}
        fill={solid ? textColor : color}
      >
        {text}
      </text>
    </g>
  );
}
