/**
 * The screen-size sweep (docs/design/quiz-v2-takeover.md §7).
 *
 * A design is drawn once, at 1440×900, and has to hold on eleven desktop
 * sizes. "Hold" is defined, not judged: **a component never changes size;
 * only the space around it does.** This renders one screen at every
 * supported size and checks exactly that, against the screen's own
 * measurements at the design size:
 *
 *   - every component is the width and height it is at 1440×900;
 *   - nothing is clipped, and nothing overlaps, that was not at 1440×900;
 *   - nothing sticks out of the viewport sideways and nothing scrolls
 *     sideways;
 *   - what should be centred is centred, the leftover split equally;
 *   - what must stay on screen (a session's Check) is on screen;
 *   - the space that DOES change is the band's (`lib/screenBands.ts`).
 *
 * "Every component" is every element under the screen's root that carries a
 * `data-testid`, which is how this app already names the things a person
 * would point at. A screen passes the list of ones that are layout, not
 * components (a full-width band, a scroller): those are `flexible`, and
 * the rest must not move a pixel.
 *
 * Clipping and overlap are compared with the design size rather than
 * forbidden outright, because both exist on purpose: a long concept name
 * is ellipsed, a hotspot sits on its diagram. What a screen size must not
 * do is add one.
 *
 * It resizes one live page instead of reloading per size: a reload would
 * measure eleven fresh renders (and eleven model calls), and what a student
 * with a window does is resize.
 */
import { expect, type Page } from "@playwright/test";

import {
  DESIGN_VIEWPORT,
  SUPPORTED_VIEWPORTS,
  bandSpace,
  heightBand,
  widthBand,
  type BandSpace,
  type BandSurface,
} from "../../src/lib/screenBands";

/** Browser layout rounds fractional CSS pixels; anything past this is real. */
const SLACK = 0.5;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Measured {
  vw: number;
  vh: number;
  /** Every rendered `[data-testid]` under the root; a repeat is `id#2`. */
  parts: Record<string, Box>;
  /** Boxes whose content is cut off by their own `overflow: hidden`. */
  clipped: string[];
  /** Pairs of parts that intersect without one containing the other. */
  overlaps: string[];
  /** Scroll containers (the page included) that scroll sideways. */
  sideways: string[];
}

export interface SweepOptions {
  /** What this screen is called in a failure message. */
  screen: string;
  /** The screen's root. Parts are the `[data-testid]`s under it. */
  root: string;
  /** Which surface's band space it is laid out in (`data-bands`). */
  surface: BandSurface;
  /** Testids that are layout, not components: their size may follow the viewport. */
  flexible?: readonly string[];
  /** Selectors that must sit centred in `frame` (default: the viewport). */
  centred?: readonly string[];
  /** The box centring is measured against, e.g. the app shell beside its rail. */
  frame?: string;
  /** Selectors that must be wholly on screen without scrolling. */
  onScreen?: readonly string[];
  /**
   * A bar stuck to the bottom of the page's own scroller (`position:
   * sticky`), which the rest of the page scrolls under. What is behind it
   * cannot be seen, so it overlaps nothing: the same rule as a part cut by
   * its scroller, for a layout where the bar lives inside the scroller.
   */
  stuck?: string;
  /** Read a length off the page and say which band token it must equal. */
  space?: readonly SpaceCheck[];
  /** Extra per-size assertions a screen needs. */
  also?: (at: { width: number; height: number; band: BandSpace; measured: Measured }) => void | Promise<void>;
}

export interface SpaceCheck {
  /** What it is, for the message: "the header's inset". */
  what: string;
  selector: string;
  /** A computed-style property in px (`paddingLeft`, `rowGap`, `height`). */
  property: string;
  /** The px it must be: from the band's six tokens, or from the size itself. */
  want: (band: BandSpace, at: { width: number; height: number }) => number;
}

/** Let any one-shot entrance finish, then two frames for layout. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
}

async function measure(page: Page, root: string, stuck?: string): Promise<Measured> {
  return page.evaluate(([rootSelector, stuckSelector]) => {
    const rootEl = document.querySelector(rootSelector);
    if (!rootEl) throw new Error(`no ${rootSelector} on the page`);
    const name = (el: Element): string => {
      const id = el.getAttribute("data-testid");
      if (id) return id;
      const cls = (el.getAttribute("class") ?? "").split(/\s+/).slice(0, 3).join(".");
      const owner = el.closest("[data-testid]")?.getAttribute("data-testid") ?? "?";
      return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""} in ${owner}`;
    };

    const parts: Record<string, { x: number; y: number; w: number; h: number }> = {};
    const nodes: [string, Element][] = [];
    const seen: Record<string, number> = {};
    for (const el of rootEl.querySelectorAll("[data-testid]")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const id = el.getAttribute("data-testid") as string;
      seen[id] = (seen[id] ?? 0) + 1;
      const key = seen[id] > 1 ? `${id}#${seen[id]}` : id;
      parts[key] = { x: r.left, y: r.top, w: r.width, h: r.height };
      nodes.push([key, el]);
    }

    const clipped: string[] = [];
    const sideways: string[] = [];
    const page = document.scrollingElement as HTMLElement;
    if (page.scrollWidth > page.clientWidth + 1) sideways.push("the page");
    for (const el of [rootEl, ...rootEl.querySelectorAll("*")]) {
      if (!(el instanceof HTMLElement)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // sr-only and collapsed boxes
      const cs = getComputedStyle(el);
      const wide = el.scrollWidth > el.clientWidth + 1;
      const tall = el.scrollHeight > el.clientHeight + 1;
      const cuts = (v: string) => v === "hidden" || v === "clip";
      if ((cuts(cs.overflowX) && wide) || (cuts(cs.overflowY) && tall)) clipped.push(name(el));
      if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && wide) sideways.push(name(el));
    }

    // What of a part can be SEEN: its box, cut down by every scroller it
    // sits in. A long question scrolls under the verdict row and the
    // footer by design; the part of it that is scrolled away overlaps
    // nothing, and counting it would forbid the scroller from scrolling.
    const stuckEl = document.querySelector(stuckSelector);
    const seenBox = (el: Element, box: { x: number; y: number; w: number; h: number }) => {
      let left = box.x;
      let top = box.y;
      let right = box.x + box.w;
      let bottom = box.y + box.h;
      for (let up = el.parentElement; up; up = up.parentElement) {
        const cs = getComputedStyle(up);
        // The shorthand reads "visible" only when neither axis cuts.
        if (cs.overflow === "visible") continue;
        const r = up.getBoundingClientRect();
        left = Math.max(left, r.left);
        top = Math.max(top, r.top);
        right = Math.min(right, r.right);
        bottom = Math.min(bottom, r.bottom);
      }
      // ...and by the bar the page scrolls under (`stuck`), for every part
      // that is not the bar's own.
      if (stuckEl && !stuckEl.contains(el)) bottom = Math.min(bottom, stuckEl.getBoundingClientRect().top);
      return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) };
    };
    const visible = Object.fromEntries(nodes.map(([key, el]) => [key, seenBox(el, parts[key])]));

    const overlaps: string[] = [];
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const [a, ea] = nodes[i];
        const [b, eb] = nodes[j];
        if (ea.contains(eb) || eb.contains(ea)) continue;
        const ra = visible[a];
        const rb = visible[b];
        const dx = Math.min(ra.x + ra.w, rb.x + rb.w) - Math.max(ra.x, rb.x);
        const dy = Math.min(ra.y + ra.h, rb.y + rb.h) - Math.max(ra.y, rb.y);
        if (dx > 1 && dy > 1) overlaps.push(`${a} × ${b}`);
      }
    }

    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      parts,
      clipped: [...new Set(clipped)].sort(),
      overlaps: overlaps.sort(),
      sideways,
    };
    // No bar: a selector that matches nothing.
  }, [root, stuck ?? ":not(*)"] as const);
}

async function boxOf(page: Page, selector: string): Promise<Box | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, selector);
}

async function pxOf(page: Page, selector: string, property: string): Promise<number> {
  return page.evaluate(
    ([sel, prop]) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`no ${sel} on the page`);
      return parseFloat((getComputedStyle(el) as unknown as Record<string, string>)[prop]);
    },
    [selector, property] as const,
  );
}

/** One line per problem, so a failure names everything that is wrong at a size. */
function sizeProblems(design: Measured, here: Measured, flexible: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const [key, was] of Object.entries(design.parts)) {
    const id = key.replace(/#\d+$/, "");
    const now = here.parts[key];
    if (!now) {
      out.push(`${key} is on screen at the design size and gone here`);
      continue;
    }
    if (!flexible.has(id)) {
      if (Math.abs(now.w - was.w) > SLACK) out.push(`${key} is ${now.w}px wide; it is ${was.w} at the design size`);
      if (Math.abs(now.h - was.h) > SLACK) out.push(`${key} is ${now.h}px tall; it is ${was.h} at the design size`);
    }
    if (now.x < -SLACK || now.x + now.w > here.vw + SLACK) {
      out.push(`${key} runs from ${now.x} to ${now.x + now.w}, outside a ${here.vw}px viewport`);
    }
  }
  for (const key of Object.keys(here.parts)) {
    if (!(key in design.parts)) out.push(`${key} appears here and is not on screen at the design size`);
  }
  return out;
}

const added = (design: readonly string[], here: readonly string[]): string[] =>
  here.filter((entry) => !design.includes(entry));

/** Is each one centred in the frame, the leftover split equally? */
async function centredProblems(page: Page, options: SweepOptions, here: Measured): Promise<string[]> {
  const out: string[] = [];
  const frame = options.frame ? await boxOf(page, options.frame) : { x: 0, y: 0, w: here.vw, h: here.vh };
  for (const selector of options.centred ?? []) {
    const box = await boxOf(page, selector);
    if (!box || !frame) {
      out.push(`${selector} (to be centred) is not on the page`);
      continue;
    }
    const left = box.x - frame.x;
    const right = frame.x + frame.w - (box.x + box.w);
    if (Math.abs(left - right) > 1) out.push(`${selector} has ${left}px on its left and ${right}px on its right`);
  }
  return out;
}

/** Is each one wholly inside the window, without scrolling? */
async function onScreenProblems(page: Page, options: SweepOptions, here: Measured): Promise<string[]> {
  const out: string[] = [];
  for (const selector of options.onScreen ?? []) {
    const box = await boxOf(page, selector);
    if (!box) {
      out.push(`${selector} (to stay on screen) is not on the page`);
      continue;
    }
    const inside =
      box.x >= -SLACK && box.y >= -SLACK && box.x + box.w <= here.vw + SLACK && box.y + box.h <= here.vh + SLACK;
    if (!inside) out.push(`${selector} is not wholly on screen: ${JSON.stringify(box)}`);
  }
  return out;
}

/** Is the space that follows the viewport the band's? */
async function spaceProblems(
  page: Page,
  options: SweepOptions,
  band: BandSpace,
  size: { width: number; height: number },
): Promise<string[]> {
  const out: string[] = [];
  for (const check of options.space ?? []) {
    const got = await pxOf(page, check.selector, check.property);
    const want = check.want(band, size);
    if (Math.abs(got - want) > SLACK) out.push(`${check.what} is ${got}px; this band's is ${want}`);
  }
  return out;
}

/** Everything wrong with the screen at the size the page is now. */
async function problemsHere(
  page: Page,
  options: SweepOptions,
  design: Measured,
  size: { width: number; height: number },
): Promise<string[]> {
  const here = await measure(page, options.root, options.stuck);
  const band = bandSpace(options.surface, size.width, size.height);
  const problems = sizeProblems(design, here, new Set(options.flexible ?? []));
  for (const item of added(design.clipped, here.clipped)) problems.push(`${item} is clipped`);
  for (const pair of added(design.overlaps, here.overlaps)) problems.push(`${pair} overlap`);
  for (const item of here.sideways) problems.push(`${item} scrolls sideways`);
  problems.push(...(await centredProblems(page, options, here)));
  problems.push(...(await onScreenProblems(page, options, here)));
  problems.push(...(await spaceProblems(page, options, band, size)));
  if (options.also) {
    try {
      await options.also({ ...size, band, measured: here });
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  return problems;
}

/**
 * Check the screen now on the page at every supported size.
 *
 * Leaves the viewport at the design size. Fails once, listing everything
 * wrong at each size.
 */
export async function sweepViewports(page: Page, options: SweepOptions): Promise<void> {
  const [dw, dh] = DESIGN_VIEWPORT;
  await page.setViewportSize({ width: dw, height: dh });
  await settle(page);
  const design = await measure(page, options.root, options.stuck);
  expect(Object.keys(design.parts).length, `${options.screen}: nothing to measure under ${options.root}`).toBeGreaterThan(0);

  const failures: string[] = [];
  for (const [width, height] of SUPPORTED_VIEWPORTS) {
    await page.setViewportSize({ width, height });
    await settle(page);
    const problems = await problemsHere(page, options, design, { width, height });
    if (problems.length > 0) {
      failures.push(
        `${width}×${height} (${widthBand(width).name}/${heightBand(height).name}):\n` +
          problems.map((p) => `    ${p}`).join("\n"),
      );
    }
  }

  await page.setViewportSize({ width: dw, height: dh });
  await settle(page);
  expect(failures, `${options.screen} does not hold at every supported size:\n${failures.join("\n")}\n`).toEqual([]);
}
