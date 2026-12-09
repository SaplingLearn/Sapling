"use client";
import React from "react";
import type { GradedAssignment, GradeCategory } from "@/lib/types";
import { categoryColor } from "@/components/Gradebook/categoryColor";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { Button, SearchFieldDivider, SearchFieldMenu } from "@/components/ui";
import { SearchField } from "@/components/ui/SearchField";

interface Props {
  assignments: GradedAssignment[];
  /** When curve mode is active, the curved versions of assignments (same IDs,
   * curved points_earned). Displayed as an overlay next to the raw score. */
  curvedAssignments?: GradedAssignment[];
  categories: GradeCategory[];
  /** Assignment IDs currently excluded from their category's grade by a
   * drop-lowest policy. Used to visually mute the row + show a chip. */
  droppedIds?: Set<string>;
  onAdd: () => void;
  onEditGrade: (id: string, pointsEarned: number | null) => void;
  onEditFull: (a: GradedAssignment) => void;
  highlightedCategory?: string | null;
  /** The list's search text and category filter ("" = all), owned by the
   *  page so a composition-bar click can clear one that hides its category. */
  search: string;
  onSearchChange: (search: string) => void;
  filter: string;
  onFilterChange: (filter: string) => void;
}

type SortKey = "due" | "name" | "score";
const SORTS: { value: SortKey; label: string }[] = [
  { value: "due", label: "Due date" },
  { value: "name", label: "Name" },
  { value: "score", label: "Score" },
];

function scoreFraction(assignment: GradedAssignment) {
  const { points_earned: earned, points_possible: possible } = assignment;
  return earned !== null && possible !== null && possible > 0 ? earned / possible : -1;
}

export function AssignmentList({
  assignments,
  curvedAssignments,
  categories,
  droppedIds,
  onAdd,
  onEditGrade,
  onEditFull,
  highlightedCategory,
  search,
  onSearchChange,
  filter,
  onFilterChange,
}: Props) {
  const dropped = droppedIds ?? new Set<string>();
  const sortedCats = React.useMemo(
    () => [...categories].sort((a, b) => a.sort_order - b.sort_order),
    [categories],
  );

  const curvedById = React.useMemo(() => {
    if (!curvedAssignments) return new Map<string, GradedAssignment>();
    return new Map(curvedAssignments.map((a) => [a.id, a]));
  }, [curvedAssignments]);

  const [sort, setSort] = React.useState<SortKey>("due");
  const grouped = React.useMemo(() => {
    const map = new Map<string | null, GradedAssignment[]>();
    const query = search.trim().toLocaleLowerCase();
    for (const a of assignments) {
      if (filter && (a.category_id ?? "uncategorized") !== filter) continue;
      if (!a.title.toLocaleLowerCase().includes(query)) continue;
      const list = map.get(a.category_id) ?? [];
      list.push(a);
      map.set(a.category_id, list);
    }
    // Most recent due date first, nulls last.
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (sort === "score") return scoreFraction(b) - scoreFraction(a);
        if (sort === "name") return a.title.localeCompare(b.title, undefined, { numeric: true });
        if (a.due_date && b.due_date) return b.due_date.localeCompare(a.due_date);
        if (a.due_date) return -1;
        if (b.due_date) return 1;
        return a.title.localeCompare(b.title);
      });
    }
    return map;
  }, [assignments, filter, search, sort]);

  const uncategorized = grouped.get(null) ?? [];
  const hasAny = assignments.length > 0;

  return (
    <section>
      <div
        className="flex flex-wrap justify-between items-baseline mb-7 gap-4 pb-3.5 border-b border-b-border"
      >
        <h2
          className="font-display font-medium text-2xl leading-[1.15] tracking-[-0.01em] text-text m-0"
        >
          Graded work
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {hasAny && (
            <SearchField
              size="sm"
              className="w-110 max-w-full"
              testid="gradebook-assignment-search"
              placeholder="Search"
              label="Search assignments"
              value={search}
              onChange={onSearchChange}
              trailing={
                <>
                  <SearchFieldMenu
                    label="Sort"
                    size="sm"
                    testid="gradebook-assignment-sort"
                    value={sort}
                    options={SORTS}
                    onChange={setSort}
                  />
                  <SearchFieldDivider />
                  <SearchFieldMenu
                    label="Category"
                    size="sm"
                    testid="gradebook-assignment-category"
                    value={filter || "all"}
                    options={[
                      { value: "all", label: "All", swatch: "none" },
                      ...sortedCats.map(cat => ({ value: cat.id, label: cat.name, swatch: categoryColor(cat.name) })),
                      ...(assignments.some(a => !a.category_id) ? [{ value: "uncategorized", label: "Uncategorized", swatch: "none" }] : []),
                    ]}
                    onChange={value => onFilterChange(value === "all" ? "" : value)}
                  />
                </>
              }
            />
          )}
          <Button variant="primary" size="sm" data-testid="gradebook-add-assignment" onClick={onAdd}>
            <Icon name="plus" size={13} /> Add assignment
          </Button>
        </div>
      </div>
      {hasAny && grouped.size === 0 && <p className="text-sm text-text-muted">No assignments match your filters.</p>}

      {!hasAny ? (
        <EmptyEntries onAdd={onAdd} />
      ) : (
        <div className="flex flex-col gap-11">
          {sortedCats.map((cat) => {
            const items = grouped.get(cat.id) ?? [];
            if (items.length === 0) return null;
            return (
              <CategoryGroup
                key={cat.id}
                id={`category-${cat.id}`}
                title={cat.name}
                color={categoryColor(cat.name)}
                items={items}
                dropLowest={cat.drop_lowest ?? 0}
                droppedIds={dropped}
                curvedById={curvedById}
                onEditGrade={onEditGrade}
                onEditFull={onEditFull}
                highlighted={highlightedCategory === cat.id}
              />
            );
          })}
          {uncategorized.length > 0 && (
            <CategoryGroup
              id="category-uncategorized"
              title="Uncategorized"
              color="var(--text-muted)"
              items={uncategorized}
              dropLowest={0}
              droppedIds={dropped}
              curvedById={curvedById}
              onEditGrade={onEditGrade}
              onEditFull={onEditFull}
              highlighted={false}
            />
          )}
        </div>
      )}
    </section>
  );
}

function CategoryGroup({
  id,
  title,
  color,
  items,
  dropLowest,
  droppedIds,
  curvedById,
  onEditGrade,
  onEditFull,
  highlighted,
}: {
  id: string;
  title: string;
  color: string;
  items: GradedAssignment[];
  dropLowest: number;
  droppedIds: Set<string>;
  curvedById: Map<string, GradedAssignment>;
  onEditGrade: (id: string, pointsEarned: number | null) => void;
  onEditFull: (a: GradedAssignment) => void;
  highlighted: boolean;
}) {
  // Group-level summary: how many graded out of total
  const graded = items.filter((a) => a.points_earned !== null).length;
  const droppedCount = items.filter((a) => droppedIds.has(a.id)).length;

  return (
    <div
      id={id}
      className={cn("[scroll-margin-top:16px] rounded-md [transition:background-color_var(--dur-slow)_var(--ease)] py-2 px-3 -my-2 -mx-3", highlighted ? "bg-[color-mix(in_oklab,_var(--accent)_9%,_transparent)]" : "bg-transparent")}
    >
      <div
        className="flex items-center gap-3 mb-3.5 flex-wrap"
      >
        <span
          aria-hidden="true"
          className="w-2 h-2 rounded-[50%] shrink-0" style={{ background: color }}
        />
        <span
          className="mono text-md text-text-dim font-semibold"
        >
          {title}
        </span>
        <span
          className="mono text-xs text-text-muted tracking-[-0.01em]"
        >
          {graded}/{items.length}
        </span>
        {dropLowest > 0 && (
          <span
            className="mono text-sm text-accent bg-accent-soft border border-accent-border rounded-[var(--r-full)] py-0.5 px-2 font-semibold leading-[1.4]"
            title={`Drops the ${dropLowest} lowest graded assignment${dropLowest === 1 ? "" : "s"}. ${droppedCount}/${dropLowest} dropped so far.`}
          >
            {dropLowest} Drops
          </span>
        )}
      </div>
      <ul
        className="list-none m-0 pt-0 pr-0 pb-0 pl-5 border-l border-l-border flex flex-col"
      >
        {items.map((a) => {
          const isDropped = droppedIds.has(a.id);
          const curved = curvedById.get(a.id);
          const hasCurvedScore =
            curved != null &&
            curved.points_earned !== null &&
            curved.points_earned !== a.points_earned;
          return (
            <li
              key={a.id}
              className="assignment-row flex items-center gap-3 py-3.5 px-3 my-0 -mx-3 rounded-sm relative"
            >
              <button
                type="button"
                onClick={() => onEditFull(a)}
                className="flex-1 min-w-0 text-left [background:none] border-0 p-0 cursor-pointer text-text"
              >
                <div
                  className="flex items-center gap-2 min-w-0 overflow-hidden"
                >
                  <span
                    className={cn("font-serif font-medium text-[15px] decoration-text-muted [text-decoration-thickness:1px] text-ellipsis whitespace-nowrap min-w-0 shrink", isDropped ? "text-text-muted" : "text-text", isDropped ? "line-through" : "no-underline")}
                  >
                    {a.title}
                  </span>
                  {isDropped && (
                    <span
                      className="chip chip--accent shrink-0"
                      title="This is currently your lowest score in the category and is excluded from the average."
                    >
                      Dropped
                    </span>
                  )}
                  {hasCurvedScore && (
                    <span
                      className="mono shrink-0 text-xs text-c-sky bg-[color-mix(in_oklch,_var(--c-sky),_transparent_88%)] border border-[color-mix(in_oklch,_var(--c-sky),_transparent_70%)] rounded-[var(--r-full)] py-0.5 px-2 font-semibold"
                      title="Bell curve has been applied to this assignment's score."
                    >
                      Curved
                    </span>
                  )}
                </div>
                <div
                  className="mono text-xs text-text-dim mt-[3px] tracking-[-0.01em]"
                >
                  {a.due_date ? `Due ${a.due_date.slice(5, 7)}/${a.due_date.slice(8, 10)}/${a.due_date.slice(0, 4)}` : "No Due Date"}
                </div>
              </button>
              {a.gradescope_assignment_url && (
                <a href={a.gradescope_assignment_url} target="_blank" rel="noopener noreferrer"
                  className="text-xs text-text-dim shrink-0" aria-label={`View ${a.title} on Gradescope`}>
                  Gradescope ↗
                </a>
              )}
              <div className="flex items-center gap-0.5 shrink-0">
                <input
                  key={a.points_earned ?? "ungraded"}
                  type="number"
                  placeholder="—"
                  defaultValue={a.points_earned ?? ""}
                  min={0}
                  step="any"
                  onBlur={(e) => {
                    const v = e.target.value === "" ? null : Number(e.target.value);
                    if (Number.isNaN(v as number)) return;
                    if (v !== a.points_earned) onEditGrade(a.id, v);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  }}
                  aria-label={`Points earned for ${a.title}`}
                  title={
                    a.points_possible !== null
                      ? `0–${a.points_possible} pts (extra credit allowed)`
                      : "Points earned"
                  }
                  className={cn("assignment-grade-input", isDropped ? "opacity-40" : "opacity-100")}
                />
                <span className={cn("mono", "text-md text-text-muted", isDropped ? "opacity-40" : "opacity-100")}>/</span>
                <span className={cn("mono", "text-md text-text-muted whitespace-nowrap", isDropped ? "opacity-40" : "opacity-100")}>
                  {a.points_possible ?? "—"}
                </span>
                {hasCurvedScore && curved && (
                  <span
                    className={cn("mono", "text-sm text-accent whitespace-nowrap ml-1", isDropped ? "opacity-40" : "opacity-100")}
                    title="Curved score"
                  >
                    → {curved.points_earned!.toFixed(1)}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function EmptyEntries({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="py-12 px-0 max-w-140">
      <h3
        className="font-display font-medium text-[28px] leading-[1.1] mt-0 mx-0 mb-3 text-text tracking-[-0.01em]"
      >
        Nothing entered yet.
      </h3>
      <p
        className="font-serif text-lg leading-[1.6] text-text-dim mt-0 mx-0 mb-6"
      >
        Add an assignment by hand, or upload your syllabus from the Gradebook
        page to populate this list automatically.
      </p>
      <button
        type="button"
        className="btn btn--primary py-2.5 px-4.5 text-base"
        onClick={onAdd}
      >
        + Add an assignment
      </button>
    </div>
  );
}
