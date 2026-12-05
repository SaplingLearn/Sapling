/**
 * The quiz stopwatch (Phase 3 step 3; spec §9.5).
 *
 * The failures worth guarding are the ones that make a student distrust
 * every number on the screen: a clock that keeps running while the tab is
 * hidden, a display that jitters as digits change, and a negative elapsed
 * time after the system clock moves.
 */
import { describe, expect, it } from "vitest";

import {
  HEARTBEAT_MS,
  MAX_ITEM_MS,
  elapsed,
  format,
  idle,
  isRunning,
  itemMs,
  pace,
  pause,
  start,
  toggleHidden,
} from "./stopwatch";

describe("running and pausing", () => {
  it("counts from the moment it starts", () => {
    const watch = start(idle(), 1_000);
    expect(elapsed(watch, 4_000)).toBe(3_000);
  });

  it("banks what it counted when it pauses", () => {
    const watch = pause(start(idle(), 1_000), 4_000);
    expect(isRunning(watch)).toBe(false);
    expect(elapsed(watch, 99_000)).toBe(3_000);
  });

  it("does not count while paused", () => {
    // The whole point: a stopwatch that ran while the tab was hidden would
    // tell a student their five-minute quiz took two hours.
    const paused = pause(start(idle(), 0), 5_000);
    expect(elapsed(paused, 3_600_000)).toBe(5_000);
  });

  it("resumes on top of what it banked", () => {
    const watch = start(pause(start(idle(), 0), 5_000), 10_000);
    expect(elapsed(watch, 12_000)).toBe(7_000);
  });

  it("starting an already-running watch changes nothing", () => {
    // Two "start" events (a focus plus a visibility change) must not reset
    // the anchor and lose the time between them.
    const running = start(idle(), 1_000);
    expect(start(running, 9_000)).toBe(running);
  });

  it("pausing an already-paused watch changes nothing", () => {
    const paused = idle(5_000);
    expect(pause(paused, 9_000)).toBe(paused);
  });

  it("is exact however irregular the reads are", () => {
    // Accumulating per tick would drift in a throttled background tab; an
    // anchor plus `now` is exact at every read.
    const watch = start(idle(), 0);
    expect(elapsed(watch, 1)).toBe(1);
    expect(elapsed(watch, 60_000)).toBe(60_000);
  });

  it("never reads negative when the clock moves backwards", () => {
    // An NTP correction or a laptop waking would otherwise produce a
    // nonsense display.
    const watch = start(idle(5_000), 10_000);
    // `now` is BEFORE the anchor: the run contributes nothing rather than a
    // negative amount, so the banked time is all that shows.
    expect(elapsed(watch, 5_000)).toBe(5_000);
  });
});

describe("hiding is not pausing (§9.2)", () => {
  it("keeps counting while hidden", () => {
    // The quiz is still timed; the student has only turned off the display.
    const watch = toggleHidden(start(idle(), 0));
    expect(watch.hidden).toBe(true);
    expect(elapsed(watch, 5_000)).toBe(5_000);
  });

  it("toggles back", () => {
    expect(toggleHidden(toggleHidden(idle())).hidden).toBe(false);
  });
});

describe("the per-item clamp (§9.5)", () => {
  it("stops at thirty minutes", () => {
    // Longer is someone who walked away, and the server will reject it —
    // showing a number that will be rejected is worse than clamping it.
    const watch = start(idle(), 0);
    expect(itemMs(watch, MAX_ITEM_MS * 3)).toBe(MAX_ITEM_MS);
  });

  it("leaves a normal item alone", () => {
    expect(itemMs(start(idle(), 0), 45_000)).toBe(45_000);
  });
});

describe("the display", () => {
  it("reads m:ss under an hour", () => {
    expect(format(0)).toBe("0:00");
    expect(format(9_000)).toBe("0:09");
    expect(format(65_000)).toBe("1:05");
    expect(format(600_000)).toBe("10:00");
  });

  it("reads h:mm:ss past an hour", () => {
    expect(format(3_661_000)).toBe("1:01:01");
  });

  it("pads the seconds so the layout does not jitter", () => {
    // A number that shifts the layout every second pulls the eye away from
    // the question.
    expect(format(61_000)).toBe("1:01");
    expect(format(69_000)).toBe("1:09");
    expect(format(61_000)).toHaveLength(format(69_000).length);
  });

  it("never shows a negative time", () => {
    expect(format(-5_000)).toBe("0:00");
  });
});

describe("pace against the type's budget (§4)", () => {
  it("is ahead well under the budget", () => {
    expect(pace(10_000, 45_000)).toBe("ahead");
  });

  it("is on track around it", () => {
    expect(pace(40_000, 45_000)).toBe("on-track");
    expect(pace(60_000, 45_000)).toBe("on-track");
  });

  it("only says over when well past it", () => {
    // The budget is a guide; nagging someone who is thinking is the
    // opposite of what a study tool should do.
    expect(pace(70_000, 45_000)).toBe("over");
  });

  it("says nothing useful without a budget", () => {
    expect(pace(10_000, 0)).toBe("on-track");
  });
});

describe("the heartbeat", () => {
  it("is the fifteen seconds the spec asks for", () => {
    expect(HEARTBEAT_MS).toBe(15_000);
  });
});
