/**
 * TeachBack: you explain, the verdict comes back a piece at a time. The
 * article's own example: explaining an AVL rotation, you nail the direction
 * (highlighted green), wave at subtree reattachment (an amber squiggle) and
 * skip which node becomes the new root (a coral gap where it should be).
 * The verdict panel names each piece, and mastery moves on the result,
 * down this time, because a gap found here is information.
 */

import { Bar, Card, Label, MARK, Mark } from './shared';
import type { MotifProps } from './types';

/** The student's explanation, as text lines with the verdict marked on them. */
function Explanation({ p }: Pick<MotifProps, 'p'>) {
  const x = 44;
  return (
    <g>
      <rect x="38" y="62" width="88" height="56" rx={p.r(7)} fill={p.green} fillOpacity={p.fo(0.08)} stroke={p.green} strokeOpacity={p.so(0.18)} strokeWidth={p.sw(0.5)} />
      {/* covered: the rotation's direction */}
      <rect x={x + 22} y="68.6" width="36" height="5.4" rx={p.r(1.4)} fill={p.green} fillOpacity={p.fo(0.2)} />
      <Bar x={x} y={70} w={76} fill={p.deep} opacity={0.3} />
      <Bar x={x} y={79} w={68} fill={p.deep} opacity={0.3} />
      {/* vague: subtree reattachment, waved at */}
      <Bar x={x} y={88} w={74} fill={p.deep} opacity={0.3} />
      <path d="M76 92.2q2 -1.6 4 0t4 0 4 0 4 0 4 0 4 0 4 0 4 0" fill="none" stroke={p.amber} strokeWidth={p.sw(0.9)} strokeLinecap={p.cap} />
      <Bar x={x} y={98} w={40} fill={p.deep} opacity={0.3} />
      {/* missing: the new root, a gap where the sentence needed it */}
      <rect x={x + 43} y="96.2" width="25" height="6.2" rx={p.r(2)} fill={p.coral} fillOpacity={p.fo(0.08)} stroke={p.coral} strokeWidth={p.sw(0.7)} strokeDasharray="1.6 1.2" />
      <path d={`M${x + 41} 104.4l1.6 -2.6 1.6 2.6`} fill="none" stroke={p.coral} strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
      <Bar x={x} y={108} w={56} fill={p.deep} opacity={0.3} />
    </g>
  );
}

/** The chat: the tutor's prompt, your explanation, the reply box. */
function Chat({ ls, p, u }: MotifProps) {
  return (
    <g>
      <Card x={22} y={32} w={112} h={112} r={9} p={p} u={u} />
      {/* the tutor's prompt */}
      <circle cx="32" cy="44" r="5" fill={p.green} />
      <path d="M29.6 45.6C30.2 42 32.6 40.8 35 41C34.8 43.6 33 45.8 29.6 45.6ZM30 45.2 33 42.4" fill={p.paper} stroke={p.paper} strokeWidth={p.sw(0.5)} strokeLinejoin={p.join} />
      <rect x="40" y="38" width="80" height="12" rx={p.r(6)} fill={p.night} fillOpacity={p.fo(0.05)} />
      <Label x={45} y={44.2} size={6.2} ls={ls} fill={p.ink} weight={500} mid>
        Explain an AVL rotation.
      </Label>
      <Label x={126} y={58} size={5.2} ls={ls} fill={p.muted} anchor="end" weight={600} spacing={0.4}>
        YOU
      </Label>
      <Explanation p={p} />
      {/* the reply box, waiting on the re-explain */}
      <rect x="28" y="126" width="100" height="12" rx={p.r(6)} fill={p.paper} stroke={p.night} strokeOpacity={p.so(0.12)} strokeWidth={p.sw(0.6)} />
      <Bar x={34} y={130.7} w={34} h={2.4} fill={p.night} opacity={0.12} />
      <circle cx="121.5" cy="132" r="4" fill={p.green} />
      <path d="M119.8 132H123.2M121.8 130.4 123.4 132 121.8 133.6" fill="none" stroke={p.paper} strokeWidth={p.sw(0.8)} strokeLinecap={p.cap} strokeLinejoin={p.join} />
    </g>
  );
}

export function TeachBackMotif({ ls, p, u }: MotifProps) {
  const rows = [
    { y: 62, piece: 'Direction', verdict: 'Covered', color: p.green, mark: MARK.check },
    { y: 80, piece: 'Subtrees', verdict: 'Vague', color: p.amber, mark: MARK.wave },
    { y: 98, piece: 'New root', verdict: 'Missing', color: p.coral, mark: MARK.cross },
  ];
  return (
    <g>
      <Chat ls={ls} p={p} u={u} />
      {/* the verdict, one row per piece of the concept */}
      <Card x={142} y={38} w={80} h={100} r={9} p={p} u={u} />
      <Label x={150} y={50} size={6.6} ls={ls} fill={p.deep} weight={700}>
        Verdict
      </Label>
      {rows.map((row) => (
        <g key={row.piece}>
          <rect x="147" y={row.y - 7} width="70" height="14" rx={p.r(5)} fill={row.color} fillOpacity={p.fo(0.08)} />
          <Mark x={155} y={row.y} d={row.mark} color={row.color} r={4.4} width={1.3} />
          <Label x={162.5} y={row.y + 0.3} size={6.2} ls={ls} fill={p.ink} weight={600} mid>
            {row.piece}
          </Label>
          <circle cx="212" cy={row.y} r="1.8" fill={row.color} />
        </g>
      ))}
      {/* mastery moves on the result: down, this time */}
      <line x1="150" y1="113" x2="214" y2="113" stroke={p.night} strokeOpacity={p.so(0.08)} strokeWidth={p.sw(0.5)} />
      <Label x={150} y={123} size={5.6} ls={ls} fill={p.muted} weight={600}>
        Mastery
      </Label>
      <Label x={214} y={123} size={6} ls={ls} fill={p.coral} anchor="end" weight={700}>
        −6
      </Label>
      <Bar x={150} y={127.5} w={64} h={3} fill={p.night} opacity={0.08} />
      <Bar x={150} y={127.5} w={38} h={3} fill={p.amber} opacity={0.9} />
      <rect x="187" y="127.5" width="8" height="3" rx={p.r(1.5)} fill="none" stroke={p.coral} strokeWidth={p.sw(0.6)} strokeDasharray="1 0.8" />
    </g>
  );
}
