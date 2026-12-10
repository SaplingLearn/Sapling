/**
 * The forgetting curve, restored at each shipped interval, and (dotted) the
 * decay you keep if nobody reviews. Each review answer sets the next gap:
 * Forgot → ten minutes, Hard → one day, Easy → four days, and each decay is
 * shallower than the last, which is the article's whole argument. The exam
 * line on the right is the other half of it: the schedule has to land
 * inside a semester, with retention still high when the exam arrives.
 */

import { Chip, Label } from './shared';
import type { MotifProps } from './types';

const TOP = 44;
const AXIS = 126;
const X0 = 40;
const EXAM = 206;
/** The last review before the exam. */
const LAST = 186;

/** Review instants (x) and the decay each one restarts. */
const DECAYS = [
  { from: 40, to: 74, low: 102 },
  { from: 74, to: 130, low: 86 },
  { from: 130, to: LAST, low: 68 },
  { from: LAST, to: EXAM, low: 49 },
];

function decay(d: (typeof DECAYS)[number]) {
  const w = d.to - d.from;
  return `C${d.from + w * 0.22} ${TOP + (d.low - TOP) * 0.75} ${d.from + w * 0.55} ${d.low - 2} ${d.to} ${d.low}`;
}

/** The sawtooth: decay, snap back to the top, decay again. */
const CURVE = DECAYS.map((d, i) => `${i === 0 ? `M${d.from} ${TOP}` : `L${d.from} ${TOP}`}${decay(d)}`).join('');

const REVIEWS = [
  { x: 40, answer: 'Forgot', gap: '10 min', tone: 'coral' },
  { x: 74, answer: 'Hard', gap: '1 day', tone: 'amber' },
  { x: 130, answer: 'Easy', gap: '4 days', tone: 'green' },
] as const;

export function SpacingMotif({ ls, p, u }: MotifProps) {
  const area = `${CURVE}L${EXAM} ${AXIS}L${X0} ${AXIS}Z`;
  return (
    <g>
      {/* the plot panel */}
      <rect x="24" y="30" width="200" height="120" rx={p.r(9)} fill={p.paper} fillOpacity={p.fo(0.55)} stroke={p.deep} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.6)} />
      {[65, 86, 107].map((y) => (
        <line key={y} x1={X0} y1={y} x2={EXAM} y2={y} stroke={p.deep} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.5)} />
      ))}
      <line x1={X0} y1={TOP - 4} x2={X0} y2={AXIS} stroke={p.deep} strokeOpacity={p.so(0.3)} strokeWidth={p.sw(0.6)} />
      <line x1={X0} y1={AXIS} x2={EXAM + 4} y2={AXIS} stroke={p.deep} strokeOpacity={p.so(0.3)} strokeWidth={p.sw(0.6)} />
      <g transform={`translate(33 ${(TOP + AXIS) / 2}) rotate(-90)`}>
        <Label x={0} y={0} size={5.4} ls={ls} fill={p.muted} anchor="middle" weight={600} spacing={0.5}>
          RECALL
        </Label>
      </g>
      {/* retention kept by reviewing: the area under the sawtooth */}
      <path d={area} fill={p.green} fillOpacity={p.fo(0.1)} />
      {/* the decay nobody interrupts */}
      <path d={`M74 102C118 115 164 120 ${EXAM} 122`} fill="none" stroke={p.muted} strokeWidth={p.sw(1)} strokeDasharray="1.6 2.4" strokeLinecap={p.cap} opacity={p.so(0.6)} />
      {/* the exam the schedule has to land inside */}
      <line x1={EXAM} y1={TOP - 6} x2={EXAM} y2={AXIS} stroke={p.coral} strokeOpacity={p.so(0.55)} strokeWidth={p.sw(0.8)} strokeDasharray="2 2" />
      <Chip x={EXAM} y={TOP - 8.4} text="Exam" size={5.6} ls={ls} color={p.coral} anchor="middle" />
      <circle cx={EXAM} cy={49.5} r="2.2" fill={p.green} />
      <circle cx={EXAM} cy={122} r="1.8" fill={p.muted} opacity={p.so(0.7)} />
      <path d={CURVE} fill="none" stroke={p.deep} strokeWidth={p.sw(1.7)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      {/* each review snaps recall back; its answer sets the next gap */}
      {REVIEWS.map((r, i) => {
        const next = i < REVIEWS.length - 1 ? REVIEWS[i + 1].x : LAST;
        const color = p[r.tone];
        return (
          <g key={r.x}>
            <line x1={r.x} y1={TOP} x2={r.x} y2={AXIS} stroke={color} strokeOpacity={p.so(0.35)} strokeWidth={p.sw(0.6)} strokeDasharray="1.5 1.5" />
            <circle cx={r.x} cy={TOP} r="4.2" fill={p.paper} filter={`url(#${u}-lift)`} />
            <circle cx={r.x} cy={TOP} r="2.6" fill={color} />
            <Label x={r.x + 6} y={TOP - 4.6} size={6} ls={ls} fill={color} weight={600}>
              {r.answer}
            </Label>
            {/* the gap that answer bought, bracketed under the axis */}
            <path d={`M${r.x + 1.5} ${AXIS + 4}V${AXIS + 6}H${next - 1.5}V${AXIS + 4}`} fill="none" stroke={color} strokeOpacity={p.so(0.7)} strokeWidth={p.sw(0.7)} />
            <Label x={(r.x + next) / 2} y={AXIS + 14} size={6.6} ls={ls} fill={p.ink} anchor="middle" weight={500}>
              {r.gap}
            </Label>
          </g>
        );
      })}
      <circle cx={LAST} cy={TOP} r="4.2" fill={p.paper} filter={`url(#${u}-lift)`} />
      <circle cx={LAST} cy={TOP} r="2.6" fill={p.green} />
    </g>
  );
}
