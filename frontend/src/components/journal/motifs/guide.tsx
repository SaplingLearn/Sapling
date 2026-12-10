/**
 * A study guide for one exam, assembled from the student's own library.
 * On the left, what it reads: the uploaded lectures and the quiz where the
 * mistakes were. On the right, the guide: sections by concept, the weak
 * spots the quiz exposed marked in the margin and highlighted in the text,
 * and a check question inside the guide that only moves mastery once it is
 * answered.
 */

import { useLook } from '../styles';

import { Bar, Card, Chip, Label, MARK, Mark } from './shared';
import type { MotifProps } from './types';

/** The uploaded lectures, two slides deep. */
function Lectures({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Card x={32} y={34} w={46} h={30} r={3.5} p={p} u={u} lift="lift" />
      <Card x={26} y={40} w={46} h={30} r={3.5} p={p} u={u} />
      <rect x="26.3" y="40.3" width="45.4" height="7" rx={p.r(3.2)} fill={p.deep} fillOpacity={p.fo(0.12)} />
      <Label x={30} y={44} size={4.8} ls={ls} fill={p.deep} weight={700} mid>
        Lecture 7
      </Label>
      <Bar x={30} y={52} w={22} h={2} fill={p.deep} opacity={0.2} />
      <Bar x={30} y={57} w={16} h={2} fill={p.deep} opacity={0.14} />
      {/* a slide's diagram: a little tree */}
      <g stroke={p.deep} strokeOpacity={p.so(0.35)} strokeWidth={p.sw(0.6)}>
        <line x1="62" y1="53" x2="57.5" y2="60" />
        <line x1="62" y1="53" x2="66.5" y2="60" />
      </g>
      <circle cx="62" cy="53" r="2" fill={p.green} />
      <circle cx="57.5" cy="60" r="1.7" fill={p.amber} />
      <circle cx="66.5" cy="60" r="1.7" fill={p.green} fillOpacity={p.fo(0.6)} />
    </g>
  );
}

/** The quiz, with the two answers that went wrong. */
function QuizMistakes({ ls, p, u }: MotifProps) {
  const rows = [
    { y: 101, mark: MARK.cross, color: p.coral, w: 26 },
    { y: 111, mark: MARK.check, color: p.green, w: 20 },
    { y: 121, mark: MARK.cross, color: p.coral, w: 24 },
  ];
  return (
    <g>
      <Card x={26} y={82} w={52} h={48} r={5} p={p} u={u} />
      <Label x={31} y={91} size={5.6} ls={ls} fill={p.deep} weight={700}>
        Quiz 3
      </Label>
      <Label x={73} y={91} size={5} ls={ls} fill={p.coral} anchor="end" weight={700}>
        2 missed
      </Label>
      {rows.map((r) => (
        <g key={r.y}>
          <Mark x={34} y={r.y} d={r.mark} color={r.color} r={3.4} width={0.9} />
          <Bar x={40.5} y={r.y - 1.1} w={r.w} h={2.2} fill={p.deep} opacity={0.2} />
        </g>
      ))}
    </g>
  );
}

/** The check question inside the guide: unanswered, so its answer is withheld. */
function CheckBox({ ls, p }: Pick<MotifProps, 'ls' | 'p'>) {
  return (
    <g>
      <rect x="106" y="81" width="104" height="27" rx={p.r(5)} fill={p.green} fillOpacity={p.fo(0.07)} stroke={p.green} strokeOpacity={p.so(0.35)} strokeWidth={p.sw(0.6)} />
      <Label x={111} y={88.6} size={4.8} ls={ls} fill={p.green} weight={700} spacing={0.4}>
        CHECK
      </Label>
      <Bar x={113 + 19 * ls} y={86.6} w={52} h={2.2} fill={p.deep} opacity={0.3} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <circle cx={113 + i * 33} cy="100" r="2.2" fill={p.paper} stroke={p.deep} strokeOpacity={p.so(0.4)} strokeWidth={p.sw(0.6)} />
          <Bar x={117.5 + i * 33} y={98.9} w={[18, 21, 15][i]} h={2.2} fill={p.deep} opacity={0.18} />
        </g>
      ))}
    </g>
  );
}

/** A marker pass over part of a line, over the line's own bar. */
function Highlight({ x, y, w, color }: { x: number; y: number; w: number; color: string }) {
  const p = useLook();
  return (
    <g>
      <rect x={x - 1.5} y={y - 1.9} width={w + 3} height="6" rx={p.r(1.6)} fill={color} fillOpacity={p.fo(0.22)} />
      <rect x={x} y={y} width={w} height="2.2" rx={p.r(1.1)} fill={color} fillOpacity={p.fo(0.75)} />
    </g>
  );
}

/** The guide itself. */
function Guide({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Card x={98} y={32} w={120} h={116} r={6} p={p} u={u} />
      <Label x={106} y={42} size={4.8} ls={ls} fill={p.muted} weight={700} spacing={0.5}>
        STUDY GUIDE
      </Label>
      <Label x={106} y={52.5} size={7.6} ls={ls} fill={p.deep} weight={700}>
        Midterm 2
      </Label>
      <Chip x={210} y={49.9} text="Mar 19" size={5} ls={ls} color={p.coral} anchor="end" />
      {/* 1: the weak concept, highlighted where the quiz missed it */}
      <Label x={106} y={65} size={6} ls={ls} fill={p.ink} weight={700}>
        1  Recursion
      </Label>
      <Bar x={106} y={69.8} w={96} h={2.2} fill={p.deep} opacity={0.22} />
      <Highlight x={125} y={69.8} w={40} color={p.coral} />
      <Bar x={106} y={75.4} w={72} h={2.2} fill={p.deep} opacity={0.22} />
      <circle cx="102" cy="71" r="1.6" fill={p.coral} />
      <CheckBox ls={ls} p={p} />
      {/* 2: from the lecture slides, one more weak spot */}
      <Label x={106} y={119} size={6} ls={ls} fill={p.ink} weight={700}>
        2  Hashing
      </Label>
      <Chip x={210} y={117} text="from L7" size={4.4} ls={ls} color={p.deep} anchor="end" />
      <Bar x={106} y={124} w={100} h={2.2} fill={p.deep} opacity={0.22} />
      <Bar x={106} y={129.6} w={88} h={2.2} fill={p.deep} opacity={0.22} />
      <Highlight x={140} y={129.6} w={34} color={p.amber} />
      <Bar x={106} y={135.2} w={60} h={2.2} fill={p.deep} opacity={0.22} />
      <circle cx="102" cy="130.8" r="1.6" fill={p.coral} />
    </g>
  );
}

export function GuideMotif({ ls, p, u }: MotifProps) {
  return (
    <g>
      {/* what the guide reads, threaded to where it lands */}
      <g fill="none" strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} strokeDasharray="1.8 1.6">
        <path d="M72 55C86 55 84 117 98 117" stroke={p.deep} strokeOpacity={p.so(0.35)} />
        <path d="M78 101C88 101 88 71 100 71" stroke={p.coral} strokeOpacity={p.so(0.7)} />
        <path d="M78 121C88 121 88 131 100 131" stroke={p.coral} strokeOpacity={p.so(0.7)} />
      </g>
      <Lectures ls={ls} p={p} u={u} />
      <QuizMistakes ls={ls} p={p} u={u} />
      <Guide ls={ls} p={p} u={u} />
    </g>
  );
}
