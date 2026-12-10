/**
 * The knowledge graph: concepts clustered by the unit that teaches them,
 * prerequisite edges inside a unit, the cross-unit edges the article says
 * matter most (dashed, curved), a mastery ring on every node in its tier
 * colour, and the path review would walk to reach DP: back through
 * memoization to recursion, the weak node it rests on.
 */

import type { Look } from '../styles';

import { Bar, Label, Ring } from './shared';
import type { MotifProps } from './types';

type Tier = 'mastered' | 'learning' | 'struggling' | 'unexplored';

interface Node {
  id: string;
  x: number;
  y: number;
  r: number;
  tier: Tier;
  score: number;
  label?: string;
  /** Where the label sits: below (default) or above the node. */
  up?: boolean;
}

const NODES: Node[] = [
  { id: 'bst', x: 48, y: 66, r: 6.5, tier: 'mastered', score: 0.94, label: 'BST' },
  { id: 'rot', x: 84, y: 51, r: 5.5, tier: 'learning', score: 0.58, label: 'Rotations', up: true },
  { id: 'avl', x: 104, y: 72, r: 4.5, tier: 'learning', score: 0.42, label: 'AVL' },
  { id: 'rec', x: 50, y: 108, r: 6.5, tier: 'struggling', score: 0.34 },
  { id: 'memo', x: 104, y: 126, r: 5.5, tier: 'learning', score: 0.46, label: 'Memo' },
  { id: 'hash', x: 164, y: 62, r: 6.5, tier: 'mastered', score: 0.88, label: 'Hashing' },
  { id: 'table', x: 200, y: 50, r: 3.6, tier: 'mastered', score: 1 },
  { id: 'bigo', x: 194, y: 84, r: 5.5, tier: 'learning', score: 0.66, label: 'Big-O' },
  { id: 'dp', x: 170, y: 130, r: 6, tier: 'unexplored', score: 0 },
  { id: 'knap', x: 202, y: 133, r: 3, tier: 'unexplored', score: 0 },
];

const PATH = 'M58 112C70 122 86 128 104 126S146 126 162 129';

const AT = Object.fromEntries(NODES.map((n) => [n.id, n]));

/** Prerequisite edges inside one unit. */
const LOCAL: [string, string][] = [
  ['bst', 'rot'],
  ['rot', 'avl'],
  ['bst', 'avl'],
  ['rec', 'memo'],
  ['hash', 'table'],
  ['hash', 'bigo'],
  ['dp', 'knap'],
];

function tierColor(p: Look, tier: Tier) {
  return { mastered: p.green, learning: p.amber, struggling: p.coral, unexplored: p.grey }[tier];
}

/** The soft panel behind one unit's concepts. */
function Unit({ x, y, w, h, name, right = false, ls, p }: {
  x: number;
  y: number;
  w: number;
  h: number;
  name: string;
  /** Caption in the top-right corner instead of the top-left. */
  right?: boolean;
  ls: number;
  p: Look;
}) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={p.r(14)} fill={p.paper} fillOpacity={p.fo(0.5)} stroke={p.deep} strokeOpacity={p.so(0.09)} strokeWidth={p.sw(0.6)} />
      <Label x={right ? x + w - 7 : x + 7} y={y + 8} size={5.4} ls={ls} fill={p.muted} anchor={right ? 'end' : 'start'} weight={600} spacing={0.6}>
        {name}
      </Label>
    </g>
  );
}

function GraphNode({ n, ls, p, u }: { n: Node; ls: number; p: Look; u: string }) {
  const color = tierColor(p, n.tier);
  const ring = n.r + 2.6;
  return (
    <g>
      <circle cx={n.x} cy={n.y} r={ring + 1.2} fill={p.paper} filter={`url(#${u}-lift)`} />
      <Ring cx={n.x} cy={n.y} r={ring} frac={n.score} color={color} width={1.5} p={p} />
      <circle cx={n.x} cy={n.y} r={n.r} fill={color} fillOpacity={p.fo(n.tier === 'unexplored' ? 0.45 : 0.9)} />
      <circle cx={n.x - n.r * 0.3} cy={n.y - n.r * 0.35} r={n.r * 0.38} fill={p.paper} fillOpacity={p.fo(0.2)} />
      {n.label && (
        <Label x={n.x} y={n.up ? n.y - ring - 3.4 : n.y + ring + 7.4} size={6.8} ls={ls} fill={p.ink} anchor="middle" weight={500}>
          {n.label}
        </Label>
      )}
    </g>
  );
}

/** The score card pinned to the weak node: a name, a number, a bar. */
function ScoreTip({ ls, p, u }: MotifProps) {
  // The card is sized for the card plate; at hero it shrinks a little so its
  // (already smaller) text does not float in an oversized box.
  const k = 0.55 + 0.45 * ls;
  const t = ls / k;
  return (
    <g transform={`translate(50 118) scale(${k}) translate(-50 -118)`}>
      <rect x="26" y="122" width="52" height="21" rx={p.r(5)} fill={p.paper} filter={`url(#${u}-shadow)`} />
      <path d="M45 122.2 50 117.8 55 122.2Z" fill={p.paper} />
      <Label x={31} y={130.6} size={6} ls={t} fill={p.ink} weight={600}>
        Recursion
      </Label>
      <Label x={73} y={130.6} size={6} ls={t} fill={p.coral} anchor="end" weight={700}>
        34
      </Label>
      <Bar x={31} y={135.4} w={42} h={2.4} fill={p.night} opacity={0.08} />
      <Bar x={31} y={135.4} w={14.3} h={2.4} fill={p.coral} opacity={0.9} />
    </g>
  );
}

export function GraphMotif({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Unit x={28} y={34} w={94} h={58} name="TREES" ls={ls} p={p} />
      <Unit x={28} y={96} w={94} h={50} name="RECURSION" right ls={ls} p={p} />
      <Unit x={140} y={34} w={78} h={72} name="HASHING" ls={ls} p={p} />
      <Unit x={146} y={112} w={72} h={34} name="DP" right ls={ls} p={p} />
      {LOCAL.map(([a, b]) => (
        <line key={`${a}-${b}`} x1={AT[a].x} y1={AT[a].y} x2={AT[b].x} y2={AT[b].y} stroke={p.deep} strokeOpacity={p.so(0.32)} strokeWidth={p.sw(0.8)} />
      ))}
      {/* cross-unit edges: the ones that turn a table of contents into a model */}
      {['M44 75C36 84 38 92 44 99', 'M110 70C126 64 140 62 155 62', 'M188 89C178 100 174 110 172 121'].map((d) => (
        <path key={d} d={d} fill="none" stroke={p.deep} strokeOpacity={p.so(0.5)} strokeWidth={p.sw(0.8)} strokeDasharray="2.2 1.8" />
      ))}
      {/* the review path to DP: up through memoization to the recursion it rests on */}
      <path d={PATH} fill="none" stroke={p.green} strokeOpacity={p.so(0.2)} strokeWidth={p.sw(6)} strokeLinecap={p.cap} />
      <path d={PATH} fill="none" stroke={p.green} strokeWidth={p.sw(1.2)} strokeLinecap={p.cap} strokeDasharray="0.1 3.2" />
      <path d="M157.6 125.2 162.8 129 157.4 132.4" fill="none" stroke={p.green} strokeWidth={p.sw(1.1)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      {NODES.map((n) => (
        <GraphNode key={n.id} n={n} ls={ls} p={p} u={u} />
      ))}
      <ScoreTip ls={ls} p={p} u={u} />
    </g>
  );
}
