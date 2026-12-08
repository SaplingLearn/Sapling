'use client';

/**
 * Fixed navbar — full-bleed: clear over the hero, solid past it.
 *
 * Over the hero there is no scrim behind it. The bar used to carry a 92px
 * blurred band tinted off-white, which read as a frosted overlay across the
 * top of the page; over the hero the bar sits directly on the hero's ground.
 *
 * Past the hero (navTheme's `useNavSolid`) the bar has a ground of its own:
 * the page's colour, solid, with a moss-100 hairline under it, faded in
 * while the bar is still hidden on the way down. It hides on the way down
 * and comes back on the way up (useLanding), and when it came back clear it
 * let what scrolled beneath show through: over the guardrails band's dark
 * slab its wordmark measured 1.52:1 and Sign In 2.09:1, and the wordmark ran
 * into the band's label. On its own ground they are 6.38:1 and 4.63:1
 * wherever it is shown. The hairline is an inset shadow, so the bar keeps
 * its height (pinnedParts/checkFit's NAV_CLEAR) and hides whole. Never glass
 * or blur (brand.md: surfaces are solid).
 *
 * While keyboard focus is inside it, it is shown, whichever way the page
 * last scrolled: Tab never lands on a control that is off the screen.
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
 *
 * The bar's show/hide transform is written directly to the node by
 * useLanding's scroll handler, not through React.
 */

import { SaplingWordmark } from '@/components/SaplingWordmark';
import { useNavSolid, type NavTheme } from './navTheme';
import { cn } from "@/lib/cn";

/** The bar's entrance and show/hide, and its ground fading in and out. */
const BAR_MOTION =
  '[transition:opacity_800ms_var(--ease-out),_transform_400ms_var(--ease-out),_background-color_var(--dur-slow)_var(--ease-out),_box-shadow_var(--dur-slow)_var(--ease-out)]';
/** Past the hero: the page's own ground, solid, and a hairline under it. */
const SOLID = 'bg-[var(--ld-page)] [box-shadow:inset_0_-1px_0_var(--color-moss-100)]';
/** Over the hero: no ground (the same shadow, clear, so the two tween). */
const CLEAR = 'bg-transparent [box-shadow:inset_0_-1px_0_transparent]';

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
  /** True on a wide window: Sign In stands in the window's top right corner,
   *  24px from each edge to its letters, rather than on the page's side
   *  margin (asked for on 2026-12-06). The wordmark keeps the margin: the
   *  page below is set on it. */
  corner?: boolean;
  /** The text link's words: "Sign In", or "Open app" for a visitor who is
   *  already signed in (the page then points `onSignIn` into the app). */
  signInLabel?: string;
}) {
  const solid = useNavSolid(navRef);
  return (
    <nav
      ref={navRef}
      data-surface={solid ? 'solid' : 'clear'}
      className={cn("sapling-nav", "fixed top-0 left-0 right-0 z-50 py-5 px-[max(4.2vw,22px)]", BAR_MOTION, solid ? SOLID : CLEAR, "has-[:focus-visible]:[transform:none]!", exploring ? "pointer-events-none" : "pointer-events-auto", heroMounted ? "[transform:translateY(0)]" : "[transform:translateY(-30px)]")}
      style={{ opacity: exploring ? 0 : heroMounted ? 1 : 0 }}
    >
      <div className="ld-nav-row flex items-center justify-between gap-5">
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

        <div className={cn('ld-nav-actions flex items-center gap-5.5 flex-nowrap shrink-0', corner && 'self-start -mt-0.5 -mr-[calc(max(4.2vw,22px)_-_24px)]')}>
          <button
            data-testid="signin-trigger"
            onClick={onSignIn}
            className="ld-navlink ld-nav-signin font-sans font-bold text-lg tracking-[0.02em] [transition:color_400ms] whitespace-nowrap [background:none] border-0 cursor-pointer"
            style={{ color: theme.ink }}
          >
            {signInLabel}
          </button>
          {getStarted && (
            <button
              data-testid="landing-get-started"
              onClick={onGetStarted}
              style={{ background: theme.btnBg, color: theme.btnFg, boxShadow: theme.lift }}
              className="ld-btn-solid ld-nav-cta border-0 rounded-[7px] py-[11px] px-[21px] font-sans font-semibold text-lg cursor-pointer whitespace-nowrap [transition:filter_200ms,_background_500ms,_color_500ms]"
            >
              Get Started
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}
