/**
 * A browser extension was found giving `.h-5`, `.h-10`, `.h-15`, `.h-20`, `.h-30`
 * and `.h-40` a height in percent on every page, over Tailwind's (2026-12-29).
 * The Library, its notes and its windows write those heights in px.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const COMPONENTS = join(process.cwd(), "src/components");
const TAKEN = /(?<![\w:\-[])h-(5|10|15|20|30|40)(?![\w.\-/])/;

it("no height in the Library goes by a name the extension takes", () => {
  const files = ["library", "notes", "original", "workspace"].flatMap(dir => readdirSync(join(COMPONENTS, dir))
    .filter(name => name.endsWith(".tsx") && !name.includes(".test."))
    .map(name => join(dir, name)));
  const found = [...files, join("ui", "SearchFieldMenu.tsx")].flatMap(file => readFileSync(join(COMPONENTS, file), "utf8")
    .split("\n").flatMap((line, i) => (TAKEN.test(line) ? [`${file}:${i + 1}`] : [])));
  expect(files.length).toBeGreaterThan(20);
  expect(found).toEqual([]);
});
