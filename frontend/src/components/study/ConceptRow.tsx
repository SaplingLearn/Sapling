"use client";
/**
 * One concept in the hub's concept list: a 34px row with its mastery ring,
 * its name, the "Next" tag, the prerequisite mark and the "..." button. The
 * row selects the concept (the Up Next half of the hero follows it); going
 * INTO a tool for it is the "..." button's menu.
 *
 * The row is not itself a control: it holds two, the select button (its ring
 * and name) and the "..." button, side by side. A press anywhere else on it
 * still selects, as the select button's own press does, by bubbling up to it.
 * The status ("Learning · 52%") is in the select button's name and title; the
 * row has no room for it as a line of its own.
 */
import React from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { tileActionsHint, tileCardsLabel, type RoadmapTile as Tile, type TileRelation } from "./hubModel";
import { Icon } from "../Icon";
import { Glyph, TOOL, WarnIcon, shownTools } from "./hubUi";
import rm from "./Roadmap.module.css";
import s from "./StudyHub.module.css";
import { RoadmapRing, roadmapStatusLine } from "./RoadmapParts";
import type { Concept } from "./studyModel";
import type { SetHub } from "./useHubState";
import type { ToolKey, ToolNav } from "./useToolNav";

/** A small tag inside the row, after the name. */
const TAG = "inline-flex h-4 shrink-0 items-center rounded-full px-1.5 font-sans text-xs font-semibold";
const RELATION_TAG: Record<Exclude<TileRelation, "">, string> = {
  "Needed First": cn(TAG, "bg-warn-soft text-warn"),
  Unlocks: cn(TAG, "bg-info-soft text-info"),
};

/**
 * The open menu closes on Esc (focus returns to its "..." button) or on a
 * press anywhere outside its row. A press on ANOTHER row closes this one and
 * that row's click opens its own, so at most one menu is ever open.
 */
function useMenuDismiss(open: boolean, owner: React.RefObject<HTMLDivElement | null>, close: () => void) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const row = owner.current;
      close();
      // Back to the "..." that opened it.
      (row?.querySelector<HTMLElement>("[data-tile-actions]") ?? row)?.focus();
    };
    const onDown = (e: Event) => {
      const row = owner.current;
      if (row && e.target instanceof Node && row.contains(e.target)) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open, owner, close]);
}

/** What rides the row after its name: "Next", how it relates to the hot
 *  concept, and the mark for a prerequisite that is not mastered yet. */
function RowMarks({ tile }: { tile: Tile }) {
  const { t, isSel, isNext, rel, dim } = tile;
  return (
    <>
      {isNext && !isSel && <span className={cn(TAG, "bg-brand-forest text-text-on-fill")}>Next</span>}
      {rel && <span className={RELATION_TAG[rel]}>{rel}</span>}
      {!!t.gap && !rel && (
        // Named, not only titled: a screen reader hears why (the audit's "readable" gap mark).
        <span role="img" aria-label={t.gap} title={t.gap} className={rm.gapMark}><WarnIcon size={14} muted={dim} /></span>
      )}
    </>
  );
}

/** The Tutor's tint, for the menu's "Learn with Clov". */
const LEARN_LOOK = { bg: "var(--sap-100)", fg: "var(--brand-forest)" };

function MenuGlyph({ tool }: { tool: ToolKey | "learn" }) {
  const look = tool === "learn" ? LEARN_LOOK : TOOL[tool];
  return (
    <span className={rm.menuGlyph} style={{ background: look.bg, color: look.fg }}>
      {tool === "learn" ? <Icon name="clover" size={12} /> : <Glyph name={TOOL[tool].icon} size={12} />}
    </span>
  );
}

function RowMenu({ concept, cardCount, quizShown, tutorShown, nav, onClose }: {
  concept: Concept;
  cardCount: number;
  quizShown: boolean;
  /** False while hide_tutor hides the Tutor: no "Learn with Clov". */
  tutorShown: boolean;
  nav: ToolNav;
  onClose: () => void;
}) {
  const actions: { key: ToolKey | "learn"; label: string; href: string }[] = [
    { key: "quiz", label: "Quiz Me", href: nav.quizHref(concept.id) },
    { key: "cards", label: tileCardsLabel(cardCount), href: nav.cardsHref([concept.name]) },
    ...(tutorShown ? [{ key: "learn" as const, label: "Learn with Clov", href: nav.learnHref(concept.id, concept.name) }] : []),
  ];
  const follow = (href: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
    // A Cmd/Ctrl-click is the browser's (a new tab); a plain one leaves through the hub's fade.
    if (e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    nav.leaveTo(href);
  };
  // The list scrolls inside its own column on a computer: a menu opened on a
  // row near its bottom is scrolled into view rather than left cut off.
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { ref.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  return (
    // A press on an item follows the link; it must not also reach the row's select.
    <div ref={ref} role="menu" aria-label={`${concept.name} actions`} className={`${s.pop} ${s.popover} ${rm.menu}`} onClick={e => e.stopPropagation()}>
      {shownTools(actions, quizShown).map(ac => (
        <Link key={ac.label} role="menuitem" href={ac.href} className={`${rm.menuItem} ${s.hoverOption}`} onClick={follow(ac.href)}>
          <MenuGlyph tool={ac.key} />
          {ac.label}
        </Link>
      ))}
    </div>
  );
}

const rowFill = (isSel: boolean, isNext: boolean, dim: boolean) =>
  cn(s.tile, isSel ? s.tileSel : isNext && s.tileNext, dim && s.tileDim);

function MoreIcon() {
  return <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor"><circle cx="2.5" cy="7" r="1.3" /><circle cx="7" cy="7" r="1.3" /><circle cx="11.5" cy="7" r="1.3" /></svg>;
}

export function ConceptRow({ tile, menuOpen, cardCount, quizShown, tutorShown = true, nav, set, closeTileMenu }: {
  tile: Tile;
  menuOpen: boolean;
  /** Flashcards the student already has on this concept. */
  cardCount: number;
  quizShown: boolean;
  tutorShown?: boolean;
  nav: ToolNav;
  set: SetHub;
  closeTileMenu: (conceptId: string) => void;
}) {
  const { t, isSel, isNext, dim } = tile;
  const owner = React.useRef<HTMLDivElement | null>(null);
  const closeMenu = React.useCallback(() => closeTileMenu(t.id), [closeTileMenu, t.id]);
  useMenuDismiss(menuOpen, owner, closeMenu);
  const toggle = () => set({ topic: isSel ? null : t.id, tileMenu: null });
  const status = roadmapStatusLine(t);
  return (
    // Every press on the row that a control inside it does not keep (the
    // "..." and its menu stop theirs) selects. The row that owns the open
    // menu is lifted above its siblings, or the next row paints over the menu.
    <div ref={owner} data-testid={`tile-${t.id}`} data-flip={`tile:${t.id}`} data-dim={dim || undefined}
      className={cn(rowFill(isSel, isNext, dim), "relative flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5", menuOpen && s.lifted)}
      onClick={toggle}
      onMouseEnter={() => set({ hover: t.id })} onMouseLeave={() => set({ hover: null })}>
      {/* No handler of its own: its click bubbles to the row's. */}
      <button type="button" aria-pressed={isSel} title={`${t.name} · ${status}`} className={s.tileSelect} data-testid={`study-tile-select-${t.id}`}>
        <RoadmapRing concept={t} dim={dim} small />
        <span className={cn("min-w-0 flex-1 truncate font-semibold", dim && "text-text-muted")}>{t.name}</span>
        <span className="sr-only">, {status}</span>
      </button>
      <RowMarks tile={tile} />
      <button type="button" className={s.tileMore} data-testid={`tile-actions-${t.id}`} data-tile-actions=""
        aria-label={`Actions for ${t.name}`} title={tileActionsHint(quizShown, tutorShown)} aria-haspopup="menu" aria-expanded={menuOpen}
        onClick={e => { e.stopPropagation(); set({ topic: t.id, tileMenu: menuOpen ? null : t.id }); }}>
        <MoreIcon />
      </button>
      {menuOpen && <RowMenu concept={t} cardCount={cardCount} quizShown={quizShown} tutorShown={tutorShown} nav={nav} onClose={() => set({ tileMenu: null })} />}
    </div>
  );
}
