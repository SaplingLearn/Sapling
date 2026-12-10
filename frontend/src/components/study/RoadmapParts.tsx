"use client";
/**
 * The roadmap's own pieces, as the Study hub draws them: a column's head (its
 * name, its count, a bar per concept), the fold under a long column, and a
 * tile's face (the mastery ring, the name and the status line). Shared with
 * the Tutor's course page (`learn/chat/course/CourseConcepts.tsx`), so a
 * concept reads the same in both places; the hub's own tile (its select, its
 * "..." menu, the prerequisite marks) stays in ./RoadmapTile.tsx.
 */
import React from "react";
import { Icon } from "../Icon";
import rm from "./Roadmap.module.css";
import s from "./StudyHub.module.css";
import { SC, TC, ring, stLabel, type Concept } from "./studyModel";
import { cn } from "@/lib/cn";

/* A dimmed tile's words go to --text-muted and its marks to --ink-400 (3.34:1
   on --bg-subtle): never an opacity dim (spec §13 A135; owner, 2026-12-06). */
const DIM_TEXT = "var(--text-muted)";
const DIM_MARK = "var(--ink-400)";
/** The mastery ring's geometry, in its 28px box's units. */
const RING = { box: 28, r: 11.5, stroke: 3, core: 7.5 } as const;
/** The small ring's drawn size (the Study hub's 34px concept rows): the same
 *  geometry, scaled by its viewBox. */
const SMALL_BOX = 18;

/** A tile's "Next" tag, riding its top edge. */
export const NEXT_TAG = `${rm.tag} ${rm.tagNext}`;

/** "Learning · 52%"; a concept not started has no percent. */
export const roadmapStatusLine = (t: Pick<Concept, "st" | "m" | "ladder">) =>
  (t.st === "new" ? stLabel("new", t.ladder) : `${stLabel(t.st, t.ladder)} · ${t.m}%`);

/** The mastery ring, filled in the concept's status colour once it is started.
 *  `dim` on a dimmed tile: the same shape in DIM_MARK, never faded. `check`
 *  false leaves out the tick over a mastered one (the plan sidebar, whose
 *  rows say "Done" in words: owner, 2026-12-06); the hub keeps it. `small`
 *  draws it at 18px for a one-line row (the hub's concept list). */
export function RoadmapRing({ concept, dim = false, check = true, small = false }: { concept: Pick<Concept, "st" | "m">; dim?: boolean; check?: boolean; small?: boolean }) {
  const color = dim ? DIM_MARK : TC[concept.st];
  const box = small ? SMALL_BOX : RING.box;
  return (
    <span className={cn(rm.ring, small && "size-4.5")}>
      <svg width={box} height={box} viewBox={`0 0 ${RING.box} ${RING.box}`} aria-hidden="true" className={rm.ringSvg}>
        {/* a concept not started yet has no arc, so its track is the whole
            mark, in its status colour (--state-neutral, 3:1 on every surface
            since 2026-12-06); a started one keeps the soft track under its arc. */}
        <circle cx={RING.box / 2} cy={RING.box / 2} r={RING.r} fill="none" stroke={concept.st === "new" ? color : "var(--bg-soft)"} strokeWidth={RING.stroke} data-ring-track="" />
        <circle cx={RING.box / 2} cy={RING.box / 2} r={RING.r} fill="none" stroke={color} strokeWidth={RING.stroke} strokeLinecap="round" strokeDasharray={ring(concept.m, RING.r)} className={s.ring} />
        <circle cx={RING.box / 2} cy={RING.box / 2} r={RING.core} fill={concept.st === "new" ? "transparent" : color} />
      </svg>
      <span className={rm.ringCheck}>
        {check && concept.st === "mastered" && <Icon name="check" size={small ? 7 : 10} />}
      </span>
    </span>
  );
}

/** A tile's face: its ring, its name, and its status in the status's ink. */
export function RoadmapTileFace({ concept, dim = false }: { concept: Concept; dim?: boolean }) {
  return (
    <>
      <RoadmapRing concept={concept} dim={dim} />
      <span className={rm.tileText}>
        <span className={cn(rm.tileName, dim ? "text-text-muted" : "")}>{concept.name}</span>
        <span className={rm.tileStatus} style={{ color: dim ? DIM_TEXT : SC[concept.st] }}>{roadmapStatusLine(concept)}</span>
      </span>
    </>
  );
}

/** What a column's head and fold need of it (hubModel's `RoadmapColumn`). */
export type ColumnShape = { key: string; label: string; frac: string; bars: string[] };

/** A column's name, its mastered count, and a bar per concept. */
export function RoadmapColumnHead({ column }: { column: ColumnShape }) {
  return (
    <div className={rm.colHead}>
      <div className={rm.colTitleRow}>
        <span className={`${rm.colTitle} ${s.ellipsis}`}>{column.label}</span>
        <span key={column.frac} className={`mono ${rm.colFrac}`} data-flip={`frac:${column.key}:${column.frac}`} data-flip-how="fade">{column.frac}</span>
      </div>
      <div className={rm.bars}>
        {column.bars.map((b, i) => <span key={i} className={`${s.bar} ${rm.barShape}`} style={{ background: b }} />)}
      </div>
    </div>
  );
}

/** "N more mastered" when every folded concept is mastered, else "N more". */
function foldLabel(hidden: readonly Pick<Concept, "st">[]): string {
  const n = hidden.length;
  return hidden.every(t => t.st === "mastered") ? `${n} more mastered` : `${n} more`;
}

/** The fold under a column: a dot per folded concept, `foldLabel` (or the
 *  caller's words), and "Show Less" while it is open. */
export function RoadmapFold({ column, hidden, open, onToggle, more }: {
  column: Pick<ColumnShape, "key">;
  hidden: readonly Pick<Concept, "id" | "st">[];
  open: boolean;
  onToggle: () => void;
  more?: (n: number) => string;
}) {
  return (
    <button className={`${rm.fold} ${s.hoverMore}`} onClick={onToggle} data-flip={`fold:${column.key}`}>
      <span className={rm.foldDots}>{hidden.map(t => <span key={t.id} className={rm.foldDot} style={{ background: TC[t.st] }} />)}</span>
      <span className={rm.foldLabel}>{open ? "Show Less" : more ? more(hidden.length) : foldLabel(hidden)}</span>
      <span className={open ? `${rm.foldChevron} ${rm.foldChevronOpen}` : rm.foldChevron}><Icon name="chevron-down" size={10} /></span>
    </button>
  );
}
