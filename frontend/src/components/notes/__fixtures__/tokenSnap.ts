/**
 * How a literal in the Notes and Library handoff becomes a design token.
 *
 * The handoff writes every colour, size and timing out by hand; the app may
 * not (docs/frontend-design-tokens.md, `npm run hardcode`). This is the one
 * table between the two: the stylesheet was converted with it, and
 * designCoverage.test.tsx reads it to go on proving that every declaration
 * the handoff makes is still carried, on its token instead of its literal.
 *
 * An odd length has no step on the scale and rounds down to its neighbour;
 * a 1px ring stays a hairline.
 */

const COLOR: Record<string, string> = {
  "#445D22": "--brand-forest", "#597536": "--brand-forest-bright", "#3A501C": "--brand-forest-hover",
  "#1A1814": "--ink-800", "#2A271F": "--ink-700", "#3F3B31": "--ink-600", "#6F6857": "--text-muted",
  "#8A8372": "--ink-400", "#A8A08E": "--ink-400", "#B9B1A0": "--ink-300",
  "#FDFCF9": "--bg-panel", "#FAF8F3": "--ink-0", "#F7F4EE": "--bg-inset",
  "#F4F1EA": "--bg-subtle", "#F0ECE3": "--bg-soft", "#EFEBE2": "--bg-soft", "#EDE9E0": "--bg-soft",
  "#E6E2D9": "--bg-soft", "#E4DFD3": "--ink-200",
  "#2F4417": "--leaf-800", "#EBF0E1": "--leaf-50", "#F7FAF3": "--moss-25",
  "#EEF3E6": "--sap-50", "#F4F8EE": "--sap-50", "#F2F6EE": "--sap-50", "#DCE8CE": "--sap-100",
  "#A9C48A": "--sap-300", "#A9D18E": "--sap-300", "#8FA873": "--sap-400",
  "#A8443F": "--err", "#FBF1F0": "--err-soft", "#4E8A3A": "--positive", "#F6E7B0": "--highlight",
};

/** Translucent inks: a hairline is a border token, the rest keep their alpha. */
const RGB: Record<string, string> = {
  "68,93,34": "--brand-forest", "89,117,54": "--brand-forest-bright", "235,240,225": "--leaf-50",
  "220,232,206": "--sap-100", "26,24,20": "--ink-800", "255,255,255": "--text-on-fill",
};

const FONT = [10, 11, 12, 13, 14, 16, 18, 22, 26, 30, 32, 42];
const FONT_NAME = ["2xs", "xs", "sm", "md", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl"];

/** The reading scale is the notes' own, named at the top of notes-editor.css. */
const NOTE_FONT: Record<string, string> = { "40": "--note-fs-doc", "36": "--note-fs-title", "17": "--note-fs-body", "20": "--note-fs-math" };

function color(hexOrRgb: string, prop: string): string {
  const hex = hexOrRgb.toUpperCase();
  if (hex === "#FFFFFF") return prop === "color" ? "var(--text-on-fill)" : "var(--bg-panel)";
  if (COLOR[hex]) return `var(${COLOR[hex]})`;
  const m = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(hexOrRgb);
  if (!m) return hexOrRgb;
  const key = `${m[1]},${m[2]},${m[3]}`;
  const alpha = Number(m[4]);
  if (key === "42,39,31") return alpha >= 0.14 ? "var(--border-strong)" : "var(--border)";
  return RGB[key] ? `color-mix(in srgb, var(${RGB[key]}) ${Math.round(alpha * 100)}%, transparent)` : hexOrRgb;
}

function space(px: number): string {
  const a = Math.abs(px);
  if (a === 0) return "0";
  const step = Math.max(1, Math.floor(a / 2));
  if (step > 16 && ![20, 24, 28, 32].includes(step)) return `${px}px`;
  return px < 0 ? `calc(-1 * var(--sp-${step}))` : `var(--sp-${step})`;
}

function radius(px: number): string {
  if (px >= 100) return "var(--r-full)";
  if (px <= 5) return "var(--r-xs)";
  if (px <= 8) return "var(--r-sm)";
  return px <= 12 ? "var(--r-md)" : "var(--r-lg)";
}

function font(px: number): string {
  if (NOTE_FONT[String(px)]) return `var(${NOTE_FONT[String(px)]})`;
  let best = 0;
  FONT.forEach((f, i) => { if (Math.abs(f - px) < Math.abs(FONT[best] - px)) best = i; });
  return `var(--fs-${FONT_NAME[best]})`;
}

function time(ms: number): string {
  if (ms === 0) return "0ms";
  if (ms <= 170) return "var(--dur-fast)";
  if (ms <= 300) return "var(--dur)";
  return ms <= 500 ? "var(--dur-slow)" : "var(--dur-slower)";
}

const LEN = /(?<![\w.#-])(-?\d*\.?\d+)px\b/g;
const COLORS = /#[0-9A-Fa-f]{6}\b|rgba\([^)]*\)/g;
const num = (f: (n: number) => string) => (_: string, n: string) => f(Number(n));

/** An elevation by its blur; a ring keeps its shape. */
function shadow(v: string): string {
  return v.split(/,(?![^(]*\))/).map(s => {
    const layer = s.trim();
    const l = [...layer.matchAll(/(-?\d*\.?\d+)(?:px)?(?=\s)/g)].map(m => Number(m[1]));
    if (/^inset|^0 0 0 /.test(layer)) {
      return layer.replace(LEN, num(n => (n === 1 ? "calc(var(--sp-1) / 2)" : space(n)))).replace(COLORS, c => color(c, "box-shadow"));
    }
    const blur = l[2] ?? 0;
    return `var(--shadow-${blur <= 3 ? "sm" : blur <= 16 ? "md" : "lg"})`;
  }).filter((s, i, all) => !(s === "var(--shadow-sm)" && all.includes("var(--shadow-md)")) && all.indexOf(s) === i).join(", ");
}

const SPACE = /^(margin|padding)(-[a-z]+)?$|^(gap|row-gap|column-gap)$/;

/** One declaration's value on the tokens. */
export function snap(prop: string, value: string): string {
  if (SPACE.test(prop)) return value.replace(LEN, num(space));
  if (/radius$/.test(prop)) return value.replace(LEN, num(radius));
  if (prop === "font-size") return value.replace(LEN, num(font));
  if (prop === "box-shadow") return value === "none" ? value : shadow(value);
  if (prop === "z-index") {
    const z = Number(value);
    return !z ? value : z <= 5 ? "var(--z-raised)" : z <= 29 ? "var(--z-sticky)" : "var(--z-popover)";
  }
  if (/^(transition|animation)$/.test(prop)) {
    return value
      .replace(/cubic-bezier\(0\.[23], 0\.7, 0\.2, 1\)/g, "var(--ease)")
      .replace(/cubic-bezier\(0\.4, 0, 1, 1\)/g, "var(--ease-in)")
      // An entrance's delay: one beat after the skeleton starts to leave.
      .replace(/\b720ms\b/g, "var(--notes-reveal)")
      .replace(/\b(8[28]0|9[02]0)ms\b/g, "var(--notes-arrive)")
      .replace(/(?<![\w.-])(\d+)ms\b/g, num(time));
  }
  return value.replace(COLORS, c => color(c, prop));
}
