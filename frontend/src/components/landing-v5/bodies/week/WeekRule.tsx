'use client';

/**
 * The week's wayfinding: a ruler of its seven days that stays at the top of
 * the window while the week is on screen, with one mark under the day in
 * view.
 *
 *   Week       the week's box: the ruler, then the days (./Day). It owns the
 *              columns both stand on (--week-gap), and what the ruler reads
 *              from the window (./weekWatch), written to its nodes, never to
 *              React state.
 *   WeekRuler  Monday to Sunday along a hairline. The five days the page
 *              tells are links to their rows (aria-current="location" on the
 *              one in view), each pressable across its whole column. Tuesday
 *              and Friday, the days the page leaves out, are a tick on the
 *              hairline, named only for assistive technology: a ruler's
 *              mark, not a tab that does nothing. Each name and tick starts
 *              on its column's line, the line a day's copy and frame start on.
 *
 * The mark slides to the day in view over 400 ms (ease-out) and jumps under
 * reduced motion. Above Monday nothing is marked. The ruler sticks on the
 * page's solid ground, under the page's nav while it shows.
 */
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { WRAP } from '../../kit';
import { aimJump, followNav, WEEK, watchDays } from './weekWatch';

export { markDay, WEEK, type WeekDay } from './weekWatch';

function useWeek(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const week = ref.current;
    if (!week) return;
    const offDays = watchDays(week);
    const offNav = followNav(week);
    return () => {
      offDays();
      offNav();
    };
  }, [ref]);
}

/** The ruler at the top of the week, which is also Monday's rule. */
export function WeekRuler() {
  return (
    <nav aria-label="The week" data-week-sticky="" className="sticky top-[var(--ruler-top,0px)] z-40 bg-[var(--ld-page)]">
      <div className={WRAP}>
        <div className="relative border-b border-moss-200">
          <ol className="m-0 grid list-none grid-cols-7 gap-x-[var(--week-gap)] p-0">
            {WEEK.map((day) => (
              <li key={day.short} className="relative flex min-h-12 items-end pb-2.5">
                {day.id ? (
                  <a
                    href={`#${day.id}`}
                    data-week-link={day.id}
                    aria-label={day.name}
                    onClick={() => aimJump(document.getElementById(day.id!))}
                    // The text starts on the column's line and the focus
                    // ring pads it; the hit area is the whole column, the
                    // ruler's height (the li is its box).
                    className="-mx-1 rounded-xs px-1 font-sans text-base font-semibold text-brand-forest no-underline underline-offset-4 before:absolute before:inset-0 before:content-[''] hover:underline max-sm:text-sm"
                  >
                    {day.short}
                  </a>
                ) : (
                  <>
                    <span aria-hidden className="absolute bottom-0 left-0 h-2 w-px bg-moss-300" />
                    <span className="sr-only">{day.name}</span>
                  </>
                )}
              </li>
            ))}
          </ol>
          <span
            aria-hidden
            data-week-mark
            className="absolute -bottom-px left-0 h-0.5 w-[calc((100%_-_6*var(--week-gap))/7)] translate-x-[calc(var(--day,0)*(100%_+_var(--week-gap)))] bg-brand-forest opacity-0 transition-[translate,opacity] duration-[400ms] ease-out group-data-[day]/week:opacity-100 motion-reduce:transition-none"
          />
        </div>
      </div>
    </nav>
  );
}

/** The week: the ruler, sticky over its days, and the days. A little air
 *  above it parts the act's title from Monday's statement. The box ends with
 *  the last frame, so the ruler leaves with it instead of standing over the
 *  next section; the air after it is the next section's own. */
export function Week({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useWeek(ref);
  return (
    <div className="pb-[clamp(16px,_3vh,_32px)] pt-[clamp(24px,_6vh,_72px)]">
      <div
        ref={ref}
        id="week"
        data-testid="landing-week"
        className="group/week relative [--week-gap:6px] sm:[--week-gap:12px] lg:[--week-gap:32px] [&>section:last-child]:pb-0"
      >
        <WeekRuler />
        {children}
      </div>
    </div>
  );
}
