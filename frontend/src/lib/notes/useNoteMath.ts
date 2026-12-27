"use client";
/**
 * Equation editing: the equation renders while you type it.
 *
 * The span always shows RENDERED maths — a fraction looks like a fraction
 * the whole time, never like `\frac{a}{b}`. The keystrokes go to a hidden
 * input holding the WHOLE LaTeX source, and the caret is painted into the
 * rendered output at the matching place, so typing, Backspace, the arrow
 * keys and Home/End all run over one linear string, exactly as they do in
 * the sentence around it.
 *
 * What it is NOT, deliberately (owner, 2026-12-21):
 *
 * - Not a structured box editor. The hidden input is bound to the whole
 *   equation, never to one `{}` inside it. There is no Tab between boxes
 *   and no "open slot", which is what nested a box inside a box as soon as
 *   a fraction held a power.
 * - Not a text field somewhere else. A LaTeX field in the panel read as a
 *   search bar floating over the page, and showing raw source in the line
 *   put code where the maths should be. The panel carries symbols only.
 *
 * An empty `{}` still draws as a faint box: that is where the next
 * character goes, not something to navigate into.
 */
import React from "react";

import { backspaceAt, exitRight, makeFraction, slotCtx, slotTex, toTex } from "./mathSlots";
import { trustsTex } from "./sanitize";
import { useLatest } from "./useLatest";

type Katex = {
  render: (tex: string, el: HTMLElement, opts: Record<string, unknown>) => void;
  renderToString: (tex: string, opts: Record<string, unknown>) => string;
};

const KATEX_OPTS = { throwOnError: false, trust: trustsTex, strict: false } as const;

/** The caret drawn into the rendered equation. */
const CARET = "\\htmlClass{mcaret}{\\vphantom{X}}";

let katexPromise: Promise<Katex> | null = null;

/**
 * KaTeX, loaded once and lazily. It is ~300 KB and only the notes page needs
 * it, so it never reaches the rest of the bundle.
 */
export function loadKatex(): Promise<Katex> {
  if (!katexPromise) {
    katexPromise = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ]).then(([m]) => (m.default ?? m) as unknown as Katex);
  }
  return katexPromise;
}

/** The placeholder an equation with nothing in it draws. */
const EMPTY = "\\htmlData{pos=-1}{\\htmlClass{mslot}{\\phantom{0}}}";

/**
 * Draw the first candidate KaTeX can actually parse, and say whether any did.
 *
 * `throwOnError` is off everywhere else, which means KaTeX answers source it
 * cannot read by printing that source, in red — so one broken keystroke put
 * a wall of `\htmlData{pos=6}{...}` in the line where the maths had been
 * (owner, 2026-12-22). Here it is ON, and a candidate that will not parse is
 * simply not drawn: the fallbacks take over, and if none of them parse the
 * element keeps the last picture it had.
 */
function renderFirst(
  katex: Katex, el: HTMLElement, candidates: string[], block: boolean,
): boolean {
  for (const tex of candidates) {
    try {
      // `renderToString` builds the whole thing before anything is written,
      // so a throw cannot leave the element half-rendered.
      el.innerHTML = katex.renderToString(tex, {
        ...KATEX_OPTS, throwOnError: true, displayMode: block,
      });
      return true;
    } catch { /* try the next one */ }
  }
  return false;
}

/** Render one `.math` / `.imath` element from its `data-tex`. */
export function renderMath(katex: Katex, el: HTMLElement): void {
  const raw = el.getAttribute("data-tex") || "";
  const block = el.classList.contains("math");
  // `slotTex` draws an empty `{}` as a faint box, so a half-written fraction
  // still reads as a fraction.
  if (!renderFirst(katex, el, [slotTex(raw) || EMPTY, raw], block)) {
    // Nothing KaTeX can read. The student's own LaTeX is the honest thing to
    // show — never the scaffolding `slotTex` wrapped around it.
    el.textContent = raw;
  }
  el.classList.toggle("m-empty", !raw);
}

/** Render every equation in `root`, filling in `data-tex` for a pasted one. */
export function renderAllMath(katex: Katex, root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".math, .imath").forEach(el => {
    // Never the one being written in: it is already painting itself, caret
    // and all, and a plain render would drop the caret mid-keystroke.
    if (el.classList.contains("m-on")) return;
    if (!el.hasAttribute("data-tex")) el.setAttribute("data-tex", toTex(el.textContent || ""));
    el.setAttribute("contenteditable", "false");
    renderMath(katex, el);
  });
}

/**
 * The source offset of the box at a point in an equation, or undefined when
 * the point is on the equation but in no box.
 *
 * By geometry, not by ancestry. KaTeX lays a fraction out as absolutely
 * positioned `.vlist` rows that cover the whole stack, so the element under
 * the pointer is usually that row and not the box drawn there — the dotted
 * slot was never the click target, however directly it was clicked (owner,
 * 2026-12-22). The smallest box containing the point wins, which is the
 * innermost one.
 */
export function posAt(eq: HTMLElement, x: number, y: number): number | undefined {
  let best: { pos: number; area: number } | null = null;
  eq.querySelectorAll<HTMLElement>("[data-pos]").forEach(box => {
    const r = box.getBoundingClientRect();
    if (x < r.left || x > r.right || y < r.top || y > r.bottom) return;
    const pos = Number(box.dataset.pos);
    if (!Number.isFinite(pos) || pos < 0) return;
    const area = r.width * r.height;
    if (!best || area < best.area) best = { pos, area };
  });
  return best ? (best as { pos: number }).pos : undefined;
}

export interface NoteMath {
  /** Open an equation for editing. `pos` is the source offset of a box
   *  inside it that was clicked — the caret goes there, and the symbols are
   *  not offered. */
  open: (el: HTMLElement, pos?: number) => void;
  /** Finish editing, re-render, and drop an inline equation left empty. */
  close: () => void;
  /** The equation being edited, if any. */
  active: HTMLElement | null;
  /** The symbol panel is open. */
  paletteOpen: boolean;
  /** The LaTeX being edited, for anything that needs to read it. */
  tex: string;
  /** Splice a symbol's LaTeX in at the caret. */
  insert: (tpl: string) => void;
  /** Render a symbol button's preview. */
  preview: (tex: string) => string;
  /** Re-render everything, e.g. after loading or inserting markup. */
  refresh: () => void;
  /** Where the panel should sit, in viewport coordinates. */
  palettePos: { left: number; top: number };
}

export interface NoteMathInput {
  /** The contenteditable the equations live in. */
  rootRef: React.RefObject<HTMLElement | null>;
  /** Called whenever an equation changes, so the page can autosave. */
  onChange: () => void;
  /** Editing is off while the notes are finalized. */
  readOnly: boolean;
}

/** The panel's own size, kept in step with `.mq-pop` in notes-editor.css. */
const POP_W = 336;
const POP_H = 180;
const POP_MARGIN = 12;

/**
 * What a structural key does to the source, or null when it is an ordinary
 * keystroke the hidden input can handle itself.
 *
 * `/` stacks a fraction out of the term just typed; `^` and `_` open a
 * superscript or subscript with the caret inside; Backspace works on whole
 * structures, so a square root never comes apart into source.
 */
function structuralEdit(
  pressed: string, value: string, at: number, to: number,
): { raw: string; caret: number } | null {
  if (pressed === "/") return makeFraction(value, at);
  if (pressed === "^" || pressed === "_") {
    return { raw: `${value.slice(0, at)}${pressed}{}${value.slice(to)}`, caret: at + 2 };
  }
  // A selection is a plain delete: the student has said what to remove.
  if (pressed === "Backspace" && at === to) return backspaceAt(value, at);
  return null;
}

export function useNoteMath({ rootRef, onChange, readOnly }: NoteMathInput): NoteMath {
  const [katex, setKatex] = React.useState<Katex | null>(null);
  const [active, setActive] = React.useState<HTMLElement | null>(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [palettePos, setPalettePos] = React.useState({ left: 0, top: 0 });
  const [tex, setTexState] = React.useState("");

  const activeRef = React.useRef<HTMLElement | null>(null);
  // The hidden input that takes the keystrokes. It holds the WHOLE source,
  // always — binding it to one `{}` is what the box editor did.
  const keyRef = React.useRef<HTMLInputElement | null>(null);
  const changeRef = useLatest(onChange);

  React.useEffect(() => { void loadKatex().then(setKatex); }, []);

  const rawOf = (el: HTMLElement) => el.getAttribute("data-tex") || "";

  /** Re-render the open equation with the caret drawn at its caret. */
  const paint = React.useCallback(() => {
    const el = activeRef.current;
    const key = keyRef.current;
    if (!el || !katex) return;
    const raw = rawOf(el);
    const at = key ? key.selectionStart ?? raw.length : raw.length;

    // A caret drawn in the middle of a control sequence would split its
    // name, so it is left out in that one case rather than corrupting the
    // render — the equation still shows, just without the caret for the
    // keystroke or two while a command is half-typed.
    const safe = !/\\[a-zA-Z]*$/.test(raw.slice(0, at));
    const withCaret = safe
      ? slotTex(raw.slice(0, at)) + CARET + slotTex(raw.slice(at), at)
      : slotTex(raw);
    const tex = raw ? withCaret : `${CARET}\\htmlClass{mslot}{\\phantom{0}}`;

    // The caret first, then the equation without it, then the bare source: a
    // picture of the maths beats a picture of the caret, and both beat source
    // in the line.
    renderFirst(katex, el, [tex, slotTex(raw), raw], el.classList.contains("math"));
    el.classList.toggle("m-empty", !raw);
  }, [katex]);

  /** Take the hidden input's text as the equation's source. */
  const commit = React.useCallback(() => {
    const el = activeRef.current;
    const key = keyRef.current;
    if (!el || !key) return;
    el.setAttribute("data-tex", key.value);
    setTexState(key.value);
    paint();
    changeRef.current();
  }, [paint, changeRef]);

  const close = React.useCallback(() => {
    const el = activeRef.current;
    activeRef.current = null;
    setActive(null);
    setPaletteOpen(false);
    setTexState("");
    if (keyRef.current) { keyRef.current.remove(); keyRef.current = null; }
    if (!el) return;
    el.classList.remove("m-on");
    // An inline equation the student opened and left empty is removed, so a
    // mis-click never leaves an invisible chip behind in the text.
    const emptied = !rawOf(el) && el.classList.contains("imath");
    if (emptied) el.remove();
    else if (katex) renderMath(katex, el);

    // Hand the caret back to the document, just after the equation, so the
    // sentence carries straight on from Enter.
    const root = rootRef.current;
    if (root) {
      root.focus();
      if (!emptied && el.isConnected) {
        const sel = window.getSelection();
        const r = document.createRange();
        r.setStartAfter(el);
        r.collapse(true);
        sel?.removeAllRanges();
        sel?.addRange(r);
      }
    }
    changeRef.current();
  }, [katex, changeRef, rootRef]);

  /** Splice a symbol's LaTeX in at the caret. */
  const insert = React.useCallback((tpl: string) => {
    const key = keyRef.current;
    if (!key) return;
    const at = key.selectionStart ?? key.value.length;
    const to = key.selectionEnd ?? at;
    key.value = key.value.slice(0, at) + tpl + key.value.slice(to);
    // Into the template's first empty box when it brought one, so picking a
    // fraction leaves the caret in its numerator; otherwise after it, as
    // typing the same characters would.
    const hole = tpl.search(/\{\s*\}|\[\s*\]/);
    const caret = at + (hole >= 0 ? hole + 1 : tpl.length);
    key.focus();
    key.setSelectionRange(caret, caret);
    commit();
  }, [commit]);

  const open = React.useCallback((el: HTMLElement, pos?: number) => {
    if (readOnly) return;
    const root = rootRef.current;
    if (!root) return;
    const reopening = activeRef.current === el;
    if (activeRef.current && !reopening) close();

    activeRef.current = el;
    setActive(el);
    const raw = rawOf(el);
    setTexState(raw);
    el.classList.add("m-on");
    // A box inside the equation is somewhere to TYPE: clicking one aims the
    // caret and nothing else. The symbols are offered for a click on the
    // equation itself — a student reaching into a slot to put a number in it
    // does not want a panel over their page (owner, 2026-12-22). One that is
    // already open stays open: this hides it, never shows it.
    if (pos == null) setPaletteOpen(true);
    else if (!reopening) setPaletteOpen(false);

    if (!keyRef.current) {
      const key = document.createElement("input");
      key.className = "mslot-key";
      key.setAttribute("aria-label", "Write math");
      key.autocomplete = "off";
      key.spellcheck = false;
      root.appendChild(key);
      keyRef.current = key;

      key.addEventListener("input", e => { e.stopPropagation(); commit(); });
      key.addEventListener("keyup", e => {
        // Moving the caret moves the painted one with it.
        if (/Arrow|Home|End/.test((e as KeyboardEvent).key)) paint();
      });
      /** Put `value` in the input with the caret at `caret`, and render. */
      const put = (value: string, caret: number) => {
        key.value = value;
        key.setSelectionRange(caret, caret);
        commit();
      };

      key.addEventListener("keydown", e => {
        const ev = e as KeyboardEvent;
        // The document behind must not also act on these: the equation has
        // the keyboard while it is open.
        ev.stopPropagation();
        if (ev.key === "Enter" || ev.key === "Escape") {
          ev.preventDefault();
          close();
          return;
        }
        if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

        const at = key.selectionStart ?? key.value.length;

        // The structures build and come apart as you type, the way they do in
        // the Desmos editor inside Bluebook — the one students already know.
        const edit = structuralEdit(ev.key, key.value, at, key.selectionEnd ?? at);
        if (edit) {
          ev.preventDefault();
          put(edit.raw, edit.caret);
          return;
        }
        // And Right steps OUT of one, rather than over a brace the student
        // never typed: numerator to denominator, then back to the baseline.
        if (ev.key === "ArrowRight" && key.selectionStart === key.selectionEnd) {
          const to = exitRight(key.value, at);
          if (to !== null) {
            ev.preventDefault();
            key.setSelectionRange(to, to);
            paint();
          }
        }
      });
    }

    const key = keyRef.current;
    key.value = raw;
    key.focus();
    // `pos` is where the clicked box's contents start in the source. An
    // empty box opens with the caret in it; one that already holds something
    // opens at the end of it, so typing extends rather than replaces.
    const ctx = pos == null ? null : slotCtx(raw, pos);
    const caret = ctx ? ctx.ctx.start + ctx.caret : raw.length;
    key.setSelectionRange(caret, caret);
    paint();

    // Measured on the NEXT FRAME: `open()` can run in the same tick the span
    // was inserted, when its rect is still 0x0 at the page origin.
    requestAnimationFrame(() => {
      const rootBox = root.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const k = rootBox.width / root.offsetWidth || 1;
      // The hidden input rides along with the equation, so the browser never
      // scrolls the page to reach it.
      if (keyRef.current) {
        keyRef.current.style.left = `${(box.left - rootBox.left) / k}px`;
        keyRef.current.style.top = `${(box.top - rootBox.top) / k}px`;
      }
      // Clamped to the EDITOR's column, not the window: the app's rail runs
      // down the left of the page, and a viewport clamp slid it underneath.
      const minLeft = Math.max(POP_MARGIN, rootBox.left);
      const maxLeft = Math.max(
        minLeft,
        Math.min(window.innerWidth - POP_MARGIN, rootBox.right) - POP_W,
      );
      const below = box.bottom + 8;
      setPalettePos({
        left: Math.max(minLeft, Math.min(maxLeft, box.left + box.width / 2 - POP_W / 2)),
        // Under the equation unless that would run off the bottom, in which
        // case above it — a panel you cannot see is no panel.
        top: below + POP_H > window.innerHeight - POP_MARGIN && box.top - POP_H - 8 > POP_MARGIN
          ? box.top - POP_H - 8
          : below,
      });
    });
  }, [readOnly, rootRef, close, commit, paint]);

  const refresh = React.useCallback(() => {
    const root = rootRef.current;
    if (root && katex) renderAllMath(katex, root);
  }, [rootRef, katex]);

  // Render whatever is in the editor once KaTeX is ready.
  React.useEffect(() => { refresh(); }, [refresh]);

  // Paint for an equation opened before KaTeX had loaded.
  React.useEffect(() => { if (active && katex) paint(); }, [active, katex, paint]);

  // A pointer anywhere outside the open equation and its panel finishes it.
  React.useEffect(() => {
    if (!active) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (active.contains(t) || t === keyRef.current) return;
      if ((t as HTMLElement).closest?.(".mq-pop")) return;
      close();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [active, close]);

  const preview = React.useCallback((value: string) => {
    if (!katex) return "";
    try {
      return katex.renderToString(value, { ...KATEX_OPTS, displayMode: false });
    } catch {
      return "";
    }
  }, [katex]);

  return { open, close, active, paletteOpen, tex, insert, preview, refresh, palettePos };
}
