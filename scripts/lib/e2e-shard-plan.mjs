#!/usr/bin/env node
/*
 * Which spec files each shard of `make e2e SHARDS=N` runs (scripts/e2e-shards.sh).
 *
 *   e2e-shard-plan.mjs count  <list.json>
 *   e2e-shard-plan.mjs plan   <shards> <timings.json> <list.json> <run dir>
 *   e2e-shard-plan.mjs record <report.json> <timings.json> <spec dir>
 *
 * Playwright's own `--shard=i/N` splits by test COUNT, and the suite's files
 * are far from equal: the slowest takes over four minutes, most take seconds.
 * Split by count, one shard of three ran ten minutes while the other two ran
 * seven. So the files are dealt out by how long each took last time
 * (frontend/e2e/shard-timings.json), longest first, each to the shard with the
 * least so far, and every shard gets its list as a `--test-list` file.
 *
 * A file is never split: its tests may share a `describe.serial` or a
 * `beforeAll`. The slowest file is therefore the floor of any plan.
 *
 * <list.json> is `npx playwright test --list --reporter=json [filters]`, so a
 * plan only ever holds files the run would have run anyway. A file the
 * timings do not know (a new spec) is weighed by its number of tests.
 *
 * `record` rewrites the timings from a merged report (.e2e/shards/report.json
 * after a whole-suite run): every file in the report gets its new time, files
 * the report does not mention keep theirs, and files that no longer exist are
 * dropped.
 */
import fs from "node:fs";
import path from "node:path";

// What a test costs when its file has no recorded time: about the suite's
// average (24 minutes over 188 tests that ran, 2026-12-10).
const SECONDS_PER_UNTIMED_TEST = 8;

function fail(message) {
  console.error(`✗ e2e-shard-plan: ${message}`);
  process.exit(1);
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return fail(`cannot read ${what} at ${file}: ${error.message}`);
  }
}

/** Every spec in a report or a listing, with the file it belongs to. */
function* specs(suite) {
  for (const spec of suite.specs ?? []) yield spec;
  for (const child of suite.suites ?? []) yield* specs(child);
}

/** file → number of tests, from a `--list --reporter=json` listing. */
function listedFiles(listing) {
  const counts = new Map();
  for (const suite of listing.suites ?? []) {
    for (const spec of specs(suite)) {
      counts.set(spec.file, (counts.get(spec.file) ?? 0) + (spec.tests?.length || 1));
    }
  }
  return counts;
}

function plan(shards, timings, listing) {
  const files = [...listedFiles(listing)].map(([file, tests]) => ({
    file,
    tests,
    seconds: typeof timings[file] === "number" ? timings[file] : tests * SECONDS_PER_UNTIMED_TEST,
  }));
  // Longest first, each to the lightest shard so far; names break ties, so the
  // same suite and timings always give the same plan.
  files.sort((a, b) => b.seconds - a.seconds || a.file.localeCompare(b.file));
  const bins = Array.from({ length: shards }, () => ({ files: [], tests: 0, seconds: 0 }));
  for (const entry of files) {
    const lightest = bins.reduce((best, bin) => (bin.seconds < best.seconds ? bin : best));
    lightest.files.push(entry.file);
    lightest.tests += entry.tests;
    lightest.seconds += entry.seconds;
  }
  return bins;
}

const [command, ...args] = process.argv.slice(2);

if (command === "count") {
  const [listFile] = args;
  console.log(listedFiles(readJson(listFile, "the test listing")).size);
} else if (command === "plan") {
  const [shardsArg, timingsFile, listFile, runDir] = args;
  const shards = Number(shardsArg);
  if (!Number.isInteger(shards) || shards < 1 || !runDir) {
    fail("usage: e2e-shard-plan.mjs plan <shards> <timings.json> <list.json> <run dir>");
  }
  const timings = fs.existsSync(timingsFile) ? readJson(timingsFile, "the shard timings") : {};
  const bins = plan(shards, timings, readJson(listFile, "the test listing"));
  bins.forEach((bin, index) => {
    if (bin.files.length === 0) fail(`shard ${index + 1} of ${shards} would run nothing: fewer files than shards`);
    const dir = path.join(runDir, `shard-${index + 1}`);
    fs.mkdirSync(dir, { recursive: true });
    // Paths as Playwright lists them: relative to its test directory.
    fs.writeFileSync(path.join(dir, "tests.txt"), bin.files.sort().join("\n") + "\n");
    // One line a shard for the caller: files, tests, planned seconds.
    console.log(`${bin.files.length} ${bin.tests} ${Math.round(bin.seconds)}`);
  });
} else if (command === "record") {
  const [reportFile, timingsFile, specDir] = args;
  if (!specDir) fail("usage: e2e-shard-plan.mjs record <report.json> <timings.json> <spec dir>");
  const report = readJson(reportFile, "the merged Playwright report");
  const measured = new Map();
  for (const suite of report.suites ?? []) {
    for (const spec of specs(suite)) {
      let ms = 0;
      for (const test of spec.tests ?? []) for (const result of test.results ?? []) ms += result.duration ?? 0;
      measured.set(spec.file, (measured.get(spec.file) ?? 0) + ms);
    }
  }
  if (measured.size === 0) fail(`${reportFile} holds no tests`);
  const timings = fs.existsSync(timingsFile) ? readJson(timingsFile, "the shard timings") : {};
  for (const [file, ms] of measured) timings[file] = Math.round(ms / 100) / 10;
  const kept = Object.keys(timings)
    .filter((file) => fs.existsSync(path.join(specDir, file)))
    .sort();
  fs.writeFileSync(timingsFile, JSON.stringify(Object.fromEntries(kept.map((file) => [file, timings[file]])), null, 2) + "\n");
  const total = kept.reduce((sum, file) => sum + timings[file], 0);
  console.log(`  ✓ ${path.basename(timingsFile)}: ${measured.size} files timed, ${kept.length} kept, ${Math.round(total / 60)} minutes in all`);
} else {
  fail("usage: e2e-shard-plan.mjs count|plan|record … (see the header of this file)");
}
