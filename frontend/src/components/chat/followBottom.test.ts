import { describe, expect, it } from "vitest";
import { BOTTOM_SLACK, cushionFor, easeStep, inLastScreen, stickAfterScroll } from "./followBottom";

describe("stickAfterScroll", () => {
  const box = (top: number) => ({ top, height: 1000, client: 400 });

  it("holds on at the end, within the slack", () => {
    expect(stickAfterScroll(false, 0, box(600))).toBe(true);
    expect(stickAfterScroll(false, 0, box(600 - BOTTOM_SLACK))).toBe(true);
  });

  it("lets go when the student scrolls up away from the end", () => {
    expect(stickAfterScroll(true, 500, box(400))).toBe(false);
  });

  it("keeps what it was on a scroll down that stops short of the end", () => {
    expect(stickAfterScroll(true, 300, box(400))).toBe(true);
    expect(stickAfterScroll(false, 300, box(400))).toBe(false);
  });
});

describe("easeStep", () => {
  it("covers part of the gap each frame, never more than the gap, at least a pixel", () => {
    const one = easeStep(200, 16);
    expect(one).toBeGreaterThan(1);
    expect(one).toBeLessThan(200);
    expect(easeStep(3, 1)).toBe(1);
  });

  it("is done within a pixel of the end: a fractional gap no write closes never keeps it going", () => {
    expect(easeStep(0.4, 16)).toBe(0);
    expect(easeStep(0.8, 16)).toBe(0);
    expect(easeStep(1, 16)).toBe(0);
  });

  it("caps a long frame so the view never leaps", () => {
    expect(easeStep(1000, 5000)).toBe(easeStep(1000, 64));
  });
});

describe("cushionFor", () => {
  it("holds what the clamp would pull the view up by", () => {
    // at the end of 1000px over a 400px box (top 600), 80px lost: the end is now 520
    expect(cushionFor(600, 520, 80, 400)).toBe(80);
    // 30px above the end, 80px lost: the clamp pulls it up by 50
    expect(cushionFor(570, 520, 80, 400)).toBe(50);
  });

  it("leaves a view the clamp would not move to the browser (reading history, its scroll anchoring)", () => {
    expect(cushionFor(200, 520, 80, 400)).toBe(0);
    expect(cushionFor(520, 520, 80, 400)).toBe(0);
  });

  it("holds nothing for a screenful or more (a conversation emptied or replaced)", () => {
    expect(cushionFor(600, 0, 1000, 400)).toBe(0);
    expect(cushionFor(600, 200, 400, 400)).toBe(0);
  });
});

describe("inLastScreen", () => {
  const box = { height: 1000, client: 400 };
  it("is true for what shows once the log is at its end", () => {
    expect(inLastScreen(700, box)).toBe(true);
    expect(inLastScreen(600 - BOTTOM_SLACK, box)).toBe(true);
  });
  it("is false further up", () => {
    expect(inLastScreen(300, box)).toBe(false);
  });
});
