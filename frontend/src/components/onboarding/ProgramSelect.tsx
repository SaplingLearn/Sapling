"use client";

/**
 * A major or a minor, picked the way the year is: one field that shows the
 * chosen program (or says what to choose), and opens a list to pick it from.
 *
 * It is not a CustomSelect, because its list is long (a hundred programs and
 * more) and not complete: the open list has a search row that narrows it as
 * the student types, a last row that takes what they typed as the program
 * when it isn't a listed one, and a "None" row, since the answer is optional.
 * Closed, it is CustomSelect's own field (its exported pieces), so it and the
 * year dropdown beside it read as one set.
 *
 * The list is laid out inside the screen, not in a portal, so it is scaled
 * with the screen (`.ob-zoom`). It opens upward when there is more room
 * there, the search row on the field's side either way. Enter in the open
 * list picks and stays on the screen; Esc shuts it and changes nothing.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { SELECT_CARD, SELECT_OPTION, SELECT_TRIGGER, SelectChevron, SelectTick, clipBox } from "@/components/CustomSelect";
import { Icon } from "@/components/Icon";
import { SearchField } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  PROGRAM_MAX_LENGTH, cleanProgram, isPicked, listedAs, matchPrograms, programMatches, programSlug, sameProgram,
} from "./studies";

/** The year dropdown's field at this flow's size (StudiesStep.tsx YEAR_TRIGGER), as classes. */
const TRIGGER = cn(SELECT_TRIGGER, "cursor-pointer px-3 py-2.5 text-base");
const ROW = cn(SELECT_OPTION, "cursor-pointer text-md text-text aria-selected:bg-bg-subtle");

/** The list's height, in the screen's own px: six and a half rows, so the
 * half row says there is more. */
const LIST_MAX = 222;
const LIST_MIN = 100;
/** With less room than this under the field (four and a half rows), the list opens over it if there is more there. */
const LIST_ENOUGH = 155;
const LIST_GAP = 4;
/** The search row's height, with its rule. */
const SEARCH_ROW = 41;
/** Kept clear at the foot of the scrolling screen, where it fades out (onboarding.css .ob-scroll). */
const FOOT_FADE = 30;

interface Place { up: boolean; max: number }

/**
 * Where the open list fits: under the field, or over it when there is too
 * little room below and more above. Measured as CustomSelect does, and turned
 * into the screen's own px (it is zoomed; the measurements are the page's).
 */
function placeFor(el: HTMLElement): Place {
  const r = el.getBoundingClientRect();
  const box = clipBox(el);
  const zoom = (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
  const below = (box.bottom - FOOT_FADE - r.bottom) / zoom - LIST_GAP - SEARCH_ROW;
  const above = (r.top - box.top) / zoom - LIST_GAP * 2 - SEARCH_ROW;
  const up = below < LIST_ENOUGH && above > below;
  return { up, max: Math.max(LIST_MIN, Math.min(LIST_MAX, up ? above : below)) };
}

type Row =
  /** Clears the field. */
  | { kind: "none" }
  | { kind: "program"; name: string }
  /** What was typed, when it is not a listed program. */
  | { kind: "own"; name: string };

/** The open list's rows for what is typed in its search row. */
function rowsFor(list: readonly string[], query: string, value: string, taken: readonly string[]): Row[] {
  const typed = cleanProgram(query);
  const rows: Row[] = [];
  if (!typed && value) rows.push({ kind: "none" });
  // A chosen program that was typed in has a row of its own, before the listed ones.
  if (value && !listedAs(list, value) && programMatches(value, typed)) rows.push({ kind: "program", name: value });
  for (const name of matchPrograms(list, typed, taken)) rows.push({ kind: "program", name });
  if (typed && !listedAs(list, typed) && !isPicked(taken, typed) && !sameProgram(typed, value)) {
    rows.push({ kind: "own", name: typed });
  }
  return rows;
}

export interface ProgramSelectProps {
  /** The field's accessible name: "Major (optional)". */
  label: string;
  /** Shown while nothing is chosen: "Select your major". */
  placeholder: string;
  /** What several are called, for the search row: "majors". */
  plural: string;
  /** The programs offered (studies.ts). */
  list: readonly string[];
  /** The chosen program, or "" for none. */
  value: string;
  onChange: (value: string) => void;
  /** Programs the student's other field of this kind holds: not offered here. */
  taken?: readonly string[];
  /** On the field; the search row is `${testid}-search`, each option
   * `${testid}-option-${slug}` and the "None" row `${testid}-clear`. */
  testid: string;
  /** Take focus when it appears (a second field the student just asked for). */
  autoFocus?: boolean;
  className?: string;
}

export function ProgramSelect({
  label, placeholder, plural, list, value, onChange, taken = [], testid, autoFocus, className,
}: ProgramSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The row Enter picks; none until one is chosen, typed for or reached with an arrow.
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<Place>({ up: false, max: LIST_MAX });
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();
  const listId = `${id}-list`;

  const rows = rowsFor(list, query, value, taken);

  const show = (typed = "") => {
    if (wrapRef.current) setPlace(placeFor(wrapRef.current));
    setQuery(typed);
    setActive(typed ? 0 : rowsFor(list, "", value, taken).findIndex(r => r.kind === "program" && sameProgram(r.name, value)));
    setOpen(true);
  };
  /** Shuts the list; `refocus` hands focus back to the field (not after a press elsewhere). */
  const shut = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const pick = (row: Row) => {
    onChange(row.kind === "none" ? "" : row.name);
    shut(true);
  };

  useLayoutEffect(() => {
    if (autoFocus) triggerRef.current?.focus();
  }, [autoFocus]);

  // The search row takes the typing as the list opens, and the list starts
  // at the chosen program (or, typed in, at its first match).
  useLayoutEffect(() => {
    if (!open) return;
    searchRef.current?.focus({ preventScroll: true });
    const box = listRef.current;
    const row = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (box) box.scrollTop = row ? row.offsetTop - (box.clientHeight - row.offsetHeight) / 2 : 0;
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  /** Moves the highlight a row, round the ends, keeping it in view inside the list. */
  const move = (step: 1 | -1) => {
    if (rows.length === 0) return;
    const to = active < 0 ? (step === 1 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length;
    setActive(to);
    const box = listRef.current;
    const row = box?.children[to] as HTMLElement | undefined;
    if (!box || !row) return;
    const bottom = row.offsetTop + row.offsetHeight;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  };

  const onTriggerKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
    } else if (e.key.length === 1) {
      // Typing on the field starts the search with that letter.
      e.preventDefault();
      show(e.key);
    }
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      // Used here, so the flow's Enter-for-Next leaves the screen alone.
      e.preventDefault();
      const row = rows[active];
      if (row) pick(row);
      else shut(true);
    } else if (e.key === "Escape") {
      // Shuts the list with the choice as it was; not the flow's Back.
      e.preventDefault();
      e.stopPropagation();
      shut(true);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  const typed = cleanProgram(query);
  const activeId = active >= 0 && rows[active] ? `${id}-row-${active}` : undefined;

  return (
    <div ref={wrapRef} className={cn("relative min-w-0", className)}>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testid}
        className={cn(TRIGGER, value ? "text-text" : "text-text-muted")}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={value ? `${label}: ${value}` : label}
        onClick={() => (open ? shut(false) : show())}
        onKeyDown={onTriggerKey}
      >
        <span className="overflow-hidden text-ellipsis whitespace-nowrap">{value || placeholder}</span>
        <SelectChevron open={open} />
      </button>
      {open && (
        <div
          className={cn(
            SELECT_CARD,
            "fade-in absolute left-0 z-100 flex w-full overflow-hidden",
            place.up ? "bottom-[calc(100%+--spacing(1))] flex-col-reverse" : "top-[calc(100%+--spacing(1))] flex-col",
          )}
        >
          {/* The rule is on the list's side, and takes the accent while the row has focus. */}
          <div className={cn("flex h-10 shrink-0 border-border focus-within:border-accent", place.up ? "border-t" : "border-b")}>
            <SearchField
              variant="bare"
              size="sm"
              className="px-3"
              testid={`${testid}-search`}
              label={`Search ${plural}`}
              placeholder={`Search ${plural}, or type your own`}
              value={query}
              onChange={v => { setQuery(v); setActive(cleanProgram(v) ? 0 : -1); }}
              onKeyDown={onSearchKey}
              inputRef={searchRef}
              // Esc is this list's, whole: it never only clears the text.
              escapeClears={false}
              status={typed ? `${rows.length} ${rows.length === 1 ? "match" : "matches"}.` : ""}
              inputProps={{
                role: "combobox",
                "aria-expanded": true,
                "aria-controls": listId,
                "aria-autocomplete": "list",
                "aria-activedescendant": activeId,
                maxLength: PROGRAM_MAX_LENGTH,
              }}
            />
          </div>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className="relative m-0 list-none overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]"
            style={{ maxHeight: place.max }}
            // A press on a row must not take focus from the search row first.
            onMouseDown={e => e.preventDefault()}
          >
            {rows.map((row, i) => {
              const chosen = row.kind === "program" && sameProgram(row.name, value);
              return (
                <li
                  key={row.kind === "program" ? `program:${row.name}` : row.kind}
                  id={`${id}-row-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-testid={row.kind === "none" ? `${testid}-clear` : `${testid}-option-${programSlug(row.name)}`}
                  className={cn(ROW, row.kind === "none" && "text-text-muted")}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(row)}
                >
                  {row.kind === "own" && <Icon name="plus" size={11} />}
                  <span className="min-w-0 flex-1">
                    {row.kind === "none" ? "None" : row.kind === "own" ? <>Use &ldquo;{row.name}&rdquo;</> : row.name}
                  </span>
                  {chosen && <SelectTick />}
                </li>
              );
            })}
            {rows.length === 0 && (
              <li className="px-2.5 py-1.75 text-md text-text-muted" data-testid={`${testid}-empty`}>
                That one is already chosen.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
