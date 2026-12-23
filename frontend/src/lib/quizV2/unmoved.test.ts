/**
 * What a student is told when an answer moved no mastery (spec §8.2).
 *
 * The bug: the server's reason code went straight onto the screen, so a
 * student who answered a question correctly read "Nice work!" and then
 * the word `not_verified`. A leaked identifier, under a tick, with no way
 * to tell whether it was about their answer or about us.
 */
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { unmovedCopy, type UnmovedReason } from "./unmoved";

const REASONS: UnmovedReason[] = [
  "not_verified",
  "lint_excluded",
  "practice_only",
  "reported",
  "farm_guarded",
  "revealed",
  "self_assessed",
  "no_concept",
  "ungraded",
  "skipped",
];

it("has a sentence for every reason the server can send", () => {
  for (const reason of REASONS) {
    const copy = unmovedCopy(reason);
    expect(copy, reason).toBeTruthy();
    // A SENTENCE, never the identifier — which is the bug in one
    // assertion. (`reported` is a real English word, so matching on the
    // code's letters would be wrong; the shape is what distinguishes
    // "You reported this one." from `reported`.)
    expect(copy, reason).not.toBe(reason);
    expect(copy, reason).not.toMatch(/^[a-z]+(?:_[a-z]+)+$/);
    expect(copy, reason).toMatch(/ /);
    expect(copy, reason).toMatch(/\.$/);
    expect(copy!.length, reason).toBeGreaterThan(20);
  }
});

it("reads the backend's own list, so a new code cannot ship without copy", () => {
  // The vocabulary lives in `services/quiz_v2/evidence.py::Exclusion`. A
  // tenth reason added there and not here would reach a student as a bare
  // identifier — exactly the failure this file exists for — and nothing
  // else in either suite would notice.
  const source = fs.readFileSync(
    path.resolve(__dirname, "../../../../backend/services/quiz_v2/evidence.py"),
    "utf8",
  );
  const block = source.slice(source.indexOf("Exclusion = Literal["));
  const declared = [...block.slice(0, block.indexOf("]")).matchAll(/"([a-z_]+)"/g)].map(
    (m) => m[1],
  );
  expect(declared.length).toBeGreaterThan(0);
  expect([...declared].sort()).toEqual([...REASONS].sort());
  for (const reason of declared) expect(unmovedCopy(reason), reason).toBeTruthy();
});

describe("what the sentences promise", () => {
  it("never says the answer was wrong", () => {
    // Every one of these can follow a CORRECT answer. "That was wrong"
    // under a green tick is the app contradicting itself.
    for (const reason of REASONS) {
      expect(unmovedCopy(reason)!.toLowerCase(), reason).not.toMatch(/\bincorrect\b|\bwrong\b/);
    }
  });

  it("does not blame the student for a failure of ours", () => {
    // §5.4: the grader not deciding is our problem, and the copy says so
    // with "we" rather than leaving them to assume their answer was
    // unreadable.
    expect(unmovedCopy("ungraded")).toMatch(/^We couldn't/);
  });

  it("says a repeat concept still counted as practice", () => {
    // A100 drops the EVIDENCE, not the value of having done it. A flat
    // "this doesn't count" teaches a student to stop practising a concept
    // they have already been credited for this week.
    expect(unmovedCopy("farm_guarded")).toContain("still counts");
  });
});

it("says nothing at all for a code it does not know", () => {
  // A server newer than this build would otherwise put its new code on the
  // screen. No message beats a leaked identifier.
  expect(unmovedCopy("something_new_entirely")).toBeNull();
  expect(unmovedCopy(null)).toBeNull();
  expect(unmovedCopy(undefined)).toBeNull();
  expect(unmovedCopy("")).toBeNull();
});
