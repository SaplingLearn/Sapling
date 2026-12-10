// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { alreadyDone, bodyFor, controlOf, onTourPage, TOURS } from "./tours";
import { TOUR_IDS } from "./tourStore";

describe("TOURS", () => {
  it("has a tour for every id, each with steps", () => {
    for (const id of TOUR_IDS) {
      const tour = TOURS[id];
      expect(tour.id).toBe(id);
      expect(tour.variants.length).toBeGreaterThan(0);
      for (const v of tour.variants) expect(v.steps.length).toBeGreaterThan(0);
    }
  });

  it("gives every step a selector the browser accepts and an id unique in its variant", () => {
    for (const tour of Object.values(TOURS)) {
      for (const v of tour.variants) {
        const ids = v.steps.map(s => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const s of v.steps) {
          expect(() => document.querySelectorAll(s.target)).not.toThrow();
          if (s.waitWhile) expect(() => document.querySelectorAll(s.waitWhile!)).not.toThrow();
        }
      }
    }
  });

  it("names the button the welcome's last step points at by its own label", () => {
    const go = TOURS.welcome.variants[0].steps.find(s => s.id === "go")!;
    const row = document.createElement("li");
    const button = document.createElement("button");
    button.dataset.testid = "dashboard-getting-started-go";
    button.textContent = " Go to  Library ";
    row.append(button);
    expect(bodyFor(go, row)).toBe("Press “Go to Library”. We'll show you the rest on the next page.");
    // The step frames the row and waits for the button in it.
    expect(controlOf(go, row)).toBe(button);
  });

  it("opens the welcome in the middle of the screen", () => {
    const [hello] = TOURS.welcome.variants[0].steps;
    expect(hello.center).toBe(true);
    expect(hello.kind).toBe("explain");
  });
});

describe("the Library tour's dialog steps", () => {
  const steps = TOURS.file.variants[0].steps;
  const course = steps.find(s => s.id === "course")!;
  const confirm = steps.find(s => s.id === "confirm")!;
  const dialog = (checked: boolean) => {
    const el = document.createElement("div");
    el.dataset.testid = "library-upload-where";
    el.innerHTML = `<div role="radiogroup"><button role="radio" aria-checked="${checked}">ENG150</button>`
      + `<button role="radio" aria-checked="false">CHEM121</button></div>`
      + `<button data-testid="library-upload-confirm">Add to Library</button>`;
    return el;
  };

  const group = (checked: boolean) => dialog(checked).querySelector<HTMLElement>('[role="radiogroup"]')!;
  const button = (checked: boolean) => dialog(checked).querySelector<HTMLElement>('[data-testid="library-upload-confirm"]')!;

  it("waits for a pick when no course is picked", () => {
    expect(alreadyDone(course, group(false))).toBe(false);
    expect(bodyFor(course, group(false))).toMatch(/^Choose the course/);
  });

  it("passes over the course a student doesn't need to pick, and names it at the last step", () => {
    expect(alreadyDone(course, group(true))).toBe(true);
    expect(bodyFor(confirm, button(true))).toBe("It goes in ENG150. Press “Add to Library”, and Sapling pulls out its concepts while you keep working.");
    expect(bodyFor(confirm, button(false))).toBe("Press “Add to Library”, and Sapling pulls out its concepts while you keep working.");
  });

  it("passes over no other step", () => {
    for (const tour of Object.values(TOURS)) {
      for (const v of tour.variants) {
        for (const s of v.steps) if (s !== course) expect(alreadyDone(s, group(true))).toBe(false);
      }
    }
  });
});

describe("onTourPage", () => {
  it("matches the page and its sub-pages only", () => {
    expect(onTourPage("/library", TOURS.file)).toBe(true);
    expect(onTourPage("/library/folder/1", TOURS.file)).toBe(true);
    expect(onTourPage("/libraryx", TOURS.file)).toBe(false);
    expect(onTourPage(null, TOURS.file)).toBe(false);
  });
});
