#!/usr/bin/env node
//
// Generates src/components/quizV2/artPaths.ts: the quiz design's own icon
// artwork, inlined so one component can paint it with `currentColor`.
//
// The design ships each of its 29 icons twelve times over, once per tone
// folder, plus an untinted set (docs/design/quiz-v2-reference/assets/icons).
// The handoff (section 4.4) says those are the same 24x24 drawing recoloured
// and asks for one component instead of 377 image files. So this reads ONE
// tone folder, drops the colour, and writes the geometry out once.
//
// It also checks the claim it relies on: every other tone folder and the
// untinted set must hold the same names and the same geometry. If a tone ever
// gets a drawing of its own, the run fails and names the file, instead of the
// app quietly showing the wrong one.
//
// The first version of artPaths.ts was pasted in by hand and carried three of
// the 29. Path data is long and unreadable, so a hand copy cannot be reviewed;
// re-run this instead:
//
//   cd frontend && node scripts/gen-quiz-v2-art.mjs           # write the file
//   cd frontend && node scripts/gen-quiz-v2-art.mjs --check   # exit 1 if stale
//
// src/components/quizV2/artPaths.test.ts runs the same comparison in `npm test`.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The design reference's icon folder: one subfolder per tone. */
export const ICONS = resolve(FRONTEND, "..", "docs", "design", "quiz-v2-reference", "assets", "icons");
export const OUT = join(FRONTEND, "src", "components", "quizV2", "artPaths.ts");

// The folder the geometry is read from. Any tone would do (the run proves
// they agree); ink is the neutral one, so nothing about the choice suggests
// the icons belong to a colour.
const SOURCE_TONE = "ink";
// The box nearly every icon is drawn in. The handoff says all of them are;
// three are not (clover and library are 25x25, setting is 24x25), so an icon
// whose box differs carries its own.
const VIEW_BOX = "0 0 24 24";
const VIEW_BOX_SHAPE = /^0 0 \d+(\.\d+)? \d+(\.\d+)?$/;

// What each element may carry. Anything outside these lists is something the
// generated shape cannot hold, and dropping it silently would change the
// drawing, so the run stops and says which file.
const ROOT_ATTRS = new Set([
  "xmlns", "viewBox", "id", "version", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
]);
const SHAPE_ATTRS = {
  // `class="st0"` is the drawing tool's leftover: no file has a stylesheet,
  // so the class styles nothing and is not carried over.
  path: { required: ["d"], ignored: ["class"] },
  circle: { required: ["cx", "cy", "r"], ignored: [] },
  rect: { required: ["x", "y", "width", "height", "rx"], ignored: [] },
};

const TAG = /<([a-zA-Z][\w:-]*)\b([^>]*)>/g;
const ATTR = /([\w:-]+)="([^"]*)"/g;

function attributes(text) {
  return Object.fromEntries([...text.matchAll(ATTR)].map(([, name, value]) => [name, value]));
}

function number(value, what) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${what}: "${value}" is not a number`);
  return n;
}

/** How the root paints its children: solid, or an outline with no fill. */
function paintOf(root, file) {
  const { fill, stroke } = root;
  if (fill === "none" && stroke) {
    return {
      paint: "stroke",
      stroke: {
        width: number(root["stroke-width"], `${file} stroke-width`),
        linecap: root["stroke-linecap"],
        linejoin: root["stroke-linejoin"],
      },
    };
  }
  if (fill && fill !== "none" && !stroke) return { paint: "fill", stroke: null };
  throw new Error(`${file}: neither a filled icon nor a stroked one (fill="${fill}", stroke="${stroke}")`);
}

function shapeOf(tag, attrs, file) {
  const spec = SHAPE_ATTRS[tag];
  if (!spec) throw new Error(`${file}: <${tag}> is not a shape artPaths.ts can hold`);
  for (const name of Object.keys(attrs)) {
    if (!spec.required.includes(name) && !spec.ignored.includes(name)) {
      throw new Error(`${file}: <${tag} ${name}="…"> is not carried by artPaths.ts`);
    }
  }
  for (const name of spec.required) {
    if (!(name in attrs)) throw new Error(`${file}: <${tag}> has no ${name}`);
  }
  if (tag === "path") return { tag, d: attrs.d };
  return { tag, ...Object.fromEntries(spec.required.map((name) => [name, number(attrs[name], `${file} ${name}`)])) };
}

/** One SVG file as geometry: no colour, no ids, nothing a tone changes. */
export function readIcon(path) {
  const file = relative(ICONS, path);
  const tags = [...readFileSync(path, "utf8").matchAll(TAG)].map(([, tag, rest]) => ({ tag, attrs: attributes(rest) }));
  const [root, ...children] = tags;
  if (!root || root.tag !== "svg") throw new Error(`${file}: does not start with <svg>`);
  for (const name of Object.keys(root.attrs)) {
    if (!ROOT_ATTRS.has(name)) throw new Error(`${file}: <svg ${name}="…"> is not carried by artPaths.ts`);
  }
  const viewBox = root.attrs.viewBox ?? "";
  if (!VIEW_BOX_SHAPE.test(viewBox)) throw new Error(`${file}: viewBox "${viewBox}" does not start at 0 0`);

  const { paint, stroke } = paintOf(root.attrs, file);
  const shapes = children.map((child) => shapeOf(child.tag, child.attrs, file));
  if (shapes.length === 0) throw new Error(`${file}: draws nothing`);
  const pick = (tag) => shapes.filter((shape) => shape.tag === tag).map(({ tag: _tag, ...rest }) => rest);
  return {
    viewBox,
    paint,
    stroke,
    d: pick("path").map((shape) => shape.d),
    circles: pick("circle"),
    rects: pick("rect"),
  };
}

function svgNames(dir) {
  return readdirSync(dir).filter((name) => name.endsWith(".svg")).map((name) => name.slice(0, -4)).sort();
}

/**
 * Every icon's geometry, keyed by name, read from the source tone.
 *
 * Throws when another tone folder (or the untinted set) disagrees, listing
 * each file that does.
 */
export function collect() {
  const names = svgNames(join(ICONS, SOURCE_TONE));
  const icons = Object.fromEntries(names.map((name) => [name, readIcon(join(ICONS, SOURCE_TONE, `${name}.svg`))]));

  const tones = readdirSync(ICONS).filter((name) => statSync(join(ICONS, name)).isDirectory()).sort();
  // "" is the untinted set, which sits beside the tone folders.
  const problems = [];
  for (const tone of ["", ...tones.filter((tone) => tone !== SOURCE_TONE)]) {
    const dir = join(ICONS, tone);
    const here = svgNames(dir);
    if (here.join() !== names.join()) {
      problems.push(`${tone || "(untinted)"}: holds different icons from ${SOURCE_TONE}`);
      continue;
    }
    for (const name of names) {
      const other = readIcon(join(dir, `${name}.svg`));
      if (JSON.stringify(other) !== JSON.stringify(icons[name])) {
        problems.push(`${join(tone, name)}.svg: not the same drawing as ${SOURCE_TONE}/${name}.svg`);
      }
    }
  }
  if (problems.length) throw new Error(`The tone folders are not one drawing recoloured:\n  ${problems.join("\n  ")}`);

  // One outline style for every stroked icon, so the component can hold it
  // once instead of per icon.
  const strokes = new Set(Object.values(icons).filter((icon) => icon.stroke).map((icon) => JSON.stringify(icon.stroke)));
  if (strokes.size > 1) throw new Error(`The stroked icons do not share one stroke: ${[...strokes].join(" vs ")}`);
  const stroke = strokes.size ? JSON.parse([...strokes][0]) : null;

  return { names, icons, stroke, tones };
}

const HEADER = `/**
 * The handoff's own icon artwork, inlined (handoff §4.4).
 *
 * GENERATED by \`frontend/scripts/gen-quiz-v2-art.mjs\` from
 * \`docs/design/quiz-v2-reference/assets/icons/${SOURCE_TONE}/*.svg\`. Do not edit
 * by hand: change the script and re-run it.
 *
 *   cd frontend && node scripts/gen-quiz-v2-art.mjs
 *
 * "Icon images live at assets/icons/{tone}/{name}.svg. All tones are the
 * same 24x24 path recoloured. ... In React, make one QuizIcon that inlines
 * the path with fill="currentColor" instead of 300 image files."
 *
 * So the geometry lives here once and the TONE is a text colour on the
 * element, not a second copy of the file. The script reads one tone folder
 * and refuses to run unless every other one holds the same drawings.
 *
 * Two things in that sentence are not quite true of the files, and both
 * are carried here instead of being smoothed over: three icons are not
 * drawn in a 24x24 box (\`viewBox\`), and five are outlines, not filled
 * paths (\`paint\`).
 *
 * These are NOT the outline glyphs in \`components/Icon.tsx\`: those are
 * single-stroke shapes drawn to stand next to body text, and the quiz's
 * keys carry the design's own artwork, which is a different drawing. Some
 * names exist in both sets (\`check\`, \`clock\`, \`lock\` among them), so
 * import from the set you mean.
 *
 * The source files carry a literal colour; it is dropped here so
 * \`currentColor\` can do the work the tone folders were doing.
 */
`;

const TYPES = `export interface ArtCircle {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

export interface ArtRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rx: number;
}

export interface ArtPath {
  /** The source file in the design reference, for whoever regenerates. */
  readonly from: string;
  /** How the design paints it. Most icons are solid artwork (\`fill\`); a
   *  few are an outline with no fill (\`stroke\`, drawn with \`ART_STROKE\`).
   *  Filling an outline icon would turn a clock into a disc. */
  readonly paint: "fill" | "stroke";
  /** The icon's own box, present only where it is not \`ART_VIEW_BOX\`.
   *  Drawn in a 24x24 box, a 25-unit drawing loses its right and bottom
   *  edge. */
  readonly viewBox?: string;
  /** The \`<path>\` data, in source order. */
  readonly d: readonly string[];
  /** The source's \`<circle>\` and \`<rect>\` elements, kept as they are
   *  drawn instead of being rewritten as path data. Only outline icons have
   *  them, and an outline in one colour looks the same in any order. */
  readonly circles?: readonly ArtCircle[];
  readonly rects?: readonly ArtRect[];
}
`;

const quote = (text) => JSON.stringify(text);

function record(fields) {
  return `{ ${Object.entries(fields).map(([key, value]) => `${key}: ${value}`).join(", ")} }`;
}

function renderIcon(name, icon) {
  const lines = [
    `  ${quote(name)}: {`,
    `    from: ${quote(`assets/icons/${SOURCE_TONE}/${name}.svg`)},`,
    `    paint: ${quote(icon.paint)},`,
  ];
  if (icon.viewBox !== VIEW_BOX) lines.push(`    viewBox: ${quote(icon.viewBox)},`);
  if (icon.rects.length) lines.push(`    rects: [${icon.rects.map(record).join(", ")}],`);
  if (icon.circles.length) lines.push(`    circles: [${icon.circles.map(record).join(", ")}],`);
  if (icon.d.length) {
    lines.push("    d: [", ...icon.d.map((d) => `      ${quote(d)},`), "    ],");
  } else {
    lines.push("    d: [],");
  }
  lines.push("  },");
  return lines.join("\n");
}

/** The whole of artPaths.ts, as text. */
export function render({ names, icons, stroke } = collect()) {
  const parts = [
    HEADER,
    `/** Every icon the design ships, by file name. \`nofitication\` is the
 *  design's own spelling, kept so a name here is a name there. */
export const ART_NAMES = [
${names.map((name) => `  ${quote(name)},`).join("\n")}
] as const;

export type ArtName = (typeof ART_NAMES)[number];
`,
    TYPES,
    `/** The box an icon is drawn in unless it says otherwise. */
export const ART_VIEW_BOX = ${quote(VIEW_BOX)};
`,
  ];
  if (stroke) {
    parts.push(`/** The one outline every \`stroke\` icon is drawn with, read off the
 *  source files' root element. */
export const ART_STROKE = ${record({
      width: stroke.width,
      linecap: quote(stroke.linecap),
      linejoin: quote(stroke.linejoin),
    })} as const;
`);
  }
  parts.push(`export const ART: Record<ArtName, ArtPath> = {
${names.map((name) => renderIcon(name, icons[name])).join("\n")}
};
`);
  return parts.join("\n");
}

function main() {
  const check = process.argv.includes("--check");
  const found = collect();
  const text = render(found);
  const shown = relative(FRONTEND, OUT);
  if (check) {
    if (!existsSync(OUT) || readFileSync(OUT, "utf8") !== text) {
      console.error(`${shown} is out of date. Run: node scripts/gen-quiz-v2-art.mjs`);
      process.exit(1);
    }
    console.log(`${shown} matches the design reference (${found.names.length} icons).`);
    return;
  }
  writeFileSync(OUT, text);
  console.log(`Wrote ${shown}: ${found.names.length} icons, checked against ${found.tones.length} tone folders and the untinted set.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
