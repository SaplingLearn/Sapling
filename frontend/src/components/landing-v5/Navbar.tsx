'use client';

/**
 * The landing's top row on a tablet or wider (a phone has its own bar:
 * PhoneNavBar): the wordmark and Sign In, full-bleed, at the top of
 * the page, with no bar under them (owner, 2026-12-08: "drop the entire
 * bar"). The wordmark is not fixed: it scrolls away with the hero. Sign In
 * (with Get Started where the bar has it) stays in the window's top right
 * the whole way down (owner, 2026-12-08: "always there as the user
 * scrolls"), as bare words: no band, blur or hairline ever crosses the
 * page, and nothing pops in or out. Over the hero it sits on the hero's own
 * ground, which is drawn for it. Past a stacked hero (phones, narrow
 * windows), where the sections run under the corner, Get Started slides
 * away and Sign In fills in as the solid button, so it reads over whatever
 * passes beneath (`condensed`). (A fixed bar, hidden on a scroll down and
 * shown on any scroll up, then solid, then frosted past the hero, were each
 * tried and dropped.)
 *
 * The words are set bold in Sapling's own colours, with no shadow behind
 * them. A scrim, per-group capsules, a glow on the glyphs and ink that
 * switched with the backdrop were all tried and rejected.
 *
 * Ported from `Sapling Landing v5.dc.html`. Two things separate it from the
 * v4 bar it replaces:
 *
 * 1. No max-width wrapper. The horizontal padding is `max(4.2vw,22px)`,
 *    which is *exactly* the hero grid's side padding — that equality is what
 *    puts the leaf mark and the Get Started button on the wordmark's optical
 *    edges. Change one and you must change the other.
 * 2. Every colour comes from a theme object rather than a literal, so the bar
 *    can invert over the dark acts. See navTheme.ts.
 *
 * The bar is the wordmark and the two actions, nothing else. v4's page-link
 * row (About, Wiki, Gallery, News, FAQ), its under-1280px "Pages" dropdown
 * and a Ko-fi "Support us" pill were each restored here for a while and each
 * dropped again as unnecessary on the landing: the footer (Closing.tsx) is
 * the complete index, and the companion pages keep their own full navbar in
 * CompanionShell. The divider that fenced the actions off from the row went
 * with the row. The `rule` and `pill*` fields in navTheme.ts are unused.

 */

import { SaplingWordmark } from '@/components/SaplingWordmark';
import type { NavTheme } from './navTheme';
import { cn } from "@/lib/cn";
import { TOUCH_LINK } from './kit/typography';

/** The row's entrance: it comes down into place as the hero mounts. */
const ROW_MOTION = '[transition:transform_400ms_var(--ease-out)]';
const risen = (on: boolean) => (on ? '[transform:translateY(0)]' : '[transform:translateY(-30px)]');

/** The actions, held in the window's top right: level with the wordmark
 *  (the row's padding, the wordmark's 40px line). A phone's row is
 *  tighter (components.css, under 640px). */
const HELD = 'fixed z-50 top-5 right-[max(4.2vw,22px)] h-10 max-sm:top-3.5 max-sm:right-[18px]';

/** Sign In and Get Started change face together, over the same time. */
const FOLD = '[transition-duration:420ms] [transition-timing-function:var(--ease-out)]';

export function Navbar({
  navRef,
  heroMounted,
  exploring,
  theme,
  onLogoClick,
  onSignIn,
  onGetStarted,
  getStarted = true,
  logo = true,
  corner = false,
  signInLabel = 'Sign In',
  condensed = false,
}: {
  navRef: React.RefObject<HTMLElement | null>;
  heroMounted: boolean;
  exploring: boolean;
  theme: NavTheme;
  onLogoClick: () => void;
  onSignIn: () => void;
  onGetStarted: () => void;
  /** False where the hero carries the sign-up itself (the split hero, under
   *  its lockup): the bar is Sign In alone, with no Get Started. */
  getStarted?: boolean;
  /** False while a hero that shows the name large stands under the bar: the
   *  small wordmark fades out (keeping its place) and comes back once the
   *  hero has scrolled away. */
  logo?: boolean;
  /** True on a wide window: Sign In stands alone at the top right, larger
   *  (18px on a laptop, up to 22px), on the page's side margin and a little
   *  down from the top. Tucked 24px into the corner (2026-12-06) it read
   *  small and pushed into the corner (owner, 2026-12-08). */
  corner?: boolean;
  /** The text link's words: "Sign In", or "Open app" for a visitor who is
   *  already signed in (the page then points `onSignIn` into the app). */
  signInLabel?: string;
  /** True once a stacked hero has scrolled away: Get Started slides out to
   *  the right (the hero and the closing carry the sign-up) and Sign In,
   *  alone in the corner, takes the solid button's face. As bare words it
   *  ran into the headings scrolling under it on a phone. */
  condensed?: boolean;
}) {
  const solid = condensed && getStarted;
  return (
    <nav
      ref={navRef}
      className={cn("sapling-nav", "absolute top-0 left-0 right-0 z-50 py-5 px-[max(4.2vw,22px)] [transition:opacity_800ms_var(--ease-out)]", exploring ? "pointer-events-none" : "pointer-events-auto")}
      style={{ opacity: exploring ? 0 : heroMounted ? 1 : 0 }}
    >
      {/* No transform on the nav itself: it would hold the actions to it
          instead of to the window. */}
      <div className={cn('ld-nav-row flex items-center justify-between gap-5', ROW_MOTION, risen(heroMounted))}>
        <button
          onClick={onLogoClick}
          aria-hidden={!logo || undefined}
          tabIndex={logo ? undefined : -1}
          data-testid="landing-nav-logo"
          className={cn('ld-nav-logo flex items-center gap-[5px] [background:none] border-0 cursor-pointer p-0 [transition:opacity_400ms_ease]', logo ? 'opacity-100' : 'opacity-0 pointer-events-none')}
        >
          <SaplingWordmark
            width={132}
            className="ld-nav-mark"
            style={{ filter: theme.logoFilter, transition: 'filter 500ms' }}
          />
        </button>
      </div>
      <div className={cn('ld-nav-actions flex items-center gap-5.5 flex-nowrap', HELD, ROW_MOTION, risen(heroMounted), corner && 'mt-[clamp(6px,_0.9vw,_14px)]')}>
        <button
          data-testid="signin-trigger"
          onClick={onSignIn}
          className={cn(
            'ld-navlink ld-nav-signin font-sans font-bold text-lg tracking-[0.02em] whitespace-nowrap border-0 rounded-[7px] cursor-pointer [transition-property:color,background-color,box-shadow,padding]',
            FOLD,
            corner && 'text-[length:clamp(18px,_1.25vw,_22px)]',
            // Bare words are one line of type: on a touch screen their
            // target reaches past them (TOUCH_LINK).
            solid ? 'ld-btn-solid py-2.5 px-3.5 sm:py-[11px] sm:px-[21px]' : ['p-0', TOUCH_LINK],
          )}
          style={solid ? { background: theme.btnBg, color: theme.btnFg, boxShadow: theme.lift } : { background: 'transparent', color: theme.ink }}
        >
          {signInLabel}
        </button>
        {getStarted && (
          // Folds to no width (and out of the row's gap) as it slides out:
          // nothing clips it, the button runs on past the window's edge.
          <div
            inert={solid || undefined}
            className={cn(
              'flex [transition-property:max-width,margin]',
              FOLD,
              solid ? 'max-w-0 -ml-3.5 sm:-ml-5.5' : 'max-w-48 ml-0',
            )}
          >
            <button
              data-testid="landing-get-started"
              onClick={onGetStarted}
              style={{ background: theme.btnBg, color: theme.btnFg, boxShadow: theme.lift }}
              className={cn(
                'ld-btn-solid ld-nav-cta border-0 rounded-[7px] py-[11px] px-[21px] font-sans font-semibold text-lg cursor-pointer whitespace-nowrap',
                solid
                  ? 'opacity-0 invisible [transition:filter_200ms,_opacity_250ms,_visibility_0s_linear_250ms]'
                  : 'opacity-100 visible [transition:filter_200ms,_opacity_300ms_120ms]',
              )}
            >
              Get Started
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
