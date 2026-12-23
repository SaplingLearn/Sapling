#!/usr/bin/env node
/**
 * Run a package's CLI with extra environment variables, from any shell:
 *
 *   node scripts/with-env.mjs NAME=value "OTHER=${NAME:-default}" -- next build
 *
 * It stands in for the POSIX `NAME=value next build` prefix, which npm on
 * Windows cannot run: npm hands package.json scripts to cmd.exe there, and
 * cmd.exe reads `NAME=value` as the name of a program (#532).
 *
 * A POSIX shell has already expanded `${NAME:-default}` by the time this runs.
 * cmd.exe passes it through as written, so the one form the scripts use is
 * expanded here too, by the same rule: unset OR empty takes the default.
 *
 * The CLI is loaded into this process instead of being spawned. That is what
 * keeps the POSIX behaviour exact (one process, its own signals and exit
 * code), and it avoids node_modules/.bin/*.cmd, which node refuses to spawn on
 * Windows without a shell. So the command must be a node CLI named like the
 * package it comes from: `next`, `storybook`.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const USAGE = "usage: node scripts/with-env.mjs NAME=value… -- <node cli> [args…]";

function fail(message) {
  console.error(`with-env: ${message}\n${USAGE}`);
  process.exit(2);
}

const args = process.argv.slice(2);
const split = args.indexOf("--");
if (split === -1 || split === args.length - 1) fail("no command after `--`");

for (const assignment of args.slice(0, split)) {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(assignment);
  if (!match) fail(`not a NAME=value assignment: ${assignment}`);
  const [, name, value] = match;
  const fallback = /^\$\{([A-Za-z_][A-Za-z0-9_]*):-(.*)\}$/s.exec(value);
  process.env[name] = fallback ? process.env[fallback[1]] || fallback[2] : value;
}

const [command, ...rest] = args.slice(split + 1);
let bin;
try {
  // Resolved from the working directory, which npm sets to the package root.
  const manifest = createRequire(path.join(process.cwd(), "package.json")).resolve(`${command}/package.json`);
  const declared = JSON.parse(readFileSync(manifest, "utf8")).bin;
  bin = path.resolve(path.dirname(manifest), typeof declared === "string" ? declared : declared[command]);
} catch (error) {
  fail(`cannot find the ${command} CLI (${error.message})`);
}

process.argv = [process.argv[0], bin, ...rest];
await import(pathToFileURL(bin).href);
