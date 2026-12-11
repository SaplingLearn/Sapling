/**
 * How the tutor is grounded in your course. On the left, what the course
 * context is built from: the syllabus, the lecture slides, the catalog's
 * description and course material classmates shared. They pool into one
 * course context in the middle, and the tutor's answer on the right cites
 * the passage it stands on. Below the sources, the one thing that never
 * joins the pool: your own problem set, graded work, kept private.
 */

import type { Look } from '../styles';

import { Bar, Card, Chip, Label, Lock } from './shared';
import type { MotifProps } from './types';

type Kind = 'syllabus' | 'slides' | 'catalog' | 'shared';

/** Each source's glyph, drawn around (0, 0). */
const GLYPH: Record<Kind, string> = {
  syllabus: 'M-2.8 -3.6H1L2.8 -1.8V3.6H-2.8ZM1 -3.6V-1.8H2.8M-1.4 0H1.4M-1.4 1.8H0.8',
  slides: 'M-3.6 -3H3.6V1.8H-3.6ZM0 1.8V3.6M-1.6 3.6H1.6M-1.2 -0.9 1.4 -0.6',
  catalog: 'M0 -2.2C-1.2 -3.2 -2.6 -3.4 -3.6 -3.2V2.8C-2.6 2.6 -1.2 2.8 0 3.6C1.2 2.8 2.6 2.6 3.6 2.8V-3.2C2.6 -3.4 1.2 -3.2 0 -2.2ZM0 -2.2V3.6',
  shared: 'M-1.4 -1.6A1.4 1.4 0 1 0 -1.39 -1.6ZM-4 3.4C-4 1.4 -2.8 0.4 -1.4 0.4S1.2 1.4 1.2 3.4M2 -2A1.2 1.2 0 1 0 2.01 -2M2.2 0.6C3.4 0.6 4.2 1.6 4.2 3.2',
};

function sources(p: Look) {
  return [
    { kind: 'syllabus', title: 'Syllabus', sub: 'Weeks 1–14', color: p.deep },
    { kind: 'slides', title: 'Lecture 7', sub: 'Slides', color: p.green },
    { kind: 'catalog', title: 'Catalog', sub: 'Description', color: p.mid },
    { kind: 'shared', title: 'Classmates', sub: 'Shared notes', color: p.amber },
  ] as const;
}

/** Card tops in the source column. */
const TOPS = [34, 56, 78, 100];
const H = 18;

function Source({ y, kind, title, sub, color, ls, p, u }: { y: number; kind: Kind; title: string; sub: string; color: string } & MotifProps) {
  return (
    <g>
      <Card x={24} y={y} w={52} h={H} r={4.5} p={p} u={u} />
      <circle cx="31.5" cy={y + H / 2} r="4.8" fill={color} fillOpacity={p.fo(0.12)} />
      <path d={GLYPH[kind]} transform={`translate(31.5 ${y + H / 2})`} fill="none" stroke={color} strokeWidth={p.sw(0.7)} strokeLinejoin={p.join} strokeLinecap={p.cap} />
      <Label x={39} y={y + 7.6} size={5.4} ls={ls} fill={p.deep} weight={700}>
        {title}
      </Label>
      <Label x={39} y={y + 13.8} size={4.4} ls={ls} fill={p.muted} weight={500}>
        {sub}
      </Label>
    </g>
  );
}

/** Graded work: always private, so its thread stops at a lock short of the pool. */
function Pset({ ls, p, u }: MotifProps) {
  const y = 126;
  return (
    <g>
      <Card x={24} y={y} w={52} h={H} r={4.5} p={p} u={u} stroke={p.grey} dash="1.6 1.2" lift="none" />
      <path d="M-2.8 -3.6H1L2.8 -1.8V3.6H-2.8ZM1 -3.6V-1.8H2.8" transform={`translate(31.5 ${y + H / 2})`} fill="none" stroke={p.muted} strokeWidth={p.sw(0.7)} strokeLinejoin={p.join} />
      <Label x={39} y={y + 7.6} size={5.4} ls={ls} fill={p.ink} weight={700}>
        Your pset
      </Label>
      <Label x={39} y={y + 13.8} size={4.4} ls={ls} fill={p.muted} weight={500}>
        Kept private
      </Label>
      <line x1="76" y1={y + H / 2} x2="83" y2={y + H / 2} stroke={p.grey} strokeWidth={p.sw(0.8)} strokeDasharray="1.6 1.4" strokeLinecap={p.cap} />
      <circle cx="88.5" cy={y + H / 2} r="4.6" fill={p.paper} filter={`url(#${u}-lift)`} />
      <Lock x={88.5} y={y + H / 2 + 0.4} s={0.85} color={p.muted} />
      <Label x={96} y={y + H / 2} size={4.6} ls={ls} fill={p.muted} weight={600} mid>
        Not shared
      </Label>
    </g>
  );
}

/** The course context: the pooled passages, each tagged with where it came from. */
function Pool({ ls, p, u }: MotifProps) {
  const src = sources(p);
  const rows = [
    { color: src[0].color, w: 30 },
    { color: src[1].color, w: 34, cited: true },
    { color: src[2].color, w: 26 },
    { color: src[3].color, w: 32 },
    { color: src[1].color, w: 24 },
  ];
  return (
    <g>
      <Card x={92} y={36} w={58} h={86} r={7} p={p} u={u} />
      <Label x={98} y={45.5} size={4.4} ls={ls} fill={p.muted} weight={700} spacing={0.2}>
        COURSE CONTEXT
      </Label>
      <Label x={98} y={55.5} size={7.2} ls={ls} fill={p.deep} weight={700}>
        CS 112
      </Label>
      {rows.map((r, i) => {
        const y = 64 + i * 8.6;
        return (
          <g key={y}>
            {r.cited && <rect x="95" y={y - 3.4} width="52" height="7.2" rx={p.r(2.4)} fill={p.green} fillOpacity={p.fo(0.12)} />}
            <circle cx="99.5" cy={y + 0.2} r="1.7" fill={r.color} fillOpacity={p.fo(i === 4 ? 0.6 : 1)} />
            <Bar x={103.5} y={y - 1} w={r.w} h={2.2} fill={p.deep} opacity={r.cited ? 0.4 : 0.2} />
          </g>
        );
      })}
      {/* the pool is the class's: everything in it was shareable */}
      <line x1="98" y1="104.5" x2="144" y2="104.5" stroke={p.night} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.5)} />
      <path d={GLYPH.shared} transform="translate(102.5 113) scale(0.8)" fill="none" stroke={p.muted} strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} />
      <Label x={108} y={113} size={4.6} ls={ls} fill={p.muted} weight={600} mid>
        Shared pool
      </Label>
    </g>
  );
}

/** The question, and the tutor's answer citing the lecture it came from. */
function Answer({ ls, p, u }: MotifProps) {
  return (
    <g>
      {/* the student's question */}
      <g fill={p.green} filter={`url(#${u}-lift)`}>
        <rect x="171" y="35" width="47" height="14" rx={p.r(7)} />
        <path d="M208 47L218.5 53L213 45Z" />
      </g>
      <Label x={194.5} y={42.2} size={5.4} ls={ls} fill={p.paper} anchor="middle" weight={600} mid>
        Why O(log n)?
      </Label>
      {/* the tutor's answer, with its tail on the left */}
      <path d="M163 66A6 6 0 0 1 169 60H213A6 6 0 0 1 219 66V118A6 6 0 0 1 213 124H169L161 130L163 120Z" fill={p.paper} filter={`url(#${u}-shadow)`} />
      <circle cx="170.5" cy="68.5" r="3.6" fill={p.green} fillOpacity={p.fo(0.15)} />
      <path d="M170.5 70.4C169 68.4 169.4 66.6 171.8 66.2C172.3 68.2 171.8 69.6 170.5 70.4Z" fill={p.green} />
      <Label x={176.5} y={68.8} size={5.2} ls={ls} fill={p.deep} weight={700} mid>
        Tutor
      </Label>
      <Bar x={168} y={78} w={44} h={2.2} fill={p.deep} opacity={0.24} />
      <Bar x={168} y={84} w={38} h={2.2} fill={p.deep} opacity={0.24} />
      <rect x="166.5" y="88.2" width="34" height="5.8" rx={p.r(1.6)} fill={p.green} fillOpacity={p.fo(0.14)} />
      <Bar x={168} y={90} w={31} h={2.2} fill={p.green} opacity={0.7} />
      <Bar x={168} y={96} w={40} h={2.2} fill={p.deep} opacity={0.24} />
      <Bar x={168} y={102} w={26} h={2.2} fill={p.deep} opacity={0.24} />
      <Chip x={168} y={112.5} text="from Lecture 7" size={4.6} ls={ls} color={p.green} />
    </g>
  );
}

export function ContextMotif({ ls, p, u }: MotifProps) {
  const src = sources(p);
  return (
    <g>
      {/* every source pools into the course context */}
      <g fill="none" strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} strokeDasharray="1.8 1.6">
        {TOPS.map((top, i) => {
          const y = top + H / 2;
          const to = 66 + i * 8.6;
          return <path key={top} d={`M76 ${y}C86 ${y} 84 ${to} 94 ${to}`} stroke={src[i].color} strokeOpacity={p.so(0.5)} />;
        })}
        {/* the cited passage, on to the answer */}
        <path d="M150 72.6C157 72.6 156 91 166 91" stroke={p.green} strokeOpacity={p.so(0.7)} />
      </g>
      {src.map((s, i) => (
        <Source key={s.kind} y={TOPS[i]} kind={s.kind} title={s.title} sub={s.sub} color={s.color} ls={ls} p={p} u={u} />
      ))}
      <Pset ls={ls} p={p} u={u} />
      <Pool ls={ls} p={p} u={u} />
      <Answer ls={ls} p={p} u={u} />
    </g>
  );
}
