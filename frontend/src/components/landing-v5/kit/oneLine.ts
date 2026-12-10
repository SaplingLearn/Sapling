/**
 * Every display heading on the landing is one line (owner, 2026-12-08): the
 * words never wrap, and where they are wider than their box the font size
 * comes down until they fit. CSS alone cannot promise that, because the
 * heading face differs by host (Gummi on saplinglearn.com, Aleo elsewhere;
 * docs/licensed-fonts.md) and the two set the same words at different widths.
 *
 * `ONE_LINE` goes on the heading (no wrapping, and never wider than its
 * box, so the box's width is what the words must fit). `fitOneLine` is its
 * callback ref: it measures once the fonts are in and again whenever the
 * heading's box changes size, and only ever shrinks the step's own size.
 * A heading that fits keeps its step's size untouched.
 *
 * Never give a one-line heading a width in `ch`: that width shrinks with the
 * font, so the fit would chase it.
 */

export const ONE_LINE = 'whitespace-nowrap max-w-full';

export function fitOneLine(el: HTMLElement | null): (() => void) | undefined {
  if (!el || typeof ResizeObserver === 'undefined') return undefined;
  const fit = () => {
    el.style.fontSize = '';
    const room = el.clientWidth;
    const need = el.scrollWidth;
    if (room <= 0 || need <= room) return;
    const size = parseFloat(getComputedStyle(el).fontSize);
    el.style.fontSize = `${Math.floor(((size * room) / need) * 10) / 10}px`;
  };
  // The box and its parent: a heading sized to its words (in a centred
  // column) only grows back when its parent does.
  const watch = new ResizeObserver(fit);
  watch.observe(el);
  if (el.parentElement) watch.observe(el.parentElement);
  void document.fonts?.ready.then(fit);
  fit();
  return () => watch.disconnect();
}
