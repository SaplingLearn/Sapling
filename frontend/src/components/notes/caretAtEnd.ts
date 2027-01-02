/** Put the caret at the end of a line of the notes, without moving the page. */
export function caretAtEnd(ed: HTMLElement, line: HTMLElement): void {
  ed.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(line);
  // A blank line's `<br>` is what gives it a height: the caret goes before it.
  range.collapse(!line.textContent);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
