/* The Sapling symbol: the bud, two leaves on a short stem.
 *
 * The drawing is `public/design/sapling/originals/logo-symbol.svg`; the browser
 * icon, `public/sapling-icon.svg`, is the same file. It is one shape in one
 * colour (#416207), and it is tinted where it sits on a dark ground (the nav
 * rail turns it white with a filter).
 *
 * Size it by height and take the width from `saplingSymbolWidth`, so a redraw
 * never leaves a stale proportion behind in a component. `saplingSymbol.test.ts`
 * reads the file and fails when the frame below no longer matches it. */

export const SAPLING_SYMBOL_SRC = "/design/sapling/originals/logo-symbol.svg";

/** The drawing's own frame: its `viewBox`, which fits the bud exactly. */
export const SAPLING_SYMBOL_FRAME = { width: 192.78, height: 240 } as const;

/** The width, in whole pixels, of the symbol drawn `height` pixels tall. */
export function saplingSymbolWidth(height: number): number {
  return Math.round(height * (SAPLING_SYMBOL_FRAME.width / SAPLING_SYMBOL_FRAME.height));
}
