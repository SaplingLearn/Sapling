"use client";
/**
 * One row of the Flashcards list's "Your sets" (the shell's ListRow): a full
 * ring around the deck's card count, its name over "<kind> · <n> concepts", a
 * "<n> due" chip, and Practice on the right.
 *
 * Everything else a deck could do on the old grid is in the row's "..." menu:
 * "Study with other sets" ticks it for the mix bar (the union of the ticked
 * decks' concepts, studied together or merged into a new set), and a saved
 * set's Edit set (the builder, with the set loaded), Rename (in place) and
 * Delete (a second press confirms). The automatic "All of <course>" deck is
 * not stored: it has the tick only, and no menu at all when there is nothing
 * to mix it with.
 *
 * Also here: the mix bar, which rides over the bottom of the page while decks
 * are ticked.
 */
import React from "react";
import { SET_NAME_MAX, type FlashcardSet } from "@/lib/flashcardSetsApi";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/lib/useConfirm";
import { Icon } from "../../Icon";
import { ListRow, RingBadge, RowChip } from "../../study/shell";
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../ui/Menu";
import type { Deck } from "./decksModel";
import { plural } from "./flashcardsModel";
import h from "./home.module.css";
import type { SetRowModel } from "./listModel";

export interface SetRowProps {
  row: SetRowModel;
  ticked: boolean;
  /** There is something to mix this deck with. */
  canTick: boolean;
  /** A review is being started: Practice starts nothing more. */
  busy: boolean;
  onPlay: (deck: Deck) => void;
  onOpen: (set: FlashcardSet) => void;
  onTick: (deck: Deck) => void;
  onRename: (set: FlashcardSet, name: string) => Promise<boolean>;
  onDelete: (set: FlashcardSet) => void;
}

export function SetRow({ row, ticked, canTick, busy, onPlay, onOpen, onTick, onRename, onDelete }: SetRowProps) {
  const { deck } = row;
  const set = deck.set;
  const [renaming, setRenaming] = React.useState(false);
  const title = set && renaming
    ? <RenameForm name={deck.name} onCancel={() => setRenaming(false)} onSubmit={async name => { if (await onRename(set, name)) setRenaming(false); }} />
    : deck.name;
  const hasMenu = !!set || canTick;
  return (
    <ListRow
      testId={`flashcards-deck-${deck.id}`}
      ring={<RingBadge pct={null} text={String(deck.cards)} color="var(--brand-forest)" />}
      title={title}
      meta={`${row.kind} · ${plural(row.concepts, "concept")}`}
      chip={(
        <span className="flex items-center gap-2">
          {ticked && <RowChip tone="neutral">Selected</RowChip>}
          {row.due > 0 && <RowChip tone="info">{row.due} due</RowChip>}
          {hasMenu && (
            <SetMenu
              deck={deck}
              ticked={ticked}
              canTick={canTick}
              onTick={() => onTick(deck)}
              onEdit={set ? () => onOpen(set) : undefined}
              onRename={set ? () => setRenaming(true) : undefined}
              onDelete={set ? () => onDelete(set) : undefined}
            />
          )}
        </span>
      )}
      action={{
        label: "Practice",
        ariaLabel: `Practice ${deck.name}`,
        testId: `flashcards-practice-${deck.id}`,
        onClick: () => { if (!busy) onPlay(deck); },
      }}
    />
  );
}

const MORE = "grid size-8 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-text-dim transition-colors duration-(--dur-fast) hover:bg-bg-subtle hover:text-text data-[state=open]:bg-bg-subtle";

function SetMenu({ deck, ticked, canTick, onTick, onEdit, onRename, onDelete }: {
  deck: Deck;
  ticked: boolean;
  canTick: boolean;
  onTick: () => void;
  onEdit?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}) {
  const del = useConfirm(() => onDelete?.());
  /** Rename was chosen: the menu must not take focus back from the field. */
  const toField = React.useRef(false);
  return (
    <Menu onOpenChange={open => { if (!open) del.reset(); }}>
      <MenuTrigger asChild>
        <button type="button" className={MORE} aria-label={`More for ${deck.name}`} data-testid={`flashcards-deck-menu-${deck.id}`}>
          <Icon name="more" size={14} />
        </button>
      </MenuTrigger>
      <MenuContent label={`${deck.name} actions`} align="end" width="w-56"
        // Rename swaps the name for a field: focus stays in the field.
        onCloseAutoFocus={e => { if (toField.current) e.preventDefault(); toField.current = false; }}>
        {canTick && (
          <MenuCheckboxItem checked={ticked} onCheckedChange={onTick}>Study with other sets</MenuCheckboxItem>
        )}
        {canTick && onEdit && <MenuSeparator />}
        {onEdit && <MenuItem onSelect={onEdit}>Edit set</MenuItem>}
        {onRename && <MenuItem onSelect={() => { toField.current = true; onRename(); }}>Rename</MenuItem>}
        {onDelete && (
          <MenuItem
            className={cn("text-err", del.armed && "bg-err text-white data-[highlighted]:bg-err")}
            onSelect={e => { if (!del.armed) e.preventDefault(); del.trigger(); }}>
            {del.armed ? "Click again to delete" : "Delete"}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}

function RenameForm({ name, onSubmit, onCancel }: { name: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = React.useState(name);
  const input = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = value.trim();
    if (!next || next === name) onCancel();
    else onSubmit(next);
  };
  return (
    <form onSubmit={submit} className="m-0">
      <input
        ref={input}
        className="h-8 w-full max-w-80 rounded-sm border border-accent bg-bg-panel px-2 font-sans text-md text-text outline-none"
        aria-label="Rename set"
        value={value}
        maxLength={SET_NAME_MAX}
        onChange={e => setValue(e.target.value)}
        onBlur={onCancel}
        onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
      />
    </form>
  );
}

/**
 * The bar over the bottom of the page while decks are ticked. It overlays the
 * page, so ticking moves nothing.
 */
export function MixBar({
  sets, cards, busy, onStudy, onMerge, onClear,
}: {
  sets: number;
  cards: number;
  busy: boolean;
  onStudy: () => void;
  /** Absent with one deck ticked: there is nothing to merge. */
  onMerge?: () => void;
  onClear: () => void;
}) {
  return (
    <div className={h.mixAnchor}>
      <div className={h.mix} role="region" aria-label="Selected sets" data-testid="flashcards-mix">
        <span role="status" className={h.mixCount}>{plural(sets, "set")} · {plural(cards, "card")}</span>
        <button type="button" className={`${h.mixBtn} ${h.mixPrimary}`} onClick={onStudy} disabled={busy}>
          {onMerge ? "Study together" : "Study"}
        </button>
        {onMerge && <button type="button" className={h.mixBtn} onClick={onMerge}>Merge into one</button>}
        <button type="button" className={h.mixBtn} onClick={onClear}>Clear</button>
      </div>
    </div>
  );
}
