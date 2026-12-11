import { expect, it } from "vitest";

import { pausedAt, pausedLabel } from "./paused";

const SESSION = {
  id: "qs_1",
  entry: "hub",
  status: "abandoned",
  length: "standard",
  preset: "learn",
  types: [],
  stopwatch_on: true,
  elapsed_ms: 0,
  budget_ms: 0,
  abandoned_at: "2026-12-04T10:00:00Z",
};

const NOW = Date.parse("2026-12-04T12:00:00Z");

it("counts in the unit that reads naturally", () => {
  const at = "2026-12-04T12:00:00Z";
  const from = (ms: number) => pausedLabel(at, Date.parse(at) + ms);
  expect(from(5 * 60_000)).toBe("Paused 5 minutes ago");
  expect(from(60 * 60_000)).toBe("Paused 1 hour ago");
  expect(from(5 * 3600_000)).toBe("Paused 5 hours ago");
  expect(from(3 * 86_400_000)).toBe("Paused 3 days ago");
});

it("never says zero minutes", () => {
  // A session paused forty seconds ago was paused a moment ago, and
  // "Paused 0 minutes ago" reads as a bug.
  const at = "2026-12-04T12:00:00Z";
  expect(pausedLabel(at, Date.parse(at) + 40_000)).toBe("Paused 1 minute ago");
});

it("says nothing rather than something wrong", () => {
  // A clock that disagrees with the server would otherwise print "Paused
  // -3 hours ago".
  expect(pausedLabel(null, NOW)).toBeNull();
  expect(pausedLabel("not a date", NOW)).toBeNull();
  expect(pausedLabel("2026-12-04T13:00:00Z", NOW)).toBeNull();
});

it("prefers when they left over when they started", () => {
  expect(pausedAt({ ...SESSION, started_at: "2026-12-01T00:00:00Z" } as never)).toBe(
    "2026-12-04T10:00:00Z",
  );
  expect(pausedAt({ ...SESSION, abandoned_at: null } as never)).toBeNull();
});
