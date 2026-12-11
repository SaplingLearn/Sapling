#!/usr/bin/env node
/*
 * Copy a test-profile Next build and write one E2E slot's ports into the copy.
 *
 *   node scripts/lib/e2e-relocate-build.mjs <build dir> <copy dir> <from>=<to> [<from>=<to> …]
 *   node scripts/lib/e2e-relocate-build.mjs frontend/.next frontend/.next-e2e-2 \
 *     localhost:5199=localhost:5102 127.0.0.1:64221=127.0.0.1:54521
 *
 * Why this exists: `npm run build:test` bakes the backend origin (the /api
 * rewrite) and the Supabase origin (client bundles, the CSP) into its output,
 * so the shards of `make e2e SHARDS=N` cannot share one build. Building once
 * per slot is not an option either: `next build` with any other `distDir`
 * rewrites the tracked tsconfig.json and next-env.d.ts to name that directory.
 * So scripts/e2e-shards.sh builds ONCE, into `.next`, with placeholder ports
 * no slot uses, and each shard serves a copy with its own ports written in.
 *
 * The swap is byte for byte and same length, so nothing that records a length
 * (a prerendered RSC payload's text rows) goes stale. It fails rather than
 * guess: a placeholder that is never found means the build stopped baking that
 * origin, and a placeholder left behind in another spelling (regex-escaped,
 * URL-encoded) would leave a shard talking to a port nothing listens on.
 */
import fs from "node:fs";
import path from "node:path";

// Never needed to serve the build, and most of its size: the build cache, the
// dev server's own output, and the standalone bundle `next start` ignores.
const SKIP_TOP_LEVEL = new Set(["cache", "dev", "standalone"]);
const COPY_NAME = /^\.next-e2e-[0-9]+$/;

function fail(message) {
  console.error(`✗ e2e-relocate-build: ${message}`);
  process.exit(1);
}

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (entry.isFile()) yield full;
  }
}

/** Other spellings a placeholder could survive in: a regex source escapes the
 * dots (and sometimes the colon), a query string encodes the colon. */
function otherSpellings(text) {
  return [
    text.replaceAll(".", "\\."),
    text.replaceAll(":", "\\:"),
    text.replaceAll(".", "\\.").replaceAll(":", "\\:"),
    text.replaceAll(":", "%3A"),
    text.replaceAll(":", "%3a"),
  ].filter((spelling) => spelling !== text);
}

const [source, copy, ...pairArgs] = process.argv.slice(2);
if (!source || !copy || pairArgs.length === 0) {
  fail("usage: e2e-relocate-build.mjs <build dir> <copy dir> <from>=<to> [<from>=<to> …]");
}

const pairs = pairArgs.map((arg) => {
  const [from, to, ...rest] = arg.split("=");
  if (!from || !to || rest.length) fail(`'${arg}' is not <from>=<to>`);
  if (Buffer.byteLength(from) !== Buffer.byteLength(to)) {
    fail(`'${from}' and '${to}' differ in length; the swap must not move a byte`);
  }
  return { from, to, fromBytes: Buffer.from(from), toBytes: Buffer.from(to), count: 0 };
});

if (!fs.existsSync(path.join(source, "BUILD_ID"))) {
  fail(`${source} holds no build (no BUILD_ID): run the test-profile build first`);
}
// The copy directory is deleted first, so it has to be one of ours by name.
if (!COPY_NAME.test(path.basename(copy))) {
  fail(`the copy must be named .next-e2e-<n>, got '${path.basename(copy)}'`);
}

fs.rmSync(copy, { recursive: true, force: true });
fs.cpSync(source, copy, {
  recursive: true,
  filter: (from) => {
    const relative = path.relative(source, from);
    return !SKIP_TOP_LEVEL.has(relative.split(path.sep)[0]);
  },
});

let changedFiles = 0;
const leftovers = [];
for (const file of files(copy)) {
  const bytes = fs.readFileSync(file);
  let changed = false;
  for (const pair of pairs) {
    for (let at = bytes.indexOf(pair.fromBytes); at !== -1; at = bytes.indexOf(pair.fromBytes, at + 1)) {
      pair.toBytes.copy(bytes, at);
      pair.count += 1;
      changed = true;
    }
    for (const spelling of otherSpellings(pair.from)) {
      if (bytes.includes(spelling)) leftovers.push(`${path.relative(copy, file)}: ${spelling}`);
    }
  }
  if (changed) {
    fs.writeFileSync(file, bytes);
    changedFiles += 1;
  }
}

const missing = pairs.filter((pair) => pair.count === 0).map((pair) => pair.from);
if (missing.length) {
  fail(
    `the build never mentions ${missing.join(" or ")}. It was not built with the ` +
      "placeholder origins, or it no longer bakes them: check scripts/e2e-shards.sh " +
      "against frontend/package.json's build:test.",
  );
}
if (leftovers.length) {
  fail(
    "a placeholder origin is baked in a spelling this script does not swap:\n    " +
      leftovers.slice(0, 10).join("\n    ") +
      "\n  Teach scripts/lib/e2e-relocate-build.mjs that spelling before trusting a sharded run.",
  );
}

const total = pairs.reduce((sum, pair) => sum + pair.count, 0);
console.log(`  ✓ ${path.basename(copy)}: ${total} origins rewritten in ${changedFiles} files`);
