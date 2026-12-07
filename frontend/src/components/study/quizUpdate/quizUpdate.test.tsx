// @vitest-environment jsdom
/**
 * The hub's progress update (read-log §8.6): before values first, the parts
 * in order, a click or key finishing it, the final state on a reload, and —
 * above all — nothing at all when the flag is off or the load fails.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const flag = vi.hoisted(() => ({ on: "on", after: "qs_1" as string | null }));
vi.mock("@/context/FlagsContext", () => ({ useFlag: () => flag.on }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(flag.after ? { after: flag.after } : {}),
}));
const reduced = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => reduced.on }));
const fetchDelta = vi.hoisted(() => vi.fn());
const markSeen = vi.hoisted(() => vi.fn());
vi.mock("@/lib/quizV2/hubDelta", () => ({ fetchQuizV2HubDelta: fetchDelta, markQuizV2HubDeltaSeen: markSeen }));

import type { QuizV2HubDelta } from "@/lib/quizV2/types";
import type { StudyDaily } from "@/lib/studyApi";
import type { RoadmapTile } from "../hubModel";
import { LeadActivityRow } from "./LeadActivityRow";
import { QuizUpdateProvider } from "./QuizUpdateContext";
import { UpdatedDailyGoal } from "./UpdatedDailyGoal";
import { UpdatedTile } from "./UpdatedTile";

const delta = (over: Partial<QuizV2HubDelta> = {}): QuizV2HubDelta => ({
  session_id: "qs_1",
  seen: false,
  activity: { title: "Cell Division quiz", questions: 12, minutes: 14, correct: 9, answered: 12 },
  concepts: [
    { concept_id: "a", name: "Mitosis", before: 0.4, after: 0.54 },
    { concept_id: "b", name: "Meiosis", before: 0.5, after: 0.44 },
    { concept_id: "c", name: "Cytokinesis", before: 0.6, after: 0.6 },
  ],
  minutes: { before: 6, after: 20 },
  reviews_added: 0,
  ...over,
});

const day = { date: "2026-12-06", minutes: 20, quiz: 14, flashcards: 6, tutor: 0 } as StudyDaily["days"][number];
const DAILY = { goal_minutes: 30, days: [day] } as unknown as StudyDaily;

const tile = (id: string, m: number): RoadmapTile =>
  ({ t: { id, name: id, st: "progress", m, ladder: false }, isSel: false, isNext: false, rel: "", dim: false }) as unknown as RoadmapTile;

function Harness() {
  return (
    <QuizUpdateProvider>
      <UpdatedDailyGoal daily={DAILY} onSave={async () => true} />
      <LeadActivityRow />
      {[tile("a", 54), tile("b", 44), tile("c", 60)].map((tl) => (
        <UpdatedTile key={tl.t.id} tile={tl}>
          {(shown, extras) => (
            <div data-testid={`t-${shown.t.id}`}>{shown.t.m}{extras}</div>
          )}
        </UpdatedTile>
      ))}
    </QuizUpdateProvider>
  );
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
/** In small acts, so React runs the effects a timer's state change schedules
 *  (the counting interval) before the next slice of the clock. */
const advance = async (ms: number) => {
  for (let left = ms; left > 0; left -= 10) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(10, left)); });
};
const goalNumber = () => screen.getByTestId("daily-goal").querySelector(".font-display")?.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  flag.on = "on";
  flag.after = "qs_1";
  reduced.on = false;
  fetchDelta.mockResolvedValue(delta());
  markSeen.mockResolvedValue({ seen: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  fetchDelta.mockReset();
  markSeen.mockReset();
});

describe("the hub's progress update", () => {
  it("shows every affected number in its before state first", async () => {
    render(<Harness />);
    await flush();
    expect(goalNumber()).toBe("6");
    expect(screen.getByTestId("t-a")).toHaveTextContent("40");
    expect(screen.getByTestId("t-b")).toHaveTextContent("50");
    expect(screen.queryByTestId("quiz-update-row")).toBeNull();
    expect(screen.queryByTestId("quiz-update-chip-a")).toBeNull();
  });

  it("plays the parts in order: daily goal, activity row, then concepts 250ms apart", async () => {
    render(<Harness />);
    await flush();
    await advance(400);
    expect(Number(goalNumber())).toBeGreaterThan(6);
    expect(screen.queryByTestId("quiz-update-row")).toBeNull();
    await advance(250);
    expect(screen.getByTestId("quiz-update-row")).toHaveTextContent("12 questions · 14 min");
    expect(screen.getByTestId("quiz-update-row")).toHaveTextContent("75%");
    expect(screen.queryByTestId("quiz-update-chip-a")).toBeNull();
    await advance(550); // 1.2s: a started at 0.9s, b at 1.15s, c not yet (1.4s)
    expect(screen.getByTestId("quiz-update-chip-a")).toHaveTextContent("+14%");
    expect(screen.getByTestId("quiz-update-chip-b")).toHaveTextContent("−6%");
    expect(screen.queryByTestId("quiz-update-chip-c")).toBeNull();
    await advance(250);
    expect(screen.getByTestId("quiz-update-chip-c")).toHaveTextContent("Steady");
  });

  it("is over in under three seconds, on the real numbers, and is marked seen once", async () => {
    render(<Harness />);
    await flush();
    await advance(2900);
    expect(goalNumber()).toBe("20");
    expect(screen.getByTestId("t-a")).toHaveTextContent("54");
    expect(markSeen).toHaveBeenCalledTimes(1);
    expect(markSeen).toHaveBeenCalledWith("u1", "qs_1");
    await advance(2000);
    expect(markSeen).toHaveBeenCalledTimes(1);
  });

  it("is finished at once by a click, and by a key", async () => {
    const { unmount } = render(<Harness />);
    await flush();
    await advance(400);
    fireEvent.pointerDown(document.body);
    await flush();
    expect(goalNumber()).toBe("20");
    expect(screen.getByTestId("quiz-update-chip-b")).toBeInTheDocument();
    expect(markSeen).toHaveBeenCalledTimes(1);
    unmount();
    markSeen.mockClear();
    render(<Harness />);
    await flush();
    fireEvent.keyDown(window, { key: "a" });
    await flush();
    expect(screen.getByTestId("t-a")).toHaveTextContent("54");
  });

  it("shows the final state with static chips when it was already seen", async () => {
    fetchDelta.mockResolvedValue(delta({ seen: true }));
    render(<Harness />);
    await flush();
    expect(goalNumber()).toBe("20");
    expect(screen.getByTestId("quiz-update-row")).toBeInTheDocument();
    expect(screen.getByTestId("quiz-update-chip-a")).toHaveTextContent("+14%");
    expect(markSeen).not.toHaveBeenCalled();
  });

  it("shows final values and chips immediately under reduced motion", async () => {
    reduced.on = true;
    render(<Harness />);
    await flush();
    expect(goalNumber()).toBe("20");
    expect(screen.getByTestId("quiz-update-chip-b")).toHaveTextContent("−6%");
  });

  it("says Leveled up on a tier crossing", async () => {
    fetchDelta.mockResolvedValue(delta({ concepts: [{ concept_id: "a", name: "Mitosis", before: 0.25, after: 0.35 }] }));
    render(<Harness />);
    await flush();
    await advance(1200);
    expect(screen.getByTestId("quiz-update-leveled")).toHaveTextContent("Leveled up");
  });
});

describe("when there is nothing to play", () => {
  it("leaves the hub alone with the flag off", async () => {
    flag.on = "off";
    render(<Harness />);
    await flush();
    expect(fetchDelta).not.toHaveBeenCalled();
    expect(goalNumber()).toBe("20");
    expect(screen.queryByTestId("quiz-update-row")).toBeNull();
  });

  it("leaves the hub alone without ?after=", async () => {
    flag.after = null;
    render(<Harness />);
    await flush();
    expect(fetchDelta).not.toHaveBeenCalled();
    expect(goalNumber()).toBe("20");
  });

  it("leaves the hub alone when the load fails", async () => {
    fetchDelta.mockRejectedValue(new Error("404"));
    render(<Harness />);
    await flush();
    await advance(3500);
    expect(goalNumber()).toBe("20");
    expect(screen.queryByTestId("quiz-update-row")).toBeNull();
    expect(markSeen).not.toHaveBeenCalled();
  });
});
