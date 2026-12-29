"use client";
/**
 * One flashcard set on the Flashcards page, drawn as a study guide's card
 * (studyGuide/home/GuideCard.tsx, whose stylesheet this uses, so the two
 * pages' cards are one design): its name, when it last changed, its
 * concepts by level, its figures, what it is for and its class.
 *
 * The whole card practices it. Everything else is in the "..." menu on its
 * corner: "Study with other sets" ticks it for the mix bar (the union of the
 * ticked sets' concepts, studied together or merged into a new set), and a
 * saved set's Edit set (the dialog, with the set loaded), Rename (in place)
 * and Delete (a second press confirms). The automatic "All of <course>" set is
 * not stored: it has the tick only, and no menu at all when there is nothing
 * to mix it with. A set of another course has no menu: practising it moves the
 * page to its course, where it has one.
 *
 * Also here: the mix bar, which rides over the bottom of the page while sets
 * are ticked.
 */
import React from "react";
import { SET_NAME_MAX, type FlashcardSet } from "@/lib/flashcardSetsApi";
import { cn } from "@/lib/cn";
import { useConfirm } from "@/lib/useConfirm";
import { Icon } from "../../Icon";
import { fmtWhen } from "../../study/studyModel";
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../ui/Menu";
import g from "../../studyGuide/home/home.module.css";
import { ClassTag } from "../../studyGuide/shared/ClassTag";
import { Pill } from "../../studyGuide/shared/Pill";
import { SpaceBar } from "../../studyGuide/shared/SpaceBar";
import { TierLabel, TierSwatch } from "../../studyGuide/shared/TierMarks";
import { TIER, tierLabel } from "../../studyGuide/shared/tiers";
import type { Deck } from "./decksModel";
import { plural } from "./flashcardsModel";
import h from "./home.module.css";
import { changedAt, type SetCardModel } from "./listModel";

/** The class a set is in, as its card names it. */
export interface SetClass {
  code: string;
  name: string;
  color: string;
}

export interface SetCardProps {
  card: SetCardModel;
  course: SetClass | null;
  now: Date;
  /** A review is being started: the card starts nothing more. */
  busy: boolean;
  onPlay: (deck: Deck) => void;
  heading?: "h3" | "h4";
  /** What its menu does; a set of another course has none. */
  menu?: {
    ticked: boolean;
    /** There is something to mix this set with. */
    canTick: boolean;
    onOpen: (set: FlashcardSet) => void;
    onTick: (deck: Deck) => void;
    onRename: (set: FlashcardSet, name: string) => Promise<boolean>;
    onDelete: (set: FlashcardSet) => void;
  };
}

export function SetCard({ card, course, now, busy, onPlay, heading: Title = "h4", menu }: SetCardProps) {
  const { deck } = card;
  const set = deck.set;
  const [renaming, setRenaming] = React.useState(false);
  const hasMenu = !!menu && (!!set || menu.canTick);
  const rename = async (name: string) => {
    if (set && menu && await menu.onRename(set, name)) setRenaming(false);
  };
  return (
    <li className={g.cell} data-testid={`flashcards-deck-${deck.id}`}>
      <div className={cn(g.card, menu?.ticked && "border-brand-forest inset-ring inset-ring-brand-forest")}>
        {renaming
          ? <RenameForm name={deck.name} onCancel={() => setRenaming(false)} onSubmit={name => { void rename(name); }} />
          : <Title className={cn(g.title, hasMenu && "pr-8")} title={deck.name}>{deck.name}</Title>}
        <Meta card={card} now={now} ticked={!!menu?.ticked} />
        <Levels card={card} />
        <Figures card={card} />
        <div className={g.foot}>
          <span className={g.pills}>
            <Pill>{forText(deck)}</Pill>
            <Pill>{deck.shuffle ? "Shuffled" : "In order"}</Pill>
          </span>
          {course && <ClassTag code={course.code} name={course.name} color={course.color} />}
        </div>
        {/* Over the card, under its menu: a click anywhere practices the set. */}
        {!renaming && (
          <button
            type="button"
            aria-label={`Practice ${deck.name}`}
            data-testid={`flashcards-practice-${deck.id}`}
            onClick={() => { if (!busy) onPlay(deck); }}
            className="absolute inset-0 cursor-pointer rounded-lg border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        )}
        {hasMenu && !renaming && (
          <span className="absolute top-3 right-3">
            <SetMenu
              deck={deck}
              ticked={menu.ticked}
              canTick={menu.canTick}
              onTick={() => menu.onTick(deck)}
              onEdit={set ? () => menu.onOpen(set) : undefined}
              onRename={set ? () => setRenaming(true) : undefined}
              onDelete={set ? () => menu.onDelete(set) : undefined}
            />
          </span>
        )}
      </div>
    </li>
  );
}

/** What a set is for: its exam, or that it is the student's own. */
const forText = (deck: Deck): string => (deck.kind === "all" ? "Everything" : deck.tag ?? "Your set");

/** When it last changed, and on the right that it is ticked. */
function Meta({ card, now, ticked }: { card: SetCardModel; now: Date; ticked: boolean }) {
  const at = changedAt(card.deck);
  const when = card.deck.kind === "all" ? "The whole course" : at ? fmtWhen(at, now) : "";
  return (
    <div className={g.meta}>
      <span className={g.when}>{when}</span>
      {ticked && <span className={cn(g.saved, g.savedOn)}><Icon name="check" size={13} />Selected</span>}
    </div>
  );
}

/** "2 Not started, 1 Proficient": the bar in words. */
const levelsText = (card: SetCardModel): string =>
  `Concepts by level: ${card.levels.map(level => `${level.count} ${tierLabel(TIER[level.status])}`).join(", ")}`;

/** Its concepts by level, and the one that needs it most. */
function Levels({ card }: { card: SetCardModel }) {
  const { levels, weakest } = card;
  const tier = weakest?.status ? TIER[weakest.status] : null;
  return (
    <div className={g.room}>
      {/* A set with none of the course's concepts keeps the bar's place. */}
      {levels.length
        ? <SpaceBar label={levelsText(card)} bars={levels.map(level => ({ title: level.status, tier: TIER[level.status], weight: level.count }))} />
        : <span className={g.noBar} aria-hidden="true" />}
      <div className={g.roomRow}>
        {weakest && tier && (
          <>
            <TierSwatch tier={tier} />
            <span className={g.roomText}>Start with: <strong>{weakest.name}</strong></span>
            <TierLabel tier={tier} />
          </>
        )}
      </div>
    </div>
  );
}

/** Its numbers over their mono labels, as a guide's card has. */
function Figures({ card }: { card: SetCardModel }) {
  const figures = [
    { key: "cards", label: card.deck.cards === 1 ? "Card" : "Cards", value: card.deck.cards },
    { key: "concepts", label: card.concepts === 1 ? "Concept" : "Concepts", value: card.concepts },
    // No due dates tracked: no figure for them, rather than a zero.
    ...(card.showDue ? [{ key: "due", label: "Due", value: card.due }] : []),
    { key: "minutes", label: card.minutes === 1 ? "Minute" : "Minutes", value: card.minutes },
  ];
  return (
    <dl className={g.figures}>
      {figures.map(figure => (
        <div key={figure.key} className={g.figure} data-testid={`flashcards-deck-${figure.key}-${card.deck.id}`}>
          <dt className="label-micro">{figure.label}</dt>
          <dd>{figure.value}</dd>
        </div>
      ))}
    </dl>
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
    <form onSubmit={submit} className="m-0 min-h-10">
      <input
        ref={input}
        className="box-border h-9 w-full rounded-sm border border-accent bg-bg-panel px-2 font-sans text-md text-text outline-none"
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
 * The bar over the bottom of the page while sets are ticked. It overlays the
 * page, so ticking moves nothing.
 */
export function MixBar({
  sets, cards, busy, onStudy, onMerge, onClear,
}: {
  sets: number;
  cards: number;
  busy: boolean;
  onStudy: () => void;
  /** Absent with one set ticked: there is nothing to merge. */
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
