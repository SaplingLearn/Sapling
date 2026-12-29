// Copies the files pdf.js fetches at run time (character maps, fonts, image
// decoders, colour profiles, annotation icons) into public/pdfjs, which is
// gitignored. The site's CSP rules out a CDN. Runs before dev and every build.
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(frontend, "node_modules", "pdfjs-dist");
const target = path.join(frontend, "public", "pdfjs");

rmSync(target, { recursive: true, force: true });
for (const [from, to] of [
  ["cmaps", "cmaps"],
  ["standard_fonts", "standard_fonts"],
  ["wasm", "wasm"],
  ["iccs", "iccs"],
  [path.join("legacy", "web", "images"), "images"],
]) {
  cpSync(path.join(source, from), path.join(target, to), {
    recursive: true,
    // The QuickJS engine only runs a PDF's own scripts, which stay off.
    filter: (file) => !path.basename(file).startsWith("quickjs"),
  });
}
