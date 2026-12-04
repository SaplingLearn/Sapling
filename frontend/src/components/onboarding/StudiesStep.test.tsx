// @vitest-environment jsdom
/**
 * The studies screen: the year dropdown, and the major and minor fields that
 * work like it (one field each, a list that is searched, a typed-in program,
 * "None", a second field). The screen holds no answers of its own, so a small
 * holder stands in for the draft.
 */
import React, { useEffect, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StudiesStep } from "./StudiesStep";

interface Answers { year: string; majors: string[]; minors: string[] }
let answers: Answers;

function Holder({ start }: { start: Partial<Answers> }) {
  const [a, setA] = useState<Answers>({ year: "", majors: [], minors: [], ...start });
  // Read by the tests after each event (act flushes the effect).
  useEffect(() => { answers = a; }, [a]);
  return (
    <StudiesStep
      year={a.year} majors={a.majors} minors={a.minors}
      onYear={year => setA(p => ({ ...p, year }))}
      onMajors={majors => setA(p => ({ ...p, majors }))}
      onMinors={minors => setA(p => ({ ...p, minors }))}
    />
  );
}
const show = (start: Partial<Answers> = {}) => render(<Holder start={start} />);

const field = (id: string) => screen.getByTestId(`onboarding-${id}`) as HTMLButtonElement;
const search = (id: string) => screen.getByTestId(`onboarding-${id}-search`) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(search(id), { target: { value } });
/** A key; false when the control used it (so the flow's Enter-for-Next and Esc-for-Back won't). */
const key = (el: HTMLElement, k: string) => fireEvent.keyDown(el, { key: k });
const options = () => screen.queryAllByRole("option").map(o => o.textContent?.trim());
const listOpen = () => screen.queryByRole("listbox") !== null;

describe("StudiesStep", () => {
  afterEach(cleanup);

  it("asks one question with three fields alike: the year, then an optional major and minor", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("What are you studying?");
    expect(screen.getByText("Pick your year, and your major and minor if you have them.")).toBeTruthy();
    expect(field("year").textContent).toContain("Select your year");
    expect(field("major").textContent).toContain("Select your major");
    expect(field("minor").textContent).toContain("Select your minor");
    expect(field("major").getAttribute("aria-label")).toBe("Major (optional)");
    expect(field("minor").getAttribute("aria-label")).toBe("Minor (optional)");
    // Each is the year dropdown's own field: the same frame, padding and type size.
    const look = (el: HTMLElement) => {
      const s = getComputedStyle(el);
      return [s.paddingTop, s.paddingLeft, s.fontSize, s.borderTopWidth, s.borderRadius, s.backgroundColor];
    };
    expect(field("major")).toHaveTwStyle({ padding: "10px 12px", fontSize: "14px" });
    expect(field("major").className).toBe(field("minor").className);
    expect(look(field("major"))).toEqual(look(field("minor")));
    for (const id of ["year", "major", "minor"]) expect(field(id).getAttribute("aria-haspopup")).toBe("listbox");
    expect(screen.getByTestId("onboarding-studies-note").textContent).toBe("Your year, major and minor show on your profile.");
  });

  it("picks the year from the app's dropdown", () => {
    show();
    fireEvent.click(field("year"));
    expect(options()).toEqual(["Freshman", "Sophomore", "Junior", "Senior", "Graduate", "Other"]);
    fireEvent.click(screen.getByTestId("onboarding-year-sophomore"));
    expect(answers).toEqual({ year: "sophomore", majors: [], minors: [] });
    expect(field("year").textContent).toContain("Sophomore");
  });

  it("opens the whole list, and choosing a program fills the field in place and shuts it", () => {
    show();
    expect(listOpen()).toBe(false);
    fireEvent.click(field("major"));
    expect(field("major").getAttribute("aria-expanded")).toBe("true");
    expect(options()).toHaveLength(127);
    // The search row has the typing from the start.
    expect(document.activeElement).toBe(search("major"));
    fireEvent.click(screen.getByTestId("onboarding-major-option-computer-science"));
    expect(answers.majors).toEqual(["Computer Science"]);
    expect(field("major").textContent).toContain("Computer Science");
    expect(field("major").getAttribute("aria-label")).toBe("Major (optional): Computer Science");
    expect(listOpen()).toBe(false);
    expect(document.activeElement).toBe(field("major"));
    // No chips: the field is the only place the choice shows.
    expect(screen.getAllByText("Computer Science")).toHaveLength(1);
  });

  it("narrows the list as the student types: names that start with the text first", () => {
    show();
    fireEvent.click(field("major"));
    type("major", "comp");
    expect(options()).toEqual([
      "Comparative Literature", "Computer Engineering", "Computer Science", "Computer Science & Economics",
      "Linguistics & Computer Science", "Mathematics & Computer Science", "Music Composition & Theory",
      "Physics & Computer Science", "Use “comp”",
    ]);
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Comparative Literature");
    expect(search("major").getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { selected: true }).id);
  });

  it("Enter in the open list picks the highlighted row and is not the flow's Next", () => {
    show({ year: "junior" });
    fireEvent.click(field("minor"));
    type("minor", "stat");
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Statistics");
    expect(key(search("minor"), "Enter")).toBe(false);
    expect(answers.minors).toEqual(["Statistics"]);
    expect(listOpen()).toBe(false);
  });

  it("the arrows move the highlight, round the ends", () => {
    show();
    fireEvent.click(field("major"));
    type("major", "comp");
    expect(key(search("major"), "ArrowDown")).toBe(false);
    key(search("major"), "ArrowDown");
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Computer Science");
    key(search("major"), "ArrowUp");
    key(search("major"), "ArrowUp");
    key(search("major"), "ArrowUp");
    expect(screen.getByRole("option", { selected: true }).textContent?.trim()).toBe("Use “comp”");
    key(search("major"), "ArrowDown");
    key(search("major"), "ArrowDown");
    key(search("major"), "Enter");
    expect(answers.majors).toEqual(["Computer Engineering"]);
  });

  it("opens from the keyboard as the year does, and typing on the field starts the search", () => {
    show();
    field("major").focus();
    expect(key(field("major"), "Enter")).toBe(false);
    expect(listOpen()).toBe(true);
    // Nothing is highlighted in the whole list: Enter only shuts it.
    expect(screen.queryByRole("option", { selected: true })).toBeNull();
    expect(key(search("major"), "Enter")).toBe(false);
    expect(listOpen()).toBe(false);
    expect(answers.majors).toEqual([]);
    expect(key(field("major"), "ArrowDown")).toBe(false);
    expect(listOpen()).toBe(true);
    key(search("major"), "Escape");
    key(field("major"), "p");
    expect(search("major").value).toBe("p");
    expect(options()[0]).toBe("Painting");
  });

  it("Esc shuts the list with the choice as it was, and is not the flow's Back", () => {
    show({ majors: ["Economics"] });
    fireEvent.click(field("major"));
    type("major", "comp");
    expect(key(search("major"), "Escape")).toBe(false);
    expect(listOpen()).toBe(false);
    expect(answers.majors).toEqual(["Economics"]);
    expect(field("major").textContent).toContain("Economics");
    expect(document.activeElement).toBe(field("major"));
    // What was typed is not kept for the next time.
    fireEvent.click(field("major"));
    expect(search("major").value).toBe("");
  });

  it("a press outside shuts the list, and so does one on the field", () => {
    show();
    fireEvent.click(field("major"));
    fireEvent.mouseDown(document.body);
    expect(listOpen()).toBe(false);
    fireEvent.click(field("major"));
    fireEvent.click(field("major"));
    expect(listOpen()).toBe(false);
  });

  it("takes a program that isn't listed as it was typed, trimmed", () => {
    show();
    fireEvent.click(field("major"));
    type("major", "  Data  Science & Policy ");
    // No listed major has that in its name: the one row offers what was typed.
    expect(options()).toEqual(["Use “Data Science & Policy”"]);
    expect(key(search("major"), "Enter")).toBe(false);
    expect(answers.majors).toEqual(["Data Science & Policy"]);
    expect(field("major").textContent).toContain("Data Science & Policy");
    // Reopened, the typed-in program is in the list, ticked, with "None" over it.
    fireEvent.click(field("major"));
    expect(options().slice(0, 3)).toEqual(["None", "Data Science & Policy✓", "Acting"]);
    expect(screen.getByRole("option", { selected: true }).textContent).toContain("Data Science & Policy");
    // Under the matches when there are some, and reachable by a press.
    key(search("major"), "Escape");
    fireEvent.click(field("minor"));
    type("minor", "Bio");
    fireEvent.click(screen.getByTestId("onboarding-minor-option-bio"));
    expect(answers.minors).toEqual(["Bio"]);
  });

  it("does not offer a typed name that is a listed program as a new one", () => {
    show();
    fireEvent.click(field("major"));
    type("major", "computer science");
    expect(options()).toEqual(["Computer Science", "Computer Science & Economics", "Linguistics & Computer Science",
      "Mathematics & Computer Science", "Physics & Computer Science"]);
    key(search("major"), "Enter");
    expect(answers.majors).toEqual(["Computer Science"]);
  });

  it("can be cleared: 'None' heads the list once something is chosen", () => {
    show({ majors: ["Economics"] });
    fireEvent.click(field("major"));
    expect(options()[0]).toBe("None");
    // The list opens on the chosen program, ticked.
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Economics✓");
    fireEvent.click(screen.getByTestId("onboarding-major-clear"));
    expect(answers.majors).toEqual([""]);
    expect(field("major").textContent).toContain("Select your major");
    fireEvent.click(field("major"));
    expect(screen.queryByTestId("onboarding-major-clear")).toBeNull();
  });

  it("'Add another' shows a second field, which takes focus and can be removed", () => {
    show({ majors: ["Economics"] });
    expect(screen.queryByTestId("onboarding-major-2")).toBeNull();
    const add = screen.getByTestId("onboarding-major-add");
    expect(add.textContent).toBe("Add another major");
    expect(screen.getByTestId("onboarding-minor-add").textContent).toBe("Add another minor");
    fireEvent.click(add);
    expect(answers.majors).toEqual(["Economics", ""]);
    expect(field("major-2").textContent).toContain("Select a second major");
    // The same field as the first, in the muted colour of one with nothing chosen.
    expect(field("major-2").className.replace("text-text-muted", "text-text")).toBe(field("major").className);
    expect(document.activeElement).toBe(field("major-2"));
    // Two at most: the link is gone.
    expect(screen.queryByTestId("onboarding-major-add")).toBeNull();
    fireEvent.click(field("major-2"));
    type("major-2", "math");
    fireEvent.click(screen.getByTestId("onboarding-major-2-option-mathematics"));
    expect(answers.majors).toEqual(["Economics", "Mathematics"]);
    const remove = screen.getByTestId("onboarding-major-2-remove");
    expect(remove.getAttribute("aria-label")).toBe("Remove the second major");
    fireEvent.click(remove);
    expect(answers.majors).toEqual(["Economics"]);
    expect(screen.queryByTestId("onboarding-major-2")).toBeNull();
    expect(document.activeElement).toBe(field("major"));
    expect(screen.getByTestId("onboarding-major-add")).toBeTruthy();
  });

  it("shows a second field a draft already has, without taking focus", () => {
    show({ minors: ["Dance", "Music"] });
    expect(field("minor").textContent).toContain("Dance");
    expect(field("minor-2").textContent).toContain("Music");
    expect(document.activeElement).toBe(document.body);
  });

  it("never offers the same program in both fields, listed or typed in", () => {
    show({ majors: ["Economics", ""] });
    fireEvent.click(field("major-2"));
    type("major-2", "economics");
    expect(options()).toEqual(["Economics & Mathematics", "Computer Science & Economics"]);
    key(search("major-2"), "Escape");
    cleanup();
    show({ majors: ["Marine Biology", ""] });
    fireEvent.click(field("major-2"));
    type("major-2", "marine  BIOLOGY");
    expect(options()).toEqual([]);
    expect(screen.getByTestId("onboarding-major-2-empty").textContent).toBe("That one is already chosen.");
    expect(key(search("major-2"), "Enter")).toBe(false);
    expect(answers.majors).toEqual(["Marine Biology", ""]);
  });

  it("caps a typed name at 80 characters, and reads the number of matches out", () => {
    show();
    fireEvent.click(field("major"));
    expect(search("major").maxLength).toBe(80);
    expect(search("major").getAttribute("aria-label")).toBe("Search majors");
    type("major", "physics");
    expect(screen.getByRole("status").textContent).toBe("7 matches.");
  });
});
