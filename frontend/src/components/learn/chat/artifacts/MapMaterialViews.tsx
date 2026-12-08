"use client";
// MapMaterialViews: split out of SessionViews.tsx so each artifact view has its own file (owner, 2026-12-01).
//
// The concept map frames the session's graph (handed in as `map`, the rail's
// SessionMap) with what a student needs to read it: a key for the mastery
// tiers and the graph's two marks, and a caption that says what is on it.
// A material is a file card: what kind of file it is, how long, what it
// covers (when the course list carries that), and the two ways in.
// Both lay out by the pane's width (mapMaterial.module.css, container `mapmat`).
import type { Artifact } from "./model";
import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { TUTOR_NAME } from "@/lib/tutorName";
import { MASTERY_PALETTE } from "@/lib/graph/nodeStyle";
import { graphUsesSkill, tierWord } from "@/lib/levels";
import { TIER_ORDER, tierOf, type MasteryTier } from "@/lib/mastery";
import { Block } from "./Block";
import { KIND } from "./model";
import s from "./mapMaterial.module.css";

import { Button } from "@/components/ui";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

// ── the concept map ──────────────────────────────────────────────────────────

/** The map's height: two thirds of its width, never under the rail's 240px
 *  (the graph's own floor) nor so tall it pushes the key off a laptop screen. */
export const MAP_MIN_H = 240;
export const MAP_MAX_H = 460;
export function mapHeight(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return MAP_MIN_H;
  return Math.max(MAP_MIN_H, Math.min(MAP_MAX_H, Math.round(width * 0.66)));
}

type MapNode = { id: string; name: string; mastery_tier?: string | null; is_subject_root?: boolean };
export type MapFacts = { nodes: MapNode[]; nowName: string | null; practiced: number; skill: boolean };

/** What the map draws, read off the SessionMap element it was handed (its
 *  `nodes`, `highlightId`, `practicedNodeIds`): only concepts, as the map
 *  draws them. Null for anything else; the view then keys the tiers alone. */
export function mapFacts(map: React.ReactNode): MapFacts | null {
  if (!React.isValidElement(map)) return null;
  const p = map.props as { nodes?: unknown; highlightId?: string; practicedNodeIds?: Iterable<string> | null };
  if (!Array.isArray(p.nodes)) return null;
  const nodes = (p.nodes as MapNode[]).filter((n) => n && !n.is_subject_root);
  const ids = new Set(nodes.map((n) => n.id));
  const practiced = p.practicedNodeIds ? [...new Set(p.practicedNodeIds)].filter((id) => ids.has(id)).length : 0;
  const now = p.highlightId ? nodes.find((n) => n.id === p.highlightId) : undefined;
  return { nodes, nowName: now?.name ?? null, practiced, skill: graphUsesSkill(nodes) };
}

function tierCounts(nodes: readonly MapNode[]): Record<MasteryTier, number> {
  const out: Record<MasteryTier, number> = { mastered: 0, learning: 0, struggling: 0, unexplored: 0 };
  for (const n of nodes) out[tierOf(n.mastery_tier as Parameters<typeof tierOf>[0])] += 1;
  return out;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The map's key: the four tiers in the graph's own colours (with how many
 *  concepts sit in each, when known), then the two marks that are on it. */
function MapKey({ facts }: { facts: MapFacts | null }) {
  const counts = facts ? tierCounts(facts.nodes) : null;
  return (
    <ul className={s.key} aria-label="Map key" data-testid="artifact-map-key">
      {TIER_ORDER.map((t) => (
        <li key={t} className={s.keyItem} data-tier={t}>
          <span aria-hidden="true" className={s.dot} style={{ background: MASTERY_PALETTE[t] }} />
          {tierWord(t, facts?.skill ?? false)}
          {counts && <span className={s.keyCount}>{counts[t]}</span>}
        </li>
      ))}
      {facts?.nowName && (
        <li className={s.keyItem}><span aria-hidden="true" className={`${s.dot} ${s.halo}`} />On now</li>
      )}
      {facts && facts.practiced > 0 && (
        <li className={s.keyItem}><span aria-hidden="true" className={`${s.dot} ${s.ring}`} />Answered this session</li>
      )}
    </ul>
  );
}

function MapCaption({ facts }: { facts: MapFacts | null }) {
  const how = "Drag to look around; double-click to re-centre.";
  if (!facts) return <p className={s.caption} data-testid="artifact-map-caption">Where this session’s concepts sit in the course. {how}</p>;
  return (
    <p className={s.caption} data-testid="artifact-map-caption">
      {plural(facts.nodes.length, "concept")} in this course
      {facts.nowName ? <>; you’re on <strong>{facts.nowName}</strong> now</> : null}
      {facts.practiced > 0 ? <>, and you’ve answered on {plural(facts.practiced, "concept")} this session</> : null}. {how}
    </p>
  );
}

/** Measures an element's width (0 until known). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((e) => setW(e[0]?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function MapView({ map }: { map: React.ReactNode }) {
  const facts = mapFacts(map);
  const [ref, width] = useWidth<HTMLDivElement>();
  // The graph takes the height the frame gives it (SessionMap's `height`); a
  // host element (a test's stand-in) is left as it is.
  const sized = React.isValidElement(map) && typeof map.type !== "string"
    ? React.cloneElement(map as React.ReactElement<{ height?: number }>, { height: mapHeight(width) })
    : map;
  return (
    <Block tone={KIND.map.tone} icon={KIND.map.icon} label="Concept map" title={"Where today’s concepts sit"} testId="artifact-map">
      <div className={s.wrap}>
        <figure className={s.map} aria-label="Concept map of this course">
          <div ref={ref} className={s.canvas} data-testid="artifact-map-canvas">{sized}</div>
          <figcaption className={s.foot}>
            <MapCaption facts={facts} />
            <MapKey facts={facts} />
          </figcaption>
        </figure>
      </div>
    </Block>
  );
}

// ── a material ───────────────────────────────────────────────────────────────

/** "14 slides" / "9 pages": the file's counted pages; null when unknown. */
export function materialCount(a: { category: string | null; pages?: number | null }): string | null {
  const n = a.pages;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  const unit = a.category === "slides" ? "slide" : "page";
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** The Library's categories (lib/types `Document.category`) in a student's words. */
const CATEGORY: Record<string, string> = {
  syllabus: "Syllabus",
  lecture_notes: "Lecture notes",
  slides: "Slides",
  reading: "Reading",
  assignment: "Assignment",
  study_guide: "Study guide",
  other: "Course file",
};
export function categoryLabel(category: string | null | undefined): string {
  if (!category) return "Course file";
  if (Object.prototype.hasOwnProperty.call(CATEGORY, category)) return CATEGORY[category];
  return category.charAt(0).toUpperCase() + category.slice(1).replace(/_/g, " ");
}

const FORMAT: Record<string, string> = {
  pdf: "PDF", ppt: "PowerPoint", pptx: "PowerPoint", doc: "Word", docx: "Word",
  xls: "Excel", xlsx: "Excel",
  txt: "Text", md: "Text", png: "Image", jpg: "Image", jpeg: "Image",
};
/** The file's extension ("pdf") and its format's name ("PDF"); null without one. */
export function fileFormat(name: string): { ext: string; label: string } | null {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name.trim());
  if (!m) return null;
  const ext = m[1].toLowerCase();
  return { ext, label: Object.prototype.hasOwnProperty.call(FORMAT, ext) ? FORMAT[ext] : ext.toUpperCase() };
}

/** What a material may also carry: the Library's summary and concept notes.
 *  Both optional: a course list without them still draws the card. */
export type MaterialDetail = {
  summary?: string | null;
  concepts?: readonly { name: string; description?: string | null }[] | null;
};
type Concept = { name: string; description?: string | null };

/** How many of the file's concepts the card lists before "and N more". */
const CONCEPTS_SHOWN = 6;

function Covers({ summary, concepts }: { summary: string | null; concepts: readonly Concept[] }) {
  if (!summary && concepts.length === 0) return null;
  const shown = concepts.slice(0, CONCEPTS_SHOWN);
  return (
    <section className={s.covers} aria-labelledby="artifact-material-covers" data-testid="artifact-material-covers">
      <h3 id="artifact-material-covers" className={s.coversHead}>What it covers</h3>
      {summary && <p className={s.summary}>{summary}</p>}
      {shown.length > 0 && (
        <ol className={s.concepts} aria-label="Concepts in this file">
          {shown.map((c, i) => (
            <li key={`${c.name}-${i}`} className={s.concept}>
              <span className={s.conceptN} aria-hidden="true">{i + 1}</span>
              <span className={s.conceptText}>
                <span className={s.conceptName}>{c.name}</span>
                {c.description && <span className={s.conceptWhy}>{c.description}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {concepts.length > shown.length && <span className={s.more}>and {plural(concepts.length - shown.length, "more concept")}</span>}
    </section>
  );
}

export function MaterialView({ a, onStart, libraryHref }: {
  a: Of<"material"> & MaterialDetail;
  onStart?: () => void;
  /** The Library, where the file is filed; null or absent while it is hidden (`hide_library`). */
  libraryHref?: string | null;
}) {
  const count = materialCount(a);
  const format = fileFormat(a.title);
  const summary = a.summary?.trim() || null;
  // A file the indexer could not split into concepts carries one named after
  // itself; it says nothing the summary does not.
  const concepts = (a.concepts ?? []).filter((c) => c && c.name?.trim() && c.name.trim() !== a.title.trim());
  return (
    <Block tone={KIND.material.tone} icon={KIND.material.icon} label="Material" testId="artifact-material">
      <div className={s.wrap}>
        <div className={s.material}>
          <div className={s.file}>
            <span className={s.cover} aria-hidden="true">
              <Icon name="art-doc" size={20} />
              {format && <span className={s.coverExt}>{format.ext.toUpperCase()}</span>}
            </span>
            <dl className={s.facts} data-testid="artifact-material-facts">
              <div className={s.fact}><dt>Type</dt><dd>{categoryLabel(a.category)}</dd></div>
              {count && <div className={s.fact}><dt>Length</dt><dd>{count}</dd></div>}
              {format && <div className={s.fact}><dt>Format</dt><dd>{format.label}</dd></div>}
            </dl>
          </div>
          <Covers summary={summary} concepts={concepts} />
          {(onStart || libraryHref) && (
            <div className={s.go}>
              <div className={s.goRow}>
                {onStart && (
                  <Button variant="primary" onClick={onStart} data-testid="artifact-material-start">{LEARNING_COPY.startOnMaterial}</Button>
                )}
                {libraryHref && (
                  <Link href={libraryHref} className="btn" data-testid="artifact-material-library">Open in Library</Link>
                )}
              </div>
              {onStart && <p className={s.goNote}>Starts a new chat with {TUTOR_NAME} about this file.</p>}
            </div>
          )}
        </div>
      </div>
    </Block>
  );
}
