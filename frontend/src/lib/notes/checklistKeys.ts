/**
 * Keyboard behaviour for `ul.check` (the checklist `BLOCKS.check()` builds),
 * which is ordinary document content now, not a widget (notes-block-spec.md
 * §3, owner 2026-12-22: "remove checklist as a thing from inserting").
 *
 * A headful Chromium probe (`node_modules/.scratch/probe-check*.js`, thrown
 * away after this landed) showed the browser already does most of the work
 * inside a plain `contenteditable`:
 * - Enter on a non-empty `<li>` splits it into two, same as any list.
 * - Enter on an empty `<li>` removes it and drops a bare `<div>` after the
 *   list instead of leaving the list, i.e. not quite an exit.
 * - Backspace at the start of an empty `<li>` just deletes the item, with
 *   no exit at all.
 * - Tab/Shift+Tab do nothing.
 *
 * So the real job is smaller than reimplementing list editing: normalise
 * what Enter already built, and add the three things the browser never
 * does (empty-item exit, Tab/Shift+Tab nesting, the `[]`+space shortcut).
 * Every function here is a plain DOM mutation — no `document.execCommand`
 * — so it is unit-tested in jsdom; the split/merge the browser does for
 * free is only verified in the browser journey.
 */

const CHECK = "ul.check";

/** The markup a fresh, unticked item's checkbox carries, matching `BLOCKS.check()`. */
export function checkBoxHTML(): string {
  return '<span class="box" contenteditable="false" data-act="check">✓</span>';
}

/** An item's own text, excluding the checkbox glyph that is always in the DOM. */
function itemText(li: HTMLLIElement): string {
  return [...li.children]
    .filter(c => !c.classList.contains("box"))
    .map(c => c.textContent ?? "")
    .join("");
}

/** A checklist item with nothing typed in it yet (or any more). */
export function isEmptyChecklistItem(li: HTMLLIElement): boolean {
  return itemText(li).trim().length === 0;
}

/** The outermost `ul.check` holding a list, climbing out of any Tab-nesting. */
function outermostList(ul: HTMLUListElement): HTMLUListElement {
  let cur = ul;
  for (;;) {
    const hostLi = cur.parentElement?.closest("li") ?? null;
    const outer = hostLi?.closest<HTMLUListElement>(CHECK) ?? null;
    if (!outer) return cur;
    cur = outer;
  }
}

/**
 * Give every `<li>` in a checklist its own checkbox back. A native Enter
 * split clones the item but drops the `.box` span — the one thing the
 * browser gets right unprompted is never duplicating it, so an item that
 * comes out of a split missing one is, by definition, the new item, and
 * it starts unticked regardless of what `data-done` it inherited from the
 * item it was split off (owner, 2026-12-22, notes-block-spec.md §3).
 */
export function normalizeChecklist(ul: HTMLUListElement): void {
  for (const li of ul.querySelectorAll("li")) {
    if ([...li.children].some(c => c.classList.contains("box"))) continue;
    li.setAttribute("data-done", "0");
    li.insertAdjacentHTML("afterbegin", checkBoxHTML());
  }
}

/**
 * Enter or Backspace on an empty item: remove it (and the list, once that
 * was its last item) and leave a plain paragraph in its place, right after
 * the OUTERMOST list — never nested — so backing out of a checklist always
 * lands in ordinary text at the top level.
 */
export function exitChecklist(li: HTMLLIElement): HTMLParagraphElement {
  const ul = li.closest<HTMLUListElement>(CHECK)!;
  const p = document.createElement("p");
  p.innerHTML = "<br>";
  outermostList(ul).after(p);
  li.remove();
  if (!ul.querySelector("li")) ul.remove();
  return p;
}

/** Put the caret at the start, or the end, of an element's own content. */
function placeCaret(el: HTMLElement, atStart: boolean): void {
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(atStart);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function caretAtStart(el: HTMLElement): void { placeCaret(el, true); }

/**
 * Put the caret at the end of an element's own content. Tab/Shift+Tab move
 * an `<li>` to a new parent, and nothing guarantees a browser keeps a Range
 * pointed at a node that was just reparented — it should, but a reparented
 * node is exactly the kind of DOM surgery `highlightCode`'s own caret-
 * restore dance exists for elsewhere in this editor, so this restores it
 * explicitly rather than trusting it survived.
 */
export function caretAtEnd(el: HTMLElement): void { placeCaret(el, false); }

/** The text span nesting/un-nesting should leave the caret in. */
function ownTextSpan(li: HTMLLIElement): HTMLElement | null {
  const span = [...li.children].find(c => !c.classList.contains("box") && c.tagName === "SPAN");
  return (span as HTMLElement | undefined) ?? null;
}

/** Tab: nest an item under the item above it. False when there is nothing to nest under. */
export function nestChecklistItem(li: HTMLLIElement): boolean {
  const prev = li.previousElementSibling;
  if (!prev || prev.tagName !== "LI") return false;
  let sub = prev.querySelector<HTMLUListElement>(CHECK);
  if (!sub || sub.parentElement !== prev) {
    sub = document.createElement("ul");
    sub.className = "check";
    prev.append(sub);
  }
  sub.append(li);
  return true;
}

/** Shift+Tab: move an item back out to the list that nests it. False when already at the top. */
export function unnestChecklistItem(li: HTMLLIElement): boolean {
  const ul = li.parentElement;
  const hostLi = ul?.parentElement?.closest("li") ?? null;
  if (!ul || ul.tagName !== "UL" || !hostLi) return false;
  hostLi.after(li);
  if (!ul.querySelector("li")) ul.remove();
  return true;
}

/** The checklist item the caret is in, or null when the caret isn't in one. */
export function currentChecklistItem(): HTMLLIElement | null {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  const li = anchorEl?.closest<HTMLLIElement>("li") ?? null;
  return li?.closest(CHECK) ? li : null;
}

/**
 * Enter/Backspace/Tab inside a checklist. Returns whether it was handled
 * (and so the caller must `preventDefault` the key): Tab always is, once
 * the caret is in a checklist at all, so the browser's own tab-to-next-
 * control behaviour never steals focus out of the editor.
 */
export function handleChecklistKeyDown(key: string, shiftKey: boolean): boolean {
  const li = currentChecklistItem();
  if (!li) return false;

  if (key === "Tab") {
    const moved = shiftKey ? unnestChecklistItem(li) : nestChecklistItem(li);
    const span = moved && ownTextSpan(li);
    if (span) caretAtEnd(span);
    return true;
  }
  if ((key === "Enter" || key === "Backspace") && isEmptyChecklistItem(li)) {
    caretAtStart(exitChecklist(li));
    return true;
  }
  return false;
}

/**
 * `[]` or `[ ]` followed by a space, at the start of an empty paragraph:
 * the universal to-do shortcut every product studied documents identically
 * (notes-block-spec.md §3). A trailing space lands in `textContent` as a
 * plain space or `&nbsp;` depending on where the caret is, so both match.
 */
const SHORTCUT = /^\[ ?\][  ]$/;

export function startChecklistFromShortcut(p: HTMLElement): HTMLUListElement | null {
  if (p.tagName !== "P" || !SHORTCUT.test(p.textContent ?? "")) return null;
  const ul = document.createElement("ul");
  ul.className = "check";
  ul.innerHTML = `<li data-done="0">${checkBoxHTML()}<span><br></span></li>`;
  p.replaceWith(ul);
  return ul;
}

/**
 * Run after every editor `input`: normalise whatever Enter just split in a
 * checklist, or turn a `[]`/`[ ]`+space paragraph into one. Both read the
 * live selection rather than the event target, because a plain text edit's
 * `input` event target is the editor's own contenteditable host, not the
 * span the student is actually typing in.
 */
export function handleChecklistInput(): void {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const anchorEl = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;
  if (!anchorEl) return;

  const ul = anchorEl.closest<HTMLUListElement>(CHECK);
  if (ul) { normalizeChecklist(ul); return; }

  const p = anchorEl.closest("p");
  if (!p?.parentElement?.hasAttribute("data-notes")) return;
  const started = startChecklistFromShortcut(p as HTMLElement);
  if (started) caretAtStart(started.querySelector("li span:last-child") as HTMLElement);
}
