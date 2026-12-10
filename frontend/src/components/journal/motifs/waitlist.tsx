/**
 * The waitlist: one young knowledge tree on a soft ground line. A clean
 * trunk splits into a few branches, and the leaves are concepts, each a
 * node with its mastery ring in the tier colours: mostly mastered green, a
 * couple still being learned, one struggling, and two unlit buds at the
 * tips still to grow, the newest of them gently lit. One faint dashed link
 * is a prerequisite between two branches. No text and no cards: it is drawn
 * for the sign-up screens (the beta dialog and /pending), which show it
 * without the plate label, so it has to read at a glance on a phone. Every
 * part sits inside y 24..140 and x 47..196, so a 2/1 or a 16/9 box crops
 * it cleanly.
 */

import type { Look } from '../styles';

import { Ring } from './shared';
import type { MotifProps } from './types';

type Tier = 'mastered' | 'learning' | 'struggling' | 'bud';

interface Node {
  x: number;
  y: number;
  r: number;
  tier: Tier;
  score: number;
  /** The newest bud: lit with a soft halo. */
  fresh?: boolean;
}

/** The fork where the trunk splits. */
const FORK = { x: 121.5, y: 104 };

/** Branches, from the fork (or a branch) out to a node; drawn thickest first. */
const BRANCHES: { d: string; w: number }[] = [
  { d: 'M121.5 104C113 97 103 89 93 81', w: 2.1 },
  { d: 'M121.5 104C130 97 140 89 150 81', w: 2.1 },
  { d: 'M121.5 104C121 92 122 76 121.5 61', w: 2.3 },
  { d: 'M93 81C85 79 78 76 72 71', w: 1.4 },
  { d: 'M93 81C91 72 89 64 87 57', w: 1.4 },
  { d: 'M72 71C67 67 63 63 60 58', w: 1 },
  { d: 'M150 81C158 79 165 76 171 71', w: 1.4 },
  { d: 'M150 81C152 72 154 64 156 57', w: 1.4 },
  { d: 'M121.5 61C116 55 111 49 106 43', w: 1.1 },
  { d: 'M121.5 61C127 55 132 49 137 44', w: 1.3 },
];

const NODES: Node[] = [
  { x: 93, y: 81, r: 5.2, tier: 'mastered', score: 0.92 },
  { x: 150, y: 81, r: 5.2, tier: 'mastered', score: 0.86 },
  { x: 121.5, y: 61, r: 5.8, tier: 'mastered', score: 0.95 },
  { x: 72, y: 71, r: 4.2, tier: 'mastered', score: 0.8 },
  { x: 87, y: 57, r: 4.2, tier: 'learning', score: 0.55 },
  { x: 171, y: 71, r: 4.2, tier: 'struggling', score: 0.32 },
  { x: 156, y: 57, r: 4.2, tier: 'mastered', score: 0.84 },
  { x: 137, y: 44, r: 3.9, tier: 'learning', score: 0.6 },
  { x: 60, y: 58, r: 3, tier: 'bud', score: 0 },
  { x: 106, y: 43, r: 3.2, tier: 'bud', score: 0, fresh: true },
];

/** A few small leaves along the branches, so it reads as a tree first. */
const LEAVES = [
  { x: 108, y: 93, rot: -150, s: 0.36 },
  { x: 135, y: 93, rot: -30, s: 0.36 },
  { x: 121.8, y: 82, rot: -160, s: 0.3 },
  { x: 121.5, y: 74, rot: -20, s: 0.3 },
];

const LEAF = 'M0 0C6 -9 18 -9 24 0C18 9 6 9 0 0Z';

function tierColor(p: Look, tier: Tier) {
  return { mastered: p.green, learning: p.amber, struggling: p.coral, bud: p.grey }[tier];
}

function ConceptNode({ n, p, u }: { n: Node; p: Look; u: string }) {
  const color = tierColor(p, n.tier);
  const ring = n.r + 2.2;
  return (
    <g>
      {n.fresh && (
        <>
          <circle cx={n.x} cy={n.y} r={ring + 5} fill={p.green} fillOpacity={p.fo(0.12)} />
          <circle cx={n.x} cy={n.y} r={ring + 5} fill="none" stroke={p.green} strokeOpacity={p.so(0.45)} strokeWidth={p.sw(0.6)} strokeDasharray="1.6 1.6" />
        </>
      )}
      <circle cx={n.x} cy={n.y} r={ring + 1.1} fill={p.paper} filter={`url(#${u}-lift)`} />
      <Ring cx={n.x} cy={n.y} r={ring} frac={n.score} color={color} width={1.3} p={p} />
      <circle cx={n.x} cy={n.y} r={n.r} fill={n.fresh ? p.green : color} fillOpacity={p.fo(n.tier === 'bud' ? (n.fresh ? 0.3 : 0.4) : 0.9)} />
      {n.tier !== 'bud' && <circle cx={n.x - n.r * 0.3} cy={n.y - n.r * 0.35} r={n.r * 0.36} fill={p.paper} fillOpacity={p.fo(0.22)} />}
    </g>
  );
}

/** Drawn at 1:1 around the root, then grown a little to fill a phone's box. */
const GROW = 'translate(121.5 136) scale(1.08) translate(-121.5 -136)';

export function WaitlistMotif({ p, u }: MotifProps) {
  return (
    <g transform={GROW}>
      {/* the ground: a soft shadow and a hairline */}
      <ellipse cx="121.5" cy="136" rx="46" ry="3.4" fill={p.deep} fillOpacity={p.fo(0.09)} />
      <path d="M84 136H159" stroke={p.deep} strokeOpacity={p.so(0.22)} strokeWidth={p.sw(0.7)} strokeLinecap={p.cap} />
      <path d="M100 136Q101.5 132.6 103 136M104 136Q104.8 133.6 105.6 136M139 136Q140.4 132.8 141.8 136" fill="none" stroke={p.mid} strokeOpacity={p.so(0.6)} strokeWidth={p.sw(0.7)} strokeLinecap={p.cap} />
      {/* the trunk, a little wider at the root */}
      <path
        d={`M117.6 136C118.6 125 119.6 114 ${FORK.x - 1.4} ${FORK.y}H${FORK.x + 1.4}C123.4 114 124.4 125 125.4 136Z`}
        fill={p.deep}
        fillOpacity={p.fo(0.85)}
      />
      <g fill="none" stroke={p.deep} strokeOpacity={p.so(0.85)} strokeLinecap={p.cap} strokeLinejoin={p.join}>
        {BRANCHES.map((b) => (
          <path key={b.d} d={b.d} strokeWidth={p.sw(b.w)} />
        ))}
      </g>
      {LEAVES.map((l) => (
        <path key={`${l.x}-${l.y}`} d={LEAF} transform={`translate(${l.x} ${l.y}) rotate(${l.rot}) scale(${l.s})`} fill={p.mid} fillOpacity={p.fo(0.55)} />
      ))}
      {/* a prerequisite: one branch's concept rests on another's */}
      <path d="M142 41.5C150 38.5 157 43 157.6 50" fill="none" stroke={p.deep} strokeOpacity={p.so(0.35)} strokeWidth={p.sw(0.7)} strokeDasharray="1.8 1.6" strokeLinecap={p.cap} />
      {NODES.map((n) => (
        <ConceptNode key={`${n.x}-${n.y}`} n={n} p={p} u={u} />
      ))}
    </g>
  );
}
