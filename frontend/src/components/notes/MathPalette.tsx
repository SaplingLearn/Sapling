"use client";
/**
 * The symbols offered while an equation is open.
 *
 * Symbols only: there is nowhere to type in here. The typing goes into the
 * equation itself, which renders as you write it, so a text box in this
 * panel would be a second place to type and a box floating over the page.
 * Two earlier versions had one — a per-slot hidden input, then a LaTeX
 * field that read as a search bar — and both put something between the
 * student and their sentence (owner, 2026-12-21).
 *
 * Picking a symbol splices its LaTeX in at the caret, in the equation, and
 * leaves the caret inside the first box it brought with it. They are grouped
 * behind tabs with the ones last reached for first: a flat sheet of every
 * symbol is faster only for someone who has memorised where each glyph sits,
 * and it buries the page being written on.
 *
 * The Recent row holds still while an equation is open. It is written once,
 * when the equation is finished, so a symbol never moves out from under the
 * pointer that just used it.
 */
import React from "react";

import {
  MATH_GROUPS, RECENT_KEY, RECENT_MAX, SYMBOL_LABEL, SYMBOL_PREVIEW,
} from "@/lib/notes/mathSlots";
import { cn } from "@/lib/cn";

export interface MathPaletteProps {
  /** Open only while an equation is being edited; closed renders nothing. */
  open: boolean;
  left: number;
  top: number;
  /** Splice a symbol into the equation at its caret. */
  onInsert: (tpl: string) => void;
  onDone: () => void;
  /** Renders a button's preview with KaTeX; empty until KaTeX has loaded. */
  preview: (tex: string) => string;
}

/** The templates used most recently, newest first. */
function readRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(t => typeof t === "string" && SYMBOL_LABEL[t]) : [];
  } catch {
    return [];
  }
}

function Sym({
  label, tpl, onPick, preview,
}: {
  label: string;
  tpl: string;
  onPick: (tpl: string) => void;
  preview: (tex: string) => string;
}) {
  const html = preview(SYMBOL_PREVIEW[tpl] ?? tpl.trim());
  return (
    <button
      type="button"
      title={tpl.trim()}
      // `preventDefault` keeps the caret in the equation: a symbol is
      // spliced in where the student was typing, not where focus landed.
      onMouseDown={e => { e.preventDefault(); onPick(tpl); }}
      // KaTeX gives us a rendered fragment; the plain label stands in until
      // it has loaded, so the panel is never blank.
      {...(html ? { dangerouslySetInnerHTML: { __html: html } } : { children: label })}
    />
  );
}

export function MathPalette({ open, left, top, onInsert, onDone, preview }: MathPaletteProps) {
  const [tab, setTab] = React.useState(MATH_GROUPS[0].id);
  const [recent, setRecent] = React.useState<string[]>([]);
  /** What was picked while this equation was open, oldest first. */
  const picked = React.useRef<string[]>([]);

  React.useEffect(() => {
    if (!open) return;
    const seen = readRecent();
    setRecent(seen);
    setTab(seen.length ? "recent" : MATH_GROUPS[0].id);
    picked.current = [];

    // Recent is written when the equation is FINISHED, not on every pick.
    // Writing as you go reshuffled the row under the pointer — picking π
    // from Recent moved π, so the next symbol was no longer where the
    // student had just looked (owner, 2026-12-21).
    return () => {
      const used = picked.current;
      picked.current = [];
      if (!used.length) return;
      // Newest first: the last thing picked leads the row next time.
      const merged = [...used.slice().reverse(), ...readRecent()];
      const next = merged.filter((t, i) => merged.indexOf(t) === i).slice(0, RECENT_MAX);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    };
  }, [open]);

  const pick = React.useCallback((tpl: string) => {
    picked.current.push(tpl);
    onInsert(tpl);
  }, [onInsert]);

  if (!open) return null;

  const tabs = [
    ...(recent.length ? [{ id: "recent", label: "Recent" }] : []),
    ...MATH_GROUPS.map(g => ({ id: g.id, label: g.label })),
  ];
  const items: [string, string][] = tab === "recent"
    ? recent.map(t => [SYMBOL_LABEL[t] ?? t, t] as [string, string])
    : (MATH_GROUPS.find(g => g.id === tab) ?? MATH_GROUPS[0]).items;

  return (
    <div className="mq-pop" contentEditable={false} data-testid="notes-math-palette" style={{ left, top }}>
      <div className="mq-tabs" role="tablist" aria-label="Symbol groups">
        {tabs.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={t.id === tab}
            className={cn(t.id === tab && "on")}
            onMouseDown={e => { e.preventDefault(); setTab(t.id); }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mq-syms">
        {items.map(([label, tpl]) => (
          <Sym key={tpl} label={label} tpl={tpl} onPick={pick} preview={preview} />
        ))}
      </div>

      <div className="mq-foot">
        <span className="mq-hint">Type in the equation · Enter to finish</span>
        <button
          type="button"
          className="mq-done"
          onMouseDown={e => { e.preventDefault(); onDone(); }}
        >
          Done
        </button>
      </div>
    </div>
  );
}
