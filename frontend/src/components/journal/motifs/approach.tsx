/**
 * How learning sticks, in one picture: a sapling in the middle, each of its
 * leaves fed by one of the practices the approach rests on. Recall before
 * you reread; space the reviews out, the gaps growing; struggle first, with
 * help a rung at a time and the top rung never the answer; and feedback that
 * says right, nearly or not yet. Under the plant, the mastery it adds up to,
 * a meter that moves both ways, because forgetting is part of the record.
 */

import type { Look } from '../styles';

import { Bar, Card, fixed, Label, Lock, MARK, Mark } from './shared';
import type { MotifProps } from './types';

/** The stem's x, and where it meets the soil. */
const SX = 121;
const BASE = 121;

/** Where each practice's thread lands: a leaf tip (the leaf path is 24 long). */
function tip(x: number, y: number, rot: number, s: number) {
  const a = (rot * Math.PI) / 180;
  return { x: fixed(x + 24 * s * Math.cos(a)), y: fixed(y + 24 * s * Math.sin(a)) };
}

const LEAVES = [
  { x: SX - 0.4, y: 101, rot: -158, s: 0.9, tone: 'green', opacity: 0.8 },
  { x: SX + 0.6, y: 88, rot: -24, s: 0.88, tone: 'mid', opacity: 0.85 },
  { x: SX - 0.2, y: 72, rot: -146, s: 0.74, tone: 'mid', opacity: 0.85 },
  { x: SX + 0.4, y: 60, rot: -36, s: 0.68, tone: 'green', opacity: 0.8 },
] as const;

function Sapling({ p }: { p: Look }) {
  return (
    <g>
      {/* the soil it grows from */}
      <ellipse cx={SX} cy={BASE + 1.5} rx="21" ry="3.6" fill={p.deep} fillOpacity={p.fo(0.12)} />
      <path d={`M${SX - 13} ${BASE + 0.6}C${SX - 6} ${BASE - 2.6} ${SX + 6} ${BASE - 2.6} ${SX + 13} ${BASE + 0.6}`} fill={p.deep} fillOpacity={p.fo(0.16)} />
      <path d={`M${SX} ${BASE}C${SX - 1} ${BASE - 14} ${SX + 1.6} ${BASE - 30} ${SX} ${BASE - 46}S${SX - 1} ${BASE - 64} ${SX} ${BASE - 73}`} fill="none" stroke={p.deep} strokeWidth={p.sw(1.6)} strokeLinecap={p.cap} />
      {/* each leaf points `rot` degrees from the stem (0 = right) */}
      {LEAVES.map((l) => (
        <g key={l.y} transform={`translate(${l.x} ${l.y}) rotate(${l.rot}) scale(${l.s})`}>
          <path d="M0 0C6 -9 18 -9 24 0C18 9 6 9 0 0Z" fill={p[l.tone]} fillOpacity={p.fo(l.opacity)} />
          <path d="M1.5 0H20" stroke={p.paper} strokeOpacity={p.so(0.65)} strokeWidth={p.sw(0.7)} />
        </g>
      ))}
      {/* the newest growth at the top */}
      <g transform={`translate(${SX} ${BASE - 73})`}>
        <path d="M0 0C-2 -6 -7 -8 -10 -7C-9 -3 -5 0 0 0Z" fill={p.green} fillOpacity={p.fo(0.9)} />
        <path d="M0 0C2 -5 6 -7 9 -6.4C8.4 -2.6 4.6 0 0 0Z" fill={p.green} fillOpacity={p.fo(0.65)} />
      </g>
    </g>
  );
}

/** A practice: a small titled card around its own picture. */
function Practice({ x, y, h, title, ls, p, u, children }: { x: number; y: number; h: number; title: string; children: React.ReactNode } & MotifProps) {
  return (
    <g>
      <Card x={x} y={y} w={58} h={h} r={6} p={p} u={u} />
      <Label x={x + 6} y={y + 9.5} size={6} ls={ls} fill={p.deep} weight={700}>
        {title}
      </Label>
      {children}
    </g>
  );
}

/** Recall: a question card, answered from memory before anything is reread. */
function Recall({ ls, p }: Pick<MotifProps, 'ls' | 'p'>) {
  return (
    <g>
      <rect x="30" y="47" width="46" height="24" rx={p.r(3.5)} fill={p.night} fillOpacity={p.fo(0.03)} stroke={p.night} strokeOpacity={p.so(0.12)} strokeWidth={p.sw(0.6)} />
      <circle cx="36.5" cy="54" r="3.6" fill={p.green} />
      <Label x={36.5} y={54.3} size={5.4} ls={ls} fill={p.paper} anchor="middle" weight={700} mid>
        ?
      </Label>
      <Bar x={43} y={52.9} w={27} h={2.2} fill={p.deep} opacity={0.3} />
      <line x1="34" y1="65.5" x2="72" y2="65.5" stroke={p.deep} strokeOpacity={p.so(0.3)} strokeWidth={p.sw(0.6)} strokeDasharray="1.4 1.4" />
      <Bar x={34} y={61.6} w={14} h={2.2} fill={p.deep} opacity={0.3} />
      <rect x="49.2" y="60.4" width="0.8" height="4.4" fill={p.deep} />
    </g>
  );
}

/** Space it: reviews on a timeline, each gap longer than the last. */
function SpaceIt({ ls, p }: Pick<MotifProps, 'ls' | 'p'>) {
  const dots = [168, 177, 191, 213];
  const gaps = ['1d', '3d', '1w'];
  return (
    <g>
      <line x1="166" y1="64" x2="215" y2="64" stroke={p.deep} strokeOpacity={p.so(0.22)} strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} />
      {gaps.map((g, i) => (
        <g key={g}>
          <path d={`M${dots[i] + 2.2} 56.4V55H${dots[i + 1] - 2.2}V56.4`} fill="none" stroke={p.green} strokeOpacity={p.so(0.55)} strokeWidth={p.sw(0.6)} />
          <Label x={(dots[i] + dots[i + 1]) / 2} y={51.6} size={4.6} ls={ls} fill={p.muted} anchor="middle" weight={600}>
            {g}
          </Label>
        </g>
      ))}
      {dots.map((x, i) => (
        <circle key={x} cx={x} cy="64" r="2.3" fill={i === dots.length - 1 ? p.paper : p.green} stroke={p.green} strokeWidth={p.sw(0.8)} />
      ))}
      <Label x={190} y={73.5} size={4.6} ls={ls} fill={p.muted} anchor="middle" weight={600}>
        each gap longer
      </Label>
    </g>
  );
}

/** Struggle first: your own try, then help a rung at a time; the top rung stays shut. */
function Struggle({ ls, p }: Pick<MotifProps, 'ls' | 'p'>) {
  const rungs = [
    { word: 'Try', state: 'used' },
    { word: 'Hint', state: 'next' },
    { word: '', state: 'locked' },
  ] as const;
  return (
    <g>
      {rungs.map((r, i) => {
        const x = 30 + i * 16;
        const top = 118 - i * 7.5;
        const used = r.state === 'used';
        const next = r.state === 'next';
        return (
          <g key={r.state}>
            <rect
              x={x}
              y={top}
              width="14.5"
              height={134 - top}
              rx={p.r(2.6)}
              fill={used ? p.green : next ? p.amber : p.night}
              fillOpacity={p.fo(used ? 0.85 : next ? 0.18 : 0.04)}
              stroke={next ? p.amber : used ? 'none' : p.night}
              strokeOpacity={p.so(next ? 0.9 : 0.22)}
              strokeWidth={p.sw(0.6)}
              strokeDasharray={r.state === 'locked' ? '1.6 1.2' : undefined}
            />
            {r.word && (
              <Label x={x + 7.25} y={top + 5} size={4.8} ls={ls} fill={used ? p.paper : p.amber} anchor="middle" weight={700} mid>
                {r.word}
              </Label>
            )}
            {r.state === 'locked' && <Lock x={x + 7.25} y={top + 7} s={0.85} color={p.grey} />}
          </g>
        );
      })}
    </g>
  );
}

/** Feedback: right, nearly, not yet, each said plainly. */
function Feedback({ p }: Pick<MotifProps, 'p'>) {
  const rows = [
    { y: 108, d: MARK.check, color: p.green, w: 30 },
    { y: 118, d: MARK.wave, color: p.amber, w: 24 },
    { y: 128, d: MARK.cross, color: p.coral, w: 28 },
  ];
  return (
    <g>
      {rows.map((r) => (
        <g key={r.y}>
          <Mark x={170} y={r.y} d={r.d} color={r.color} r={3.4} width={0.9} />
          <Bar x={176.5} y={r.y - 1.1} w={r.w} h={2.2} fill={p.deep} opacity={0.2} />
        </g>
      ))}
    </g>
  );
}

/** What it adds up to: mastery, which a review raises and time away lowers. */
function Mastery({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Card x={95} y={128} w={52} h={20} r={5} p={p} u={u} lift="lift" />
      <Label x={100} y={136} size={4.6} ls={ls} fill={p.muted} weight={700} spacing={0.4}>
        MASTERY
      </Label>
      <path d="M129.6 135.6 131.6 132.6 133.6 135.6Z" fill={p.green} />
      <path d="M129.6 136.8 131.6 139.8 133.6 136.8Z" fill={p.coral} fillOpacity={p.fo(0.8)} />
      <Label x={142} y={136.3} size={6} ls={ls} fill={p.deep} anchor="end" weight={700}>
        64
      </Label>
      <rect x="100" y="141.2" width="42" height="2.6" rx={p.r(1.3)} fill={p.night} fillOpacity={p.fo(0.08)} />
      <rect x="100" y="141.2" width={42 * 0.64} height="2.6" rx={p.r(1.3)} fill={p.green} />
    </g>
  );
}

export function ApproachMotif({ ls, p, u }: MotifProps) {
  const t = LEAVES.map((l) => tip(l.x, l.y, l.rot, l.s));
  // card edge → leaf tip: struggle and recall feed the left leaves, feedback and spacing the right
  const threads = [
    { from: { x: 82, y: 112 }, to: t[0] },
    { from: { x: 161, y: 108 }, to: t[1] },
    { from: { x: 82, y: 56 }, to: t[2] },
    { from: { x: 161, y: 56 }, to: t[3] },
  ];
  return (
    <g>
      <circle cx={SX} cy={86} r="38" fill={p.paper} fillOpacity={p.fo(0.4)} />
      <g fill="none" stroke={p.deep} strokeOpacity={p.so(0.32)} strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} strokeDasharray="1.8 1.6">
        {threads.map(({ from, to }) => {
          const mx = (from.x + to.x) / 2;
          return <path key={from.y + from.x} d={`M${from.x} ${from.y}C${mx} ${from.y} ${mx} ${to.y} ${to.x} ${to.y}`} />;
        })}
      </g>
      <Sapling p={p} />
      <Practice x={24} y={34} h={44} title="Recall" ls={ls} p={p} u={u}>
        <Recall ls={ls} p={p} />
      </Practice>
      <Practice x={161} y={34} h={44} title="Space it" ls={ls} p={p} u={u}>
        <SpaceIt ls={ls} p={p} />
      </Practice>
      <Practice x={24} y={88} h={52} title="Struggle first" ls={ls} p={p} u={u}>
        <Struggle ls={ls} p={p} />
      </Practice>
      <Practice x={161} y={88} h={52} title="Feedback" ls={ls} p={p} u={u}>
        <Feedback p={p} />
      </Practice>
      <Mastery ls={ls} p={p} u={u} />
    </g>
  );
}
