/**
 * One document in; a dated semester out. The syllabus page has its dated
 * commitments picked out in the colour of the chip each becomes (problem
 * sets amber, quizzes green, the exam coral) and its grading weights read
 * on the same pass; the month on the right is what the upload produced,
 * synced.
 */

import type { Look } from '../styles';

import { Bar, Card, Label } from './shared';
import type { MotifProps } from './types';

type Kind = 'pset' | 'quiz' | 'exam';

function kindColor(p: Look, kind: Kind) {
  return { pset: p.amber, quiz: p.green, exam: p.coral }[kind];
}

const PAGE = 'M28 34H82L94 46V140Q94 144 90 144H28Q24 144 24 140V38Q24 34 28 34Z';

/** The syllabus: title, a schedule with the dated rows found, the grading. */
function Page({ ls, p, u }: MotifProps) {
  const rows: { y: number; kind?: Kind; w: number }[] = [
    { y: 66, kind: 'pset', w: 30 },
    { y: 74, kind: 'quiz', w: 24 },
    { y: 82, w: 32 },
    { y: 90, kind: 'exam', w: 28 },
    { y: 98, kind: 'pset', w: 26 },
  ];
  return (
    <g>
      {/* the page, its top-right corner folded */}
      <path d={PAGE} fill={p.paper} filter={`url(#${u}-shadow)`} />
      <path d={PAGE} fill="none" stroke={p.night} strokeOpacity={p.so(0.1)} strokeWidth={p.sw(0.6)} />
      <path d="M82 34V43Q82 46 85 46H94Z" fill={p.deep} fillOpacity={p.fo(0.1)} stroke={p.night} strokeOpacity={p.so(0.1)} strokeWidth={p.sw(0.6)} strokeLinejoin={p.join} />
      <Label x={30} y={45} size={6.8} ls={ls} fill={p.deep} weight={700}>
        CS 112
      </Label>
      <Bar x={30} y={49} w={34} h={2.2} fill={p.deep} opacity={0.16} />
      <Label x={30} y={61} size={4.8} ls={ls} fill={p.muted} weight={700} spacing={0.5}>
        SCHEDULE
      </Label>
      {rows.map((row) => {
        const color = row.kind ? kindColor(p, row.kind) : undefined;
        return (
          <g key={row.y}>
            {color && <rect x="27.5" y={row.y - 3.2} width="62" height="6.4" rx={p.r(1.8)} fill={color} fillOpacity={p.fo(0.13)} />}
            <rect x="30" y={row.y - 1.5} width="9" height="3" rx={p.r(1.5)} fill={color ?? p.night} fillOpacity={p.fo(color ? 0.85 : 0.14)} />
            <Bar x={42} y={row.y - 1.2} w={row.w} h={2.4} fill={p.deep} opacity={0.24} />
          </g>
        );
      })}
      <Label x={30} y={113} size={4.8} ls={ls} fill={p.muted} weight={700} spacing={0.5}>
        GRADING
      </Label>
      {/* the weights, read on the same pass */}
      <g>
        <rect x="30" y="117" width="23" height="4" fill={p.coral} fillOpacity={p.fo(0.8)} />
        <rect x="53.4" y="117" width="17" height="4" fill={p.amber} fillOpacity={p.fo(0.8)} />
        <rect x="70.8" y="117" width="11" height="4" fill={p.green} fillOpacity={p.fo(0.8)} />
        <rect x="82.2" y="117" width="6" height="4" fill={p.grey} fillOpacity={p.fo(0.6)} />
      </g>
      <Bar x={30} y={127} w={50} h={2.2} fill={p.deep} opacity={0.14} />
      <Bar x={30} y={133} w={38} h={2.2} fill={p.deep} opacity={0.14} />
    </g>
  );
}

const COLS = 5;
const CX = 114;
const CY = 61;
const CW = 20.4;
const CH = 18.6;

/** Day-cell chips: week, weekday, what lands there. */
const CHIPS: { week: number; day: number; kind: Kind; text: string }[] = [
  { week: 0, day: 1, kind: 'pset', text: 'Pset 3' },
  { week: 1, day: 3, kind: 'quiz', text: 'Quiz' },
  { week: 2, day: 2, kind: 'exam', text: 'Exam' },
  { week: 3, day: 0, kind: 'pset', text: 'Pset 4' },
  { week: 3, day: 4, kind: 'quiz', text: 'Quiz' },
];

/** The month the upload produced. */
function Month({ ls, p, u }: MotifProps) {
  const days = 'MTWTF'.split('');
  return (
    <g>
      <Card x={108} y={34} w={114} h={110} r={8} p={p} u={u} />
      <Label x={115} y={46} size={7} ls={ls} fill={p.deep} weight={700}>
        March
      </Label>
      {/* synced */}
      <g transform="translate(209 43.6)">
        <circle r="4.6" fill={p.green} fillOpacity={p.fo(0.14)} />
        <path d="M-2.2 0.4A2.2 2.2 0 0 1 1.8 -1.2M2.2 -0.4A2.2 2.2 0 0 1 -1.8 1.2" fill="none" stroke={p.green} strokeWidth={p.sw(0.75)} strokeLinecap={p.cap} />
        <path d="M1.9 -2.6V-1.1H0.4M-1.9 2.6V1.1H-0.4" fill="none" stroke={p.green} strokeWidth={p.sw(0.75)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      </g>
      {days.map((d, i) => (
        <Label key={i} x={CX + i * CW + (CW - 1.6) / 2} y={56} size={4.8} ls={ls} fill={p.muted} anchor="middle" weight={700}>
          {d}
        </Label>
      ))}
      {Array.from({ length: 4 * COLS }, (_, i) => {
        const x = CX + (i % COLS) * CW;
        const y = CY + Math.floor(i / COLS) * CH;
        return (
          <g key={i}>
            <rect x={x} y={y} width={CW - 1.6} height={CH - 1.6} rx={p.r(2.6)} fill={p.night} fillOpacity={p.fo(0.035)} />
            <Label x={x + 2} y={y + 5} size={3.8} ls={ls} fill={p.muted}>
              {3 + Math.floor(i / COLS) * 7 + (i % COLS)}
            </Label>
          </g>
        );
      })}
      {/* today */}
      <rect x={CX + CW - 0.4} y={CY + CH * 1 - 0.4} width={CW - 0.8} height={CH - 0.8} rx={p.r(3)} fill="none" stroke={p.deep} strokeOpacity={p.so(0.45)} strokeWidth={p.sw(0.6)} />
      {CHIPS.map((c) => {
        const x = CX + c.day * CW;
        const y = CY + c.week * CH;
        const color = kindColor(p, c.kind);
        return (
          <g key={`${c.week}-${c.day}`}>
            <rect x={x + 1.2} y={y + 7.4} width={CW - 4} height="7" rx={p.r(2)} fill={color} filter={`url(#${u}-lift)`} />
            <Label x={x + (CW - 1.6) / 2} y={y + 11.1} size={4.9} ls={ls} fill={p.paper} anchor="middle" weight={700} mid>
              {c.text}
            </Label>
          </g>
        );
      })}
    </g>
  );
}

export function SyllabusMotif({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Page ls={ls} p={p} u={u} />
      {/* the one upload: document in, calendar out */}
      <path d="M95 88H105" stroke={p.deep} strokeOpacity={p.so(0.5)} strokeWidth={p.sw(1.1)} strokeLinecap={p.cap} />
      <path d="M102 85 105.4 88 102 91" fill="none" stroke={p.deep} strokeOpacity={p.so(0.5)} strokeWidth={p.sw(1.1)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      <Month ls={ls} p={p} u={u} />
    </g>
  );
}
