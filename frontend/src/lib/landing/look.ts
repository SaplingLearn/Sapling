/**
 * The landing page's two looks, while we decide between them.
 *
 *  - `cool`: the landing as it shipped — a cool green-grey ground, moss ink,
 *    and the landing's own mastery palette (green "Learning", coral
 *    "Struggling"), drawn as round dots with a mastery ring.
 *  - `warm`: the signed-in app's look — warm paper (`--bg`), the app's ink
 *    ramp, the app's mastery colours and words (`lib/mastery`), and the
 *    tree's hand-drawn node outlines (`lib/graph/blobShape`).
 *
 * The DOM side is CSS only: the page root carries `data-look`, and
 * `components.css` re-points the landing's palette variables under it. The
 * canvases can't read CSS variables per frame, so the engine asks
 * `currentLook()` / `tierHex()` / `inkHex()` here, which the page keeps in
 * step with the switcher.
 */

import { useSyncExternalStore } from 'react';
import { TIER_LABEL } from '@/lib/mastery';
import { XTIER, XTIER_LABEL, type MasteryTier } from './course';

export type LandingLook = 'cool' | 'warm';

export const LOOKS: readonly { value: LandingLook; label: string }[] = [
  { value: 'cool', label: 'Cool green' },
  { value: 'warm', label: 'Warm paper' },
];

const STORAGE_KEY = 'sapling.landingLook';
const DEFAULT_LOOK: LandingLook = 'cool';

// ── engine side ─────────────────────────────────────────────────────────────

let look: LandingLook = DEFAULT_LOOK;

/** The look the canvases draw in this frame. */
export function currentLook(): LandingLook {
  return look;
}

/**
 * The app's tier colours as hex, for canvas maths (`lerpColor` parses hex).
 * Read off the live tokens so the warm look can't drift from the app; the
 * literals are only the fallback for a token that doesn't resolve to hex
 * (no document, or a future token that isn't a plain colour).
 */
const APP_TIER_FALLBACK: Record<MasteryTier, string> = {
  mastered: '#3a7d4e',
  learning: '#c89b5e',
  struggling: '#b25855',
  unexplored: '#9a9a9a',
};
const APP_TIER_TOKEN: Record<MasteryTier, string> = {
  mastered: '--state-mastery',
  learning: '--state-progress',
  struggling: '--state-struggle',
  unexplored: '--state-neutral',
};
let appTier: Record<MasteryTier, string> | null = null;

function readToken(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
}

function appTierHex(): Record<MasteryTier, string> {
  if (!appTier) {
    appTier = {} as Record<MasteryTier, string>;
    for (const t of Object.keys(APP_TIER_TOKEN) as MasteryTier[]) {
      appTier[t] = readToken(APP_TIER_TOKEN[t], APP_TIER_FALLBACK[t]);
    }
  }
  return appTier;
}

/** A tier's colour as hex, in the current look. */
export function tierHex(tier: MasteryTier): string {
  return look === 'warm' ? appTierHex()[tier] : XTIER[tier];
}

/** The course node's colour: the landing's leaf green, or the app's brand olive. */
export function rootHex(coolHex: string): string {
  return look === 'warm' ? readToken('--brand-forest', '#445D22') : coolHex;
}

/** A tier's colour for the DOM, in a given look. */
export function tierColor(tier: MasteryTier, l: LandingLook): string {
  return l === 'warm' ? `var(${APP_TIER_TOKEN[tier]})` : XTIER[tier];
}

/** A tier's word, in a given look: the app says "In progress", not "Learning". */
export function tierLabel(tier: MasteryTier, l: LandingLook): string {
  return l === 'warm' ? TIER_LABEL[tier] : XTIER_LABEL[tier];
}

/** The tier word the canvas draws, in the current look. */
export function tierLabelNow(tier: MasteryTier): string {
  return tierLabel(tier, look);
}

/**
 * Canvas ink, per look. `cool` is the moss ramp the landing always drew in;
 * `warm` is the app's `--ink-*` ramp (`--text`, `--text-dim`, `--text-muted`).
 */
const INK = {
  cool: {
    strong: '#191F13', body: '#3B4233', muted: '#697062', grey: '#83897e',
    lineRgb: '68,93,34', shadeRgb: '25,31,19', panelRgb: '253,252,249',
  },
  warm: {
    strong: '#1a1814', body: '#3f3b31', muted: '#6f6857', grey: '#b9b1a0',
    lineRgb: '93,87,73', shadeRgb: '42,39,31', panelRgb: '253,252,249',
  },
} as const;

export function inkHex(): (typeof INK)[LandingLook] {
  return INK[look];
}

// ── page side ───────────────────────────────────────────────────────────────

/**
 * One remembered, URL-overridable choice as a tiny external store. The value
 * the engine reads IS the state, so React and the canvases can never
 * disagree about it. The server render (and hydration) use the default; the
 * client then picks up `?<param>=` or the stored choice.
 */
function choiceStore<T extends string>(opts: {
  param: string;
  storageKey: string;
  values: readonly T[];
  fallback: T;
  onChange?: (v: T) => void;
}) {
  const is = (v: unknown): v is T => (opts.values as readonly unknown[]).includes(v);
  let value: T = opts.fallback;
  let loaded = false;
  const listeners = new Set<() => void>();

  const read = (): T => {
    const fromUrl = new URLSearchParams(window.location.search).get(opts.param);
    if (is(fromUrl)) return fromUrl;
    try {
      const stored = window.localStorage.getItem(opts.storageKey);
      return is(stored) ? stored : opts.fallback;
    } catch {
      return opts.fallback;
    }
  };
  const snapshot = (): T => {
    if (!loaded && typeof window !== 'undefined') {
      value = read();
      loaded = true;
      opts.onChange?.(value);
    }
    return value;
  };
  const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  };
  const set = (v: T): void => {
    value = v;
    loaded = true;
    opts.onChange?.(v);
    try {
      window.localStorage.setItem(opts.storageKey, v);
    } catch {
      /* private mode: the choice lasts for this visit only */
    }
    listeners.forEach((f) => f());
  };
  const use = (): [T, (v: T) => void] => [
    useSyncExternalStore(subscribe, snapshot, () => opts.fallback),
    set,
  ];
  return { get: snapshot, set, use };
}

const lookStore = choiceStore<LandingLook>({
  param: 'look',
  storageKey: STORAGE_KEY,
  values: ['cool', 'warm'],
  fallback: DEFAULT_LOOK,
  onChange: (v) => { look = v; },
});

/** Switch the look, remember it, and tell the page. */
export const setLandingLook = lookStore.set;

/** The page's look and its setter. */
export const useLandingLook = lookStore.use;
