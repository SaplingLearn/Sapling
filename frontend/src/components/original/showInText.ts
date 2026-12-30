/** Take the reader to some words of a text, and mark their paragraph for a moment. */

/** How long the paragraph stays marked. */
const MARK_MS = 4000;
const MARK = ["bg-highlight", "rounded-sm"];

/** Letters and digits only: the words are the same whatever is between them. */
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The smallest element of `root` that holds all of `quote`. */
export function holderOf(root: HTMLElement, quote: string): HTMLElement | null {
  const words = plain(quote);
  if (!words || !plain(root.textContent ?? "").includes(words)) return null;
  let at = root;
  for (;;) {
    const inside = [...at.children].find(
      (el): el is HTMLElement => el instanceof HTMLElement && plain(el.textContent ?? "").includes(words),
    );
    if (!inside) return at;
    at = inside;
  }
}

/** The text is drawn a moment after its page is, so it is looked for again. */
const TRY_MS = 100;
const TRIES = 30;

/** How many of a passage's words find its first paragraph. */
const START_WORDS = 5;

export function showInText(root: HTMLElement | null, quote: string, onMissing: () => void, tries = TRIES): void {
  let holder = root && holderOf(root, quote);
  // A passage over two paragraphs is held by all of the text: go to where it starts.
  if (holder?.querySelector("p, li")) {
    holder = holderOf(holder, quote.split(/\s+/).slice(0, START_WORDS).join(" "));
  }
  if (!holder) {
    if (tries > 0 && root?.isConnected) setTimeout(() => showInText(root, quote, onMissing, tries - 1), TRY_MS);
    else if (root?.isConnected) onMissing();
    return;
  }
  holder.scrollIntoView({ block: "center" });
  const marked = holder;
  marked.classList.add(...MARK);
  setTimeout(() => marked.classList.remove(...MARK), MARK_MS);
}
