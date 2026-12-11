"use client";
// Step 2, "Concepts": the course's concepts in the Study roadmap's groups, a
// group a grid of tiles across the column's width under its name, its bar and
// its count; each tile a pick, every selected one droppable (a prerequisite the
// plan added too). The step's head holds the search that adds a concept by name
// and Select all, which reads Clear all once every concept is in. Past the
// concept cap (lib/conceptCap.ts) the grid shows the first concepts in the
// Study roadmap's order, plus every picked or needed one and any the student
// clicked here (so a tile never vanishes under the pointer when unpicked),
// and says how many more there are under the grid.
import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "@/components/Icon";
import { Skeleton } from "@/components/Skeleton";
import { Button, SearchField } from "@/components/ui";
import type { RoadmapColumn } from "@/components/study/hubModel";
import { ConceptCapNote } from "@/components/concepts/ConceptCapNote";
import { useConceptCap } from "@/lib/conceptCap";
import { useMotionPresets } from "@/lib/motion";
import { PlanField } from "./bits";
import { pickColumns, pickOrder, type PickConcept } from "./model";
import { SectionAction } from "../../tutor/SectionAction";
import { PickTile } from "./PickTile";

/** How many matches the search offers at once. */
const MATCHES_SHOWN = 6;

/** The tiles' grid: as many columns as fit, none narrower than 13rem. */
const TILES = "grid grid-cols-[repeat(auto-fill,minmax(--spacing(52),1fr))] gap-x-2 gap-y-3";

function Matches({ query, matches, code, onPick }: { query: string; matches: readonly PickConcept[]; code: string; onPick: (id: string) => void }) {
  const m = useMotionPresets();
  return (
    <AnimatePresence initial={false}>
      {query && (
        <motion.div key="matches" {...m.collapse}>
          {matches.length > 0 ? (
            <ul aria-label="Concepts to add" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {matches.map((c) => (
                <li key={c.id}>
                  <Button size="sm" onClick={() => onPick(c.id)} data-testid={`new-plan-search-${c.id}`}>+ {c.name}</Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-sm text-text-muted">No concept in {code || "this course"} matches that, or it is already in.</p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A group's head: its name, a bar per concept in its level's colour, "mastered/total". */
function GroupHead({ column }: { column: RoadmapColumn }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="min-w-0 truncate text-md font-semibold text-text">{column.label}</span>
      <span aria-hidden="true" className="grid max-w-60 flex-1 auto-cols-fr grid-flow-col gap-0.75">
        {column.bars.map((b, i) => <span key={i} className="h-1 rounded-full" style={{ background: b }} />)}
      </span>
      <span className="mono shrink-0 text-xs text-text-dim">{column.frac}</span>
    </div>
  );
}

function GroupsSkeleton() {
  return (
    <div data-testid="new-plan-concepts-loading" className="flex flex-col gap-2.5">
      <Skeleton width="30%" height={13} />
      <div className={TILES}>
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={44} radius="var(--r-md)" />)}
      </div>
    </div>
  );
}

export function ConceptField({ concepts, courseId, code, picked, needed, max, loading, unlinked = null, capped = null, over = null, onToggle, onSelectAll, onClearAll }: {
  concepts: PickConcept[];
  courseId: string;
  code: string;
  picked: readonly string[];
  /** The prerequisites the plan adds ("Needed first"), less any the student dropped. */
  needed: readonly string[];
  /** The most concepts a plan picks (`pickMax`): the step always says it. */
  max: number;
  /** The course's categories are still being read. */
  loading: boolean;
  /** Said over the tiles when the target's syllabus links no concept (`unlinkedNote`): nothing is picked for it. */
  unlinked?: string | null;
  /** Said over the tiles when the target covers more than a plan holds (`capNote`): fewer were picked. */
  capped?: string | null;
  /** Said over the tiles while more are picked than a plan holds (`overNote`): the plan cannot be made. */
  over?: string | null;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
}) {
  const [query, setQuery] = useState("");
  // Clicked here: kept on the grid once unpicked, until the step remounts.
  const [touched, setTouched] = useState<readonly string[]>([]);
  const ranked = useMemo(() => pickOrder(concepts), [concepts]);
  const cap = useConceptCap(ranked, (c) => c.id, { keep: [...picked, ...needed, ...touched] });
  const visible = useMemo(() => (cap.hidden > 0 ? new Set(cap.shown.map((c) => c.id)) : null), [cap.hidden, cap.shown]);
  const columns = useMemo(() => pickColumns(concepts, courseId, visible), [concepts, courseId, visible]);
  const toggle = (id: string) => { setTouched((t) => (t.includes(id) ? t : [...t, id])); onToggle(id); };
  const neededSet = new Set(needed);
  const selected = new Set([...picked, ...needed]);
  const allIn = concepts.length > 0 && concepts.every((c) => selected.has(c.id));
  const q = query.trim().toLowerCase();
  const matches = q ? concepts.filter((c) => !selected.has(c.id) && c.name.toLowerCase().includes(q)).slice(0, MATCHES_SHOWN) : [];
  const add = (id: string) => { toggle(id); setQuery(""); };
  const status = !q ? "" : matches.length ? `${matches.length} to add` : `Nothing to add called “${query.trim()}”`;
  const actions = (
    <>
      <SearchField value={query} onChange={setQuery} size="sm" label="Add a concept" status={status} className="w-56 flex-none"
        placeholder={`Add from ${code || "this course"}…`} testid="new-plan-search"
        onKeyDown={(e) => { if (e.key === "Enter" && matches[0]) { e.preventDefault(); add(matches[0].id); } }} />
      {allIn
        ? <SectionAction icon={<Icon name="x" />} label="Clear all" onClick={onClearAll} testId="new-plan-clear-all" />
        : <SectionAction icon={<Icon name="check" />} label="Select all" onClick={onSelectAll} disabled={concepts.length === 0} testId="new-plan-select-all" />}
    </>
  );
  return (
    <PlanField step={2} label="Concepts" hint={`Up to ${max} · what they build on is added for you`} hintTestId="new-plan-concepts-caption" actions={actions}>
      {unlinked && <p role="status" data-testid="new-plan-unlinked" className="m-0 text-sm text-text-muted">{unlinked}</p>}
      {over
        ? <p role="status" data-testid="new-plan-concepts-over" className="m-0 text-sm font-semibold text-err">{over}</p>
        : capped && <p role="status" data-testid="new-plan-capped" className="m-0 text-sm text-text-muted">{capped}</p>}
      <Matches query={q} matches={matches} code={code} onPick={add} />
      {loading ? <GroupsSkeleton /> : (
        <div role="group" aria-label="Concepts" className="flex flex-col gap-5">
          {columns.map((col) => (
            <div key={col.key} className="flex min-w-0 flex-col gap-2.5" data-testid="new-plan-column">
              <GroupHead column={col} />
              <div className={TILES}>
                {col.shown.map(({ t }) => {
                  const c = t as PickConcept;
                  return <PickTile key={c.id} concept={c} selected={selected.has(c.id)} needed={neededSet.has(c.id)} onToggle={() => toggle(c.id)} />;
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {!loading && <ConceptCapNote {...cap.note} testId="new-plan-cap" />}
      {!loading && concepts.length === 0 && (
        <p className="m-0 text-sm text-text-muted">This course&apos;s concepts will appear here once its material is in.</p>
      )}
    </PlanField>
  );
}
