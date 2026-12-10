#!/usr/bin/env node
/*
 * The totals of a sharded E2E run, from the merged Playwright JSON report
 * (scripts/e2e-shards.sh writes it with `playwright merge-reports`).
 *
 *   node scripts/lib/e2e-shard-summary.mjs .e2e/shards/report.json
 *
 * Prints one line of counts and one line per failed or flaky test. It decides
 * nothing: the run's exit code comes from the shards themselves.
 */
import fs from "node:fs";

const [file] = process.argv.slice(2);
let report;
try {
  report = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (error) {
  console.error(`  ⚠ no readable Playwright report at ${file}: ${error.message}`);
  process.exit(1);
}

const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
const notable = [];

function visit(suite, titles) {
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests ?? []) {
      const outcome = { expected: "passed", unexpected: "failed", flaky: "flaky", skipped: "skipped" }[test.status];
      if (!outcome) continue;
      counts[outcome] += 1;
      if (outcome === "failed" || outcome === "flaky") {
        const name = [...titles, spec.title].join(" › ");
        notable.push(`${outcome === "failed" ? "✗" : "~"} ${spec.file}:${spec.line} › ${name}`);
      }
    }
  }
  for (const child of suite.suites ?? []) {
    // A file's own suite is titled with its path, which every line already has.
    visit(child, child.title === child.file ? titles : [...titles, child.title]);
  }
}
for (const suite of report.suites ?? []) visit(suite, []);

console.log(
  `  Playwright: ${counts.passed} passed, ${counts.failed} failed, ${counts.flaky} flaky, ${counts.skipped} skipped`,
);
for (const line of notable) console.log(`    ${line}`);
