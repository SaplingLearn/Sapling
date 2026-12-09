// @vitest-environment jsdom
/**
 * The guided flow's goal and plan screens: the goal is one radio group, and
 * the plan offers only what this student can open.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GoalScreen, coursesPhrase, planRows } from "./guidedScreens";

afterEach(cleanup);

const C = (code: string) => ({ id: code, course_code: code, course_name: code });

describe("GoalScreen", () => {
  it("is one labelled radio group; choosing calls back with the minutes", () => {
    const onGoal = vi.fn();
    render(<GoalScreen goal={30} courseCodes={["CS 111", "MA 123"]} onGoal={onGoal} />);
    expect(screen.getByRole("group", { name: "Daily study goal" })).toBeTruthy();
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios).toHaveLength(4);
    expect(radios.find(r => r.checked)?.value).toBe("30");
    fireEvent.click(screen.getByLabelText(/45 minutes a day/));
    expect(onGoal).toHaveBeenCalledWith(45);
    // What the choice comes to, read out as it changes.
    const note = screen.getByTestId("onboarding-goal-note");
    expect(note.getAttribute("role")).toBe("status");
    expect(note.textContent).toBe(
      "That's about 1 hour 45 minutes a week for each of your 2 courses. You can change it any time in Study.",
    );
  });
});

describe("coursesPhrase", () => {
  it("names up to two courses and counts the rest", () => {
    expect(coursesPhrase([C("CS 111")])).toBe("CS 111");
    expect(coursesPhrase([C("CS 111"), C("MA 123")])).toBe("CS 111 and MA 123");
    expect(coursesPhrase([C("CS 111"), C("MA 123"), C("WR 120"), C("PY 211")])).toBe("CS 111, MA 123 and 2 more");
  });
});

describe("planRows", () => {
  it("leaves out every flagged row until the flags are in", () => {
    expect(planRows([], null)).toEqual([]);
  });

  it("offers three rows, naming the courses", () => {
    const rows = planRows([C("CS 111")], {});
    expect(rows.map(r => r.key)).toEqual(["map", "tutor", "study"]);
    expect(rows[0].title).toBe("Map every concept in CS 111");
  });

  it("drops a feature hidden for this student", () => {
    const rows = planRows([], { hide_tutor: "on", hide_study: "on" });
    expect(rows.map(r => r.key)).toEqual(["map", "calendar"]);
    expect(rows[0].title).toBe("Map every concept in your courses");
  });
});
