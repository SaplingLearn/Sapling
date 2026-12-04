/**
 * What the week's ruler (./WeekRule) reads from the window, written to DOM
 * nodes, never to React state:
 *
 *   watchDays   the day in view: the last told day whose row's top has
 *               passed a line just above the window's middle, read when an
 *               IntersectionObserver over the five rows reports. Above
 *               Monday nothing is marked.
 *   followNav   the page's nav hides while you scroll down and returns as you
 *               scroll up; the ruler, and the day's copy stuck under it,
 *               stand under the nav (--ruler-top on the week). Their sticky
 *               top jumps; what moved slides there over 400 ms with the nav
 *               (a translate, FLIP), and jumps under reduced motion.
 *   scroll padding  while the week is mounted, the page's scroll-padding-top
 *               is the ruler's bottom edge (--week-ruler-bottom on <html>),
 *               so a ruler jump lands a row under the ruler and a control
 *               that takes focus is never scrolled under it (WCAG 2.4.11).
 */

export interface WeekDay {
  /** "Mon" */
  short: string;
  /** "Monday" */
  name: string;
  /** The row's id, for the days the page tells. */
  id?: string;
}

export const WEEK: readonly WeekDay[] = [
  { short: 'Mon', name: 'Monday', id: 'week-monday' },
  { short: 'Tue', name: 'Tuesday' },
  { short: 'Wed', name: 'Wednesday', id: 'week-wednesday' },
  { short: 'Thu', name: 'Thursday', id: 'week-thursday' },
  { short: 'Fri', name: 'Friday' },
  { short: 'Sat', name: 'Saturday', id: 'week-saturday' },
  { short: 'Sun', name: 'Sunday', id: 'week-sunday' },
];

/** The ruler's height: 48 px of day names and its hairline. */
export const RULER_HEIGHT = 49;

/** The line a row's top must pass to be the day in view: 45% down the
 *  window, just above its middle. */
const LINE = 0.45;
/** Two observers over the five rows, used only to say when to look again:
 *  a row's top crossing the line, and a row entering or leaving the window
 *  (a jump that crosses no line still moves some row in or out). */
const TRIGGERS: IntersectionObserverInit[] = [{ rootMargin: '0px 0px -55% 0px' }, { rootMargin: '0px' }];
/** The nav's own show/hide timing (landing-v5/Navbar). */
const MOVE = { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

/** Marks `day` (or nothing) on the week's box and its links. */
export function markDay(week: HTMLElement, day: WeekDay | undefined) {
  if (day?.id) {
    week.dataset.day = day.id;
    week.style.setProperty('--day', String(WEEK.indexOf(day)));
  } else {
    delete week.dataset.day;
  }
  week.querySelectorAll<HTMLElement>('[data-week-link]').forEach((a) => {
    if (a.dataset.weekLink === day?.id) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  });
}

/** Below Sunday the day in view stays Sunday while the ruler still stands
 *  over its frame. */
export function watchDays(week: HTMLElement): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  const rows = WEEK.flatMap((d) => {
    const row = d.id ? document.getElementById(d.id) : null;
    return row ? [{ day: d, row }] : [];
  });
  const look = () => {
    const line = window.innerHeight * LINE;
    markDay(week, rows.filter(({ row }) => row.getBoundingClientRect().top <= line).at(-1)?.day);
  };
  const observers = TRIGGERS.map((options) => new IntersectionObserver(look, options));
  for (const io of observers) for (const { row } of rows) io.observe(row);
  return () => observers.forEach((io) => io.disconnect());
}

const reducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the ruler's top goes: under the nav while it shows, else 0. Read
 *  two ways: at once from the move the nav was just asked to make (its
 *  inline transform and opacity), then from where it actually stands when
 *  its transition ends, so a change in how the nav hides can never leave
 *  the ruler under it for longer than one move. */
function navBottom(bar: HTMLElement, settled: boolean): number {
  if (!settled) return bar.style.transform.includes('-100%') || bar.style.opacity === '0' ? 0 : bar.offsetHeight;
  if (getComputedStyle(bar).opacity === '0') return 0;
  return Math.max(0, Math.round(bar.getBoundingClientRect().bottom));
}

/** Sets the week's sticky top; whatever it moved (the ruler, a stuck copy
 *  column: [data-week-sticky]) slides from where it stood. */
function moveStuck(week: HTMLElement, top: string, animate: boolean) {
  const stuck = animate ? [...week.querySelectorAll<HTMLElement>('[data-week-sticky]')] : [];
  const first = stuck.map((el) => el.getBoundingClientRect().top);
  week.style.setProperty('--ruler-top', top);
  stuck.forEach((el, i) => {
    const moved = el.getBoundingClientRect().top - first[i];
    if (moved && typeof el.animate === 'function') el.animate([{ transform: `translateY(${-moved}px)` }, { transform: 'none' }], MOVE);
  });
}

/** Before a ruler link jumps to `target`: the page's nav hides on the way
 *  down and shows on the way up, so the jump is aimed at where the ruler
 *  will stand when it lands, not where it stands now. */
export function aimJump(target: HTMLElement | null) {
  if (!target) return;
  const bar = document.querySelector<HTMLElement>('.sapling-nav');
  const down = target.getBoundingClientRect().top > 0;
  const top = down || !bar ? 0 : bar.offsetHeight;
  document.documentElement.style.setProperty('--week-ruler-bottom', `${top + RULER_HEIGHT}px`);
}

/** Follows the nav (see the module comment) and owns the page's scroll
 *  padding while the week is mounted. */
export function followNav(week: HTMLElement): () => void {
  const root = document.documentElement;
  const bar = document.querySelector<HTMLElement>('.sapling-nav');
  let top = -1;
  const place = (next: number) => {
    if (next === top) return;
    moveStuck(week, `${next}px`, top >= 0 && !reducedMotion());
    top = next;
    root.style.setProperty('--week-ruler-bottom', `${next + RULER_HEIGHT}px`);
  };
  root.style.setProperty('scroll-padding-top', 'var(--week-ruler-bottom)');
  place(bar ? navBottom(bar, false) : 0);
  const undo = () => {
    root.style.removeProperty('scroll-padding-top');
    root.style.removeProperty('--week-ruler-bottom');
  };
  if (!bar || typeof MutationObserver === 'undefined') return undo;
  const mo = new MutationObserver(() => place(navBottom(bar, false)));
  mo.observe(bar, { attributes: true, attributeFilter: ['style'] });
  const settle = (e: TransitionEvent) => {
    if (e.target === bar) place(navBottom(bar, true));
  };
  bar.addEventListener('transitionend', settle);
  return () => {
    mo.disconnect();
    bar.removeEventListener('transitionend', settle);
    undo();
  };
}
