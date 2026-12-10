/**
 * Canopy, the team's own map: linked notes on one board, each saying how
 * settled it is. The states are the article's point. Live notes are built
 * on; a staged one was proposed by whoever did the work (here an agent) and
 * waits for a person to promote it; a draft is a question still open. The
 * shipped log on the right is the running record of what each of us landed.
 */

import type { Look } from '../styles';

import { Bar, Card, Label } from './shared';
import type { MotifProps } from './types';

type State = 'live' | 'staged' | 'draft';

function stateLook(p: Look, state: State) {
  return {
    live: { color: p.green, word: 'Live' },
    staged: { color: p.amber, word: 'Staged' },
    draft: { color: p.grey, word: 'Draft' },
  }[state];
}

interface Note {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  state: State;
  bars: number[];
}

const NOTES: Note[] = [
  { x: 30, y: 40, w: 66, h: 38, title: 'Mastery can drop', state: 'live', bars: [52, 40] },
  { x: 108, y: 38, w: 58, h: 34, title: 'Roadmap', state: 'live', bars: [42] },
  { x: 104, y: 88, w: 66, h: 40, title: 'Cite the slide', state: 'staged', bars: [50, 34] },
  { x: 30, y: 94, w: 60, h: 36, title: 'Open question', state: 'draft', bars: [36] },
];

function NoteCard({ n, ls, p, u }: { n: Note } & MotifProps) {
  const look = stateLook(p, n.state);
  const settled = n.state === 'live';
  const chipW = 7 + look.word.length * 3 * ls;
  return (
    <g>
      {n.state === 'draft' ? (
        <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={p.r(6)} fill={p.paper} fillOpacity={p.fo(0.45)} stroke={p.night} strokeOpacity={p.so(0.25)} strokeWidth={p.sw(0.6)} strokeDasharray="2.4 2" />
      ) : (
        <Card x={n.x} y={n.y} w={n.w} h={n.h} p={p} u={u} stroke={settled ? undefined : p.amber} dash={settled ? undefined : '2.6 1.8'} />
      )}
      <Label x={n.x + 5.5} y={n.y + 9} size={5.8} ls={ls} fill={settled ? p.deep : p.ink} weight={700}>
        {n.title}
      </Label>
      {n.bars.map((w, i) => (
        <Bar key={i} x={n.x + 5.5} y={n.y + 13.5 + i * 5} w={w} h={2.2} fill={settled ? p.deep : p.night} opacity={settled ? 0.18 : 0.12} />
      ))}
      <rect x={n.x + 5} y={n.y + n.h - 10.5} width={chipW} height="6.6" rx={p.r(3.3)} fill={look.color} fillOpacity={p.fo(0.16)} />
      <circle cx={n.x + 8.6} cy={n.y + n.h - 7.2} r="1.5" fill={look.color} />
      <Label x={n.x + 11.6} y={n.y + n.h - 7} size={4.8} ls={ls} fill={n.state === 'draft' ? p.muted : look.color} weight={700} mid>
        {look.word}
      </Label>
    </g>
  );
}

/** The running log of what each of us shipped. */
function ShippedLog({ ls, p, u }: MotifProps) {
  const who = [p.deep, p.mid, p.amber, p.green, p.deep, p.mid];
  return (
    <g>
      <Card x={180} y={38} w={38} h={102} r={6} p={p} u={u} />
      <Label x={185} y={47.5} size={5.6} ls={ls} fill={p.deep} weight={700}>
        Shipped
      </Label>
      {who.map((c, i) => (
        <g key={i}>
          <circle cx="187.5" cy={58 + i * 13} r="2.8" fill={c} fillOpacity={p.fo(0.85)} />
          <Bar x={193} y={55.6 + i * 13} w={[19, 15, 18, 13, 17, 12][i]} h={2} fill={p.deep} opacity={0.22} />
          <Bar x={193} y={59.4 + i * 13} w={[12, 16, 10, 14, 9, 13][i]} h={1.8} fill={p.deep} opacity={0.11} />
        </g>
      ))}
    </g>
  );
}

export function CanopyMotif({ ls, p, u }: MotifProps) {
  return (
    <g>
      <rect x="22" y="30" width="200" height="118" rx={p.r(10)} fill={p.paper} fillOpacity={p.fo(0.4)} stroke={p.deep} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.6)} />
      {/* links first, so the cards sit on them */}
      <g fill="none" strokeWidth={p.sw(0.8)} strokeLinecap={p.cap}>
        <path d="M96 56C101 56 103 54 108 54" stroke={p.deep} strokeOpacity={p.so(0.4)} />
        <path d="M137 72V88" stroke={p.deep} strokeOpacity={p.so(0.4)} />
        <path d="M80 78C82 96 92 104 104 106" stroke={p.amber} strokeOpacity={p.so(0.7)} strokeDasharray="2 1.6" />
        <path d="M60 94V78" stroke={p.night} strokeOpacity={p.so(0.25)} strokeDasharray="2 1.6" />
        <path d="M166 54C172 54 174 56 180 56" stroke={p.deep} strokeOpacity={p.so(0.25)} />
      </g>
      {[
        [96, 56],
        [108, 54],
        [137, 72],
        [137, 88],
        [104, 106],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill={p.deep} fillOpacity={p.fo(0.55)} />
      ))}
      {NOTES.map((n) => (
        <NoteCard key={n.title} n={n} ls={ls} p={p} u={u} />
      ))}
      {/* proposed by an agent... */}
      <g transform="translate(164 94)">
        <circle r="4.2" fill={p.paper} stroke={p.amber} strokeWidth={p.sw(0.6)} />
        <path d="M0 -2.4Q0.4 -0.4 2.4 0Q0.4 0.4 0 2.4Q-0.4 0.4 -2.4 0Q-0.4 -0.4 0 -2.4Z" fill={p.amber} />
      </g>
      {/* ...and only a person can promote it */}
      <g transform="translate(166 126)">
        <circle r="5.4" fill={p.paper} filter={`url(#${u}-lift)`} />
        <circle cy="-1.4" r="1.6" fill={p.deep} fillOpacity={p.fo(0.75)} />
        <path d="M-2.9 2.9C-2.4 0.4 2.4 0.4 2.9 2.9Z" fill={p.deep} fillOpacity={p.fo(0.75)} />
        <circle cx="4.2" cy="-3.8" r="2.4" fill={p.green} />
        <path d="M4.2 -2.6V-5M3.2 -4.1 4.2 -5.1 5.2 -4.1" fill="none" stroke={p.paper} strokeWidth={p.sw(0.6)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      </g>
      <g transform="translate(60 112)">
        <Label x={18} y={1} size={9} ls={Math.max(ls, 0.8)} fill={p.grey} anchor="middle" weight={700} mid>
          ?
        </Label>
      </g>
      <ShippedLog ls={ls} p={p} u={u} />
    </g>
  );
}
