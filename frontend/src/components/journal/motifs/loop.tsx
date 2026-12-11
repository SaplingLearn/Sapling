/**
 * The learning loop: the tutor teaches a concept, poses a check, grades the
 * answer against a rubric and decides what comes next, around and around
 * the concept in the middle, whose mastery ring moves as the evidence comes
 * in. On the right, the check itself, and the hint ladder that is the
 * article's promise: help steps up a rung at a time, and the top rung is
 * still a step to work, never the answer handed over.
 */

import { useLook } from '../styles';

import { Bar, Card, Chip, fixed, Label, Lock, MARK, Mark, Ring } from './shared';
import type { MotifProps } from './types';

const CX = 76;
const CY = 92;
const R = 35;
/** Degrees of arc left clear around each stage pill. */
const GAP = 24;

const STAGES = [
  { word: 'Teach', deg: -90 },
  { word: 'Check', deg: 0 },
  { word: 'Grade', deg: 90 },
  { word: 'Decide', deg: 180 },
];

/** A point on the cycle. Rounded: the art is drawn on the server and again
 *  in the browser, and two engines' cosines differ in their last digit,
 *  which React reports as a hydration mismatch on every load. */
function at(deg: number, r = R) {
  const a = (deg * Math.PI) / 180;
  return { x: fixed(CX + r * Math.cos(a)), y: fixed(CY + r * Math.sin(a)) };
}

/** One leg of the cycle, clockwise from a stage to the next, with its arrowhead. */
function Leg({ from, color }: { from: number; color: string }) {
  const p = useLook();
  const a = at(from + GAP);
  const b = at(from + 90 - GAP);
  const head = from + 90 - GAP;
  return (
    <g>
      <path d={`M${a.x} ${a.y}A${R} ${R} 0 0 1 ${b.x} ${b.y}`} fill="none" stroke={color} strokeWidth={p.sw(1.1)} strokeLinecap={p.cap} />
      <path d="M-2 -2.2 0.4 0 -2 2.2" transform={`translate(${b.x} ${b.y}) rotate(${head + 90})`} fill="none" stroke={color} strokeWidth={p.sw(1.1)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
    </g>
  );
}

function Cycle({ ls, p, u }: MotifProps) {
  return (
    <g>
      <circle cx={CX} cy={CY} r={R + 12} fill={p.paper} fillOpacity={p.fo(0.45)} stroke={p.deep} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.6)} />
      <circle cx={CX} cy={CY} r={R} fill="none" stroke={p.deep} strokeOpacity={p.so(0.1)} strokeWidth={p.sw(3.5)} />
      {STAGES.map((s) => (
        <Leg key={s.word} from={s.deg} color={p.deep} />
      ))}
      {/* the concept at the centre, its mastery moving: the new evidence is the bright arc */}
      <circle cx={CX} cy={CY} r="16.5" fill={p.paper} filter={`url(#${u}-shadow)`} />
      <Ring cx={CX} cy={CY} r={13.5} frac={0.58} color={p.green} width={2.4} p={p} />
      <Ring cx={CX} cy={CY} r={13.5} frac={0.46} color={p.amber} width={2.4} p={p} />
      <Label x={CX} y={CY + 0.4} size={8} ls={ls} fill={p.deep} anchor="middle" weight={700} mid>
        58
      </Label>
      <Chip x={CX + 14.5} y={CY + 12.7} text="+12" size={5} ls={ls} color={p.green} solid textColor={p.paper} anchor="middle" />
      {STAGES.map((s, i) => {
        const c = at(s.deg);
        const active = i === 1;
        // the pills hug their text, which is drawn smaller at the hero
        const w = 16 + 14 * ls;
        const h = 6 + 6 * ls;
        return (
          <g key={s.word}>
            <rect x={c.x - w / 2} y={c.y - h / 2} width={w} height={h} rx={h / 2} fill={active ? p.green : p.paper} filter={`url(#${u}-lift)`} />
            <Label x={c.x} y={c.y + 0.3} size={6.2} ls={ls} fill={active ? p.paper : p.deep} anchor="middle" weight={600} mid>
              {s.word}
            </Label>
          </g>
        );
      })}
    </g>
  );
}

/** The check the tutor posed, the answer graded against its rubric, and the hint ladder. */
function CheckCard({ ls, p, u }: MotifProps) {
  const rungs = [
    { word: 'Nudge', state: 'used' },
    { word: 'Hint', state: 'next' },
    { word: 'Step', state: 'locked' },
  ] as const;
  return (
    <g>
      <Card x={130} y={34} w={91} h={112} r={9} p={p} u={u} />
      <Chip x={136} y={44.6} text="CHECK" size={5.2} ls={ls} color={p.green} />
      <Label x={215} y={44.8} size={5.2} ls={ls} fill={p.muted} anchor="end" weight={600} mid>
        Recursion
      </Label>
      <Label x={137} y={60} size={5.8} ls={ls} fill={p.ink} weight={600}>
        When does recursion stop?
      </Label>
      {/* the answer, graded against the rubric */}
      <rect x="136" y="66" width="79" height="22" rx={p.r(4)} fill={p.night} fillOpacity={p.fo(0.03)} stroke={p.night} strokeOpacity={p.so(0.12)} strokeWidth={p.sw(0.6)} />
      <Bar x={141} y={71.5} w={56} h={2.4} fill={p.deep} opacity={0.3} />
      <Bar x={141} y={77.5} w={38} h={2.4} fill={p.deep} opacity={0.3} />
      <rect x="180.5" y="76.4" width="0.8" height="4.6" fill={p.deep} />
      <Label x={137} y={99} size={5} ls={ls} fill={p.muted} weight={700} spacing={0.4}>
        RUBRIC
      </Label>
      <Mark x={172} y={97.4} d={MARK.check} color={p.green} r={3.6} width={1} />
      <Mark x={182} y={97.4} d={MARK.check} color={p.green} r={3.6} width={1} />
      <Mark x={192} y={97.4} d={MARK.wave} color={p.amber} r={3.6} width={1} />
      <line x1="136" y1="105" x2="215" y2="105" stroke={p.night} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.5)} />
      {/* help steps up a rung at a time; no rung is the answer */}
      <Label x={137} y={114} size={5} ls={ls} fill={p.muted} weight={700} spacing={0.4}>
        HINTS
      </Label>
      {rungs.map((r, i) => {
        const x = 137 + i * 26;
        const top = 131 - i * 7;
        const h = 140 - top;
        const used = r.state === 'used';
        const next = r.state === 'next';
        return (
          <g key={r.word}>
            <rect
              x={x}
              y={top}
              width="24"
              height={h}
              rx={p.r(3)}
              fill={used ? p.green : next ? p.amber : p.night}
              fillOpacity={p.fo(used ? 0.85 : next ? 0.18 : 0.04)}
              stroke={next ? p.amber : used ? 'none' : p.night}
              strokeOpacity={p.so(next ? 0.9 : 0.22)}
              strokeWidth={p.sw(0.6)}
              strokeDasharray={r.state === 'locked' ? '1.6 1.2' : undefined}
            />
            <Label x={x + 12} y={top + 5.4} size={5.2} ls={ls} fill={used ? p.paper : next ? p.amber : p.muted} anchor="middle" weight={700} mid>
              {r.word}
            </Label>
            {r.state === 'locked' && <Lock x={x + 12} y={top + 13.6} s={0.9} color={p.grey} />}
          </g>
        );
      })}
    </g>
  );
}

export function LoopMotif({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Cycle ls={ls} p={p} u={u} />
      <CheckCard ls={ls} p={p} u={u} />
    </g>
  );
}
