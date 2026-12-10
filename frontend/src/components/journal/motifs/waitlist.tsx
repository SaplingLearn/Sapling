/**
 * The waitlist: your sapling in its own pot, a row of seedlings in the tray
 * beside it waiting their turn, and the email that says your spot is open
 * on its way in. Calm on purpose; this is a greenhouse shelf, not a queue at
 * a counter. Drawn for the sign-up screens (the beta dialog and /pending)
 * rather than an article, which show it without the plate label, so what
 * matters sits inside y 34..142 and a 16/9 box crops it cleanly too.
 */

import type { Look } from '../styles';

import { Bar, Card, Chip, Label, MARK, Mark } from './shared';
import type { MotifProps } from './types';

/** A leaf from its base at (0,0), pointing along +x. */
const LEAF = 'M0 0C6 -9 18 -9 24 0C18 9 6 9 0 0Z';
const LEAF_VEIN = 'M1.5 0H21';

/** Four-point sparkle, centred on (0,0). */
const SPARKLE = 'M0 -2.6Q0.45 -0.45 2.6 0Q0.45 0.45 0 2.6Q-0.45 0.45 -2.6 0Q-0.45 -0.45 0 -2.6Z';

function Leaf({ x, y, rot, s, fill, p }: { x: number; y: number; rot: number; s: number; fill: string; p: Look }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}>
      <path d={LEAF} fill={fill} fillOpacity={p.fo(0.62)} />
      <path d={LEAF_VEIN} fill="none" stroke={p.paper} strokeOpacity={p.so(0.75)} strokeWidth={p.sw(0.7) / s} strokeLinecap={p.cap} />
    </g>
  );
}

/** Yours: the tallest, in a pot of its own, wearing a tag. */
function YourSapling({ ls, p }: Pick<MotifProps, 'ls' | 'p'>) {
  const leaves = [
    { x: 71.4, y: 90, rot: -160, s: 0.6, fill: p.mid },
    { x: 71.8, y: 80, rot: -22, s: 0.74, fill: p.green },
    { x: 72.2, y: 69, rot: -150, s: 0.8, fill: p.green },
    { x: 73, y: 59, rot: -32, s: 0.72, fill: p.mid },
    { x: 73.6, y: 50, rot: -128, s: 0.56, fill: p.green },
    { x: 74, y: 47, rot: -62, s: 0.5, fill: p.mid },
  ];
  return (
    <g>
      {/* the pot: rim, then a tapered body */}
      <path d="M53 106H91L87.5 130H56.5Z" fill={p.amber} fillOpacity={p.fo(0.42)} stroke={p.amber} strokeOpacity={p.so(0.7)} strokeWidth={p.sw(0.6)} strokeLinejoin={p.join} />
      <rect x="49.5" y="99" width="45" height="8.5" rx={p.r(2.4)} fill={p.amber} fillOpacity={p.fo(0.7)} />
      <ellipse cx="72" cy="99.4" rx="20" ry="2.2" fill={p.ink} fillOpacity={p.fo(0.4)} />
      {/* the stem, then its leaves */}
      <path d="M71 99C70.4 88 73 80 72 70S73.6 54 74.2 46" fill="none" stroke={p.deep} strokeOpacity={p.so(0.85)} strokeWidth={p.sw(1.5)} strokeLinecap={p.cap} />
      {leaves.map((l) => (
        <Leaf key={`${l.x}-${l.y}`} {...l} p={p} />
      ))}
      <Chip x={72} y={118} text="You" size={5.4} ls={ls} color={p.deep} solid anchor="middle" textColor={p.paper} />
      <g fill={p.amber}>
        <path d={SPARKLE} transform="translate(94 46) scale(1.1)" />
        <path d={SPARKLE} transform="translate(50 56) scale(0.75)" fillOpacity={p.fo(0.8)} />
      </g>
    </g>
  );
}

/** A seedling in the tray: `h` tall, two leaves of `s`; 0 is a seed not yet up. */
function Seedling({ cx, h, s, p }: { cx: number; h: number; s: number; p: Look }) {
  const base = 113.4;
  if (h === 0) return <ellipse cx={cx} cy={base - 1.2} rx="2.4" ry="1.7" fill={p.grey} fillOpacity={p.fo(0.55)} />;
  const top = base - h;
  return (
    <g>
      <path d={`M${cx} ${base}C${cx - 0.8} ${base - h / 2} ${cx + 0.8} ${top + h / 3} ${cx} ${top}`} fill="none" stroke={p.deep} strokeOpacity={p.so(0.6)} strokeWidth={p.sw(1)} strokeLinecap={p.cap} />
      <Leaf x={cx} y={top} rot={-150} s={s} fill={p.mid} p={p} />
      <Leaf x={cx} y={top} rot={-30} s={s} fill={p.mid} p={p} />
    </g>
  );
}

/** The tray: the others, at their own stages, waiting their turn. */
function Tray({ p, u }: Pick<MotifProps, 'p' | 'u'>) {
  const cells = [
    { cx: 117, h: 14, s: 0.42 },
    { cx: 137, h: 10, s: 0.36 },
    { cx: 157, h: 6, s: 0.28 },
    { cx: 177, h: 0, s: 0 },
    { cx: 197, h: 8, s: 0.32 },
  ];
  return (
    <g>
      <Card x={105} y={112} w={104} h={18} r={3.5} p={p} u={u} lift="lift" />
      <rect x="105" y="112" width="104" height="18" rx={p.r(3.5)} fill={p.amber} fillOpacity={p.fo(0.18)} />
      {cells.slice(1).map((c) => (
        <line key={c.cx} x1={c.cx - 10} y1="114.5" x2={c.cx - 10} y2="127.5" stroke={p.amber} strokeOpacity={p.so(0.45)} strokeWidth={p.sw(0.6)} />
      ))}
      {cells.map((c) => (
        <rect key={`soil-${c.cx}`} x={c.cx - 7.5} y="113.4" width="15" height="2.6" rx={p.r(1.3)} fill={p.ink} fillOpacity={p.fo(0.32)} />
      ))}
      {cells.map((c) => (
        <Seedling key={`seedling-${c.cx}`} cx={c.cx} h={c.h} s={c.s} p={p} />
      ))}
    </g>
  );
}

/** The email on its way in, a ticket for your spot tucked inside. */
function Envelope({ ls, p, u }: MotifProps) {
  return (
    <g transform="translate(170 64) rotate(-7)">
      {/* the open flap, behind everything */}
      <path d="M-27 -12L0 -34L27 -12Z" fill={p.green} fillOpacity={p.fo(0.1)} stroke={p.green} strokeOpacity={p.so(0.35)} strokeWidth={p.sw(0.6)} strokeLinejoin={p.join} />
      {/* the ticket, half out */}
      <g filter={`url(#${u}-lift)`}>
        <path
          d="M-19 -30H19V-23.6A2.4 2.4 0 0 0 19 -18.8V-4H-19V-18.8A2.4 2.4 0 0 0 -19 -23.6Z"
          fill={p.paper}
          stroke={p.green}
          strokeOpacity={p.so(0.75)}
          strokeWidth={p.sw(0.7)}
          strokeLinejoin={p.join}
        />
      </g>
      <rect x="-15.4" y="-26.6" width="3" height="8.4" rx={p.r(1.2)} fill={p.green} fillOpacity={p.fo(0.85)} />
      <Label x={-9.6} y={-22.4} size={5.8} ls={ls} fill={p.deep} weight={700} mid>
        Your spot
      </Label>
      <line x1="-15.5" y1="-15" x2="15.5" y2="-15" stroke={p.green} strokeOpacity={p.so(0.4)} strokeWidth={p.sw(0.5)} strokeDasharray="1.4 1.2" />
      {/* the pocket, in front of the ticket */}
      <Card x={-27} y={-12} w={54} h={34} r={4} p={p} u={u} />
      <path d="M-26.4 21.4L-2.4 5.2Q0 3.8 2.4 5.2L26.4 21.4" fill="none" stroke={p.night} strokeOpacity={p.so(0.12)} strokeWidth={p.sw(0.6)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      <Bar x={-21} y={-6} w={16} h={2} fill={p.deep} opacity={0.2} />
      <Bar x={-21} y={-1.8} w={10} h={2} fill={p.deep} opacity={0.12} />
      <Mark x={25} y={-11} d={MARK.check} color={p.paper} bg={p.green} r={5.2} width={1.3} />
    </g>
  );
}

export function WaitlistMotif({ ls, p, u }: MotifProps) {
  return (
    <g>
      {/* the shelf they all stand on */}
      <rect x="30" y="129.5" width="186" height="5" rx={p.r(2.5)} fill={p.deep} fillOpacity={p.fo(0.1)} />
      <line x1="32" y1="129.8" x2="214" y2="129.8" stroke={p.deep} strokeOpacity={p.so(0.22)} strokeWidth={p.sw(0.7)} strokeLinecap={p.cap} />
      {/* its way in: from off the board to the envelope, then on to your pot */}
      <path d="M226 30C214 30 206 36 201 43" fill="none" stroke={p.deep} strokeOpacity={p.so(0.3)} strokeWidth={p.sw(0.8)} strokeDasharray="1.8 1.8" strokeLinecap={p.cap} />
      <path d="M140 76C124 80 108 76 98 66" fill="none" stroke={p.green} strokeOpacity={p.so(0.55)} strokeWidth={p.sw(0.8)} strokeDasharray="1.8 1.8" strokeLinecap={p.cap} />
      <path d="M100.6 70.4 97.4 65.6 103 65.2" fill="none" stroke={p.green} strokeOpacity={p.so(0.7)} strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      <Tray p={p} u={u} />
      <YourSapling ls={ls} p={p} />
      <Envelope ls={ls} p={p} u={u} />
    </g>
  );
}
