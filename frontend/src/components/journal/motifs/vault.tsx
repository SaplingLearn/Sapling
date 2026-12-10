/**
 * Encryption, per field and per cell. A note, a chat message and a document
 * each pass a seal on the way in, and land as ciphertext in their own row.
 * The link between a row's id and its sealed value is the point: a value is
 * bound to the one cell it was written for, so moved anywhere else it does
 * not open. Calm and orderly on purpose; this is a filing cabinet, not a
 * heist.
 */

import type { Look } from '../styles';

import { Bar, Card, Chip, Label, Lock } from './shared';
import type { MotifProps } from './types';

const ROWS = [60, 92, 124];

/** Ciphertext as a strip of uneven blocks, the same pattern offset per row. */
const BLOCKS = [3, 5, 2, 4, 6, 2, 3, 5, 4, 2, 3, 6, 2, 4, 3, 5, 2, 3];

function Cipher({ x, y, w, seed, p }: { x: number; y: number; w: number; seed: number; p: Look }) {
  const out: React.JSX.Element[] = [];
  let at = x;
  for (let i = 0; at < x + w; i++) {
    const bw = Math.min(BLOCKS[(i + seed) % BLOCKS.length], x + w - at);
    out.push(<rect key={i} x={at} y={y} width={bw} height="2.4" rx={p.r(0.8)} fill={p.deep} fillOpacity={p.fo((i + seed) % 3 === 0 ? 0.34 : 0.18)} />);
    at += bw + 1.2;
  }
  return <g>{out}</g>;
}

/** The three kinds of plaintext, each with its own glyph. */
function Source({ kind, y, ls, p, u }: { kind: 'Note' | 'Chat' | 'Doc'; y: number } & MotifProps) {
  return (
    <g>
      <Card x={24} y={y - 12} w={46} h={24} r={5} p={p} u={u} />
      <g transform={`translate(32 ${y - 3})`} fill="none" stroke={p.green} strokeWidth={p.sw(0.8)} strokeLinejoin={p.join} strokeLinecap={p.cap}>
        {kind === 'Note' && <path d="M-3 -3.4H2L3 -2.4V3.4H-3ZM-1.6 -1H1.4M-1.6 1H0.6" />}
        {kind === 'Chat' && <path d="M-3.4 -3H3.4V1.8H-0.6L-2.4 3.6V1.8H-3.4Z" />}
        {kind === 'Doc' && <path d="M-2.8 -3.6H1L2.8 -1.8V3.6H-2.8ZM1 -3.6V-1.8H2.8" />}
      </g>
      <Label x={38.5} y={y - 3} size={5.6} ls={ls} fill={p.deep} weight={700} mid>
        {kind}
      </Label>
      <Bar x={29} y={y + 4} w={34} h={2.2} fill={p.deep} opacity={0.22} />
    </g>
  );
}

export function VaultMotif({ ls, p, u }: MotifProps) {
  const kinds = ['Note', 'Chat', 'Doc'] as const;
  return (
    <g>
      {/* the way in: each field passes its own seal */}
      {ROWS.map((y) => (
        <g key={y}>
          <line x1="70" y1={y} x2="112" y2={y} stroke={p.deep} strokeOpacity={p.so(0.3)} strokeWidth={p.sw(0.8)} strokeDasharray="1.8 1.6" />
          <circle cx="88" cy={y} r="5.6" fill={p.paper} filter={`url(#${u}-lift)`} />
          <Lock x={88} y={y + 0.4} s={0.95} color={p.deep} />
        </g>
      ))}
      {kinds.map((k, i) => (
        <Source key={k} kind={k} y={ROWS[i]} ls={ls} p={p} u={u} />
      ))}
      {/* the table: one row, one id, one sealed value bound to it */}
      <Card x={104} y={32} w={117} h={112} r={8} p={p} u={u} />
      <Label x={111} y={42} size={4.8} ls={ls} fill={p.muted} weight={700} spacing={0.5}>
        ROW
      </Label>
      <Label x={142} y={42} size={4.8} ls={ls} fill={p.muted} weight={700} spacing={0.5}>
        SEALED VALUE
      </Label>
      <line x1="108" y1="46" x2="217" y2="46" stroke={p.night} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.5)} />
      {ROWS.map((y, i) => (
        <g key={y}>
          {i > 0 && <line x1="108" y1={y - 16} x2="217" y2={y - 16} stroke={p.night} strokeOpacity={p.so(0.06)} strokeWidth={p.sw(0.5)} />}
          <Chip x={110} y={y} text={`#${17 + i}`} size={5.2} ls={ls} color={p.deep} />
          {/* the binding: the id and the value, linked */}
          <g transform={`translate(134 ${y})`} fill="none" stroke={p.green} strokeWidth={p.sw(0.8)}>
            <rect x="-4" y="-1.6" width="5" height="3.2" rx={p.r(1.6)} />
            <rect x="-1" y="-1.6" width="5" height="3.2" rx={p.r(1.6)} />
          </g>
          <rect x="141" y={y - 8} width="74" height="16" rx={p.r(4)} fill={p.green} fillOpacity={p.fo(0.06)} stroke={p.green} strokeOpacity={p.so(0.3)} strokeWidth={p.sw(0.6)} />
          <Cipher x={146} y={y - 3.6} w={54} seed={i * 5} p={p} />
          <Cipher x={146} y={y + 1.4} w={38} seed={i * 5 + 3} p={p} />
          <Lock x={208.5} y={y + 0.2} s={0.9} color={p.green} />
        </g>
      ))}
    </g>
  );
}
