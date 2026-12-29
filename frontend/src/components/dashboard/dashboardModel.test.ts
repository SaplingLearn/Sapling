import { describe, it, expect } from "vitest";
import { getWeekDays, relativeTime, statsFromGraph } from "./dashboardModel";

describe("statsFromGraph", () => {
  it("maps the wire counters, total_nodes → total", () => {
    expect(statsFromGraph({ streak: 3, mastered: 4, total_nodes: 9, learning: 2, struggling: 1, unexplored: 2 }))
      .toEqual({ streak: 3, mastered: 4, total: 9, learning: 2, struggling: 1, unexplored: 2 });
  });

  it("zeroes a missing block or a missing counter", () => {
    const zero = { streak: 0, mastered: 0, total: 0, learning: 0, struggling: 0, unexplored: 0 };
    expect(statsFromGraph(undefined)).toEqual(zero);
    expect(statsFromGraph(null)).toEqual(zero);
    expect(statsFromGraph({ mastered: 2 })).toEqual({ ...zero, mastered: 2 });
  });
});

describe("getWeekDays", () => {
  it("is the seven days of the week, Monday first, at midnight", () => {
    const days = getWeekDays(new Date(2026, 10, 11, 15, 30)); // a Wednesday
    expect(days.map((d) => d.getDate())).toEqual([9, 10, 11, 12, 13, 14, 15]);
    expect(days[0].getDay()).toBe(1);
    expect(days.every((d) => d.getHours() === 0 && d.getMinutes() === 0)).toBe(true);
  });

  it("starts the week on the Monday before a Sunday", () => {
    expect(getWeekDays(new Date(2026, 10, 15))[0].getDate()).toBe(9);
  });
});

describe("relativeTime", () => {
  const now = new Date(2026, 10, 11, 12, 0).getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  it("reads minutes, hours and days ago, and a dash for none", () => {
    expect(relativeTime(null, now)).toBe("—");
    expect(relativeTime(ago(20_000), now)).toBe("just now");
    expect(relativeTime(ago(5 * 60_000), now)).toBe("5m ago");
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe("3h ago");
    expect(relativeTime(ago(24 * 3_600_000), now)).toBe("yesterday");
    expect(relativeTime(ago(4 * 24 * 3_600_000), now)).toBe("4d ago");
  });
});
