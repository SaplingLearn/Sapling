// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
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
          if (s.pending) expect(() => document.querySelectorAll(s.pending!)).not.toThrow();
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

  it("keeps the whole welcome as three steps: hello, the steps, then the one to take", () => {
    expect(TOURS.welcome.variants).toHaveLength(1);
    expect(TOURS.welcome.variants[0].steps.map(s => [s.id, s.kind])).toEqual([
      ["hello", "explain"], ["steps", "explain"], ["go", "act"],
    ]);
  });

  it("makes the dashboard's own pointer that last step alone", () => {
    expect(TOURS.start.variants).toHaveLength(1);
    const steps = TOURS.start.variants[0].steps;
    expect(steps).toHaveLength(1);
    expect(steps[0]).toBe(TOURS.welcome.variants[0].steps[2]);
    expect(steps[0]).toMatchObject({ id: "go", kind: "act", title: "Start here" });
    // It ends, like the welcome, when the card it points into is closed.
    expect(TOURS.start).toMatchObject({ path: "/dashboard", anchor: TOURS.welcome.anchor });
  });

  it("has no quiz tour", () => {
    expect(Object.keys(TOURS).sort()).toEqual(["deadlines", "file", "start", "study", "tutor", "welcome"]);
  });
});

/** The page's markup, in the document for the selectors to be tried against. */
function page(html: string) {
  document.body.innerHTML = html;
}
/** The variants whose first step's target is on the page. */
const showing = (tour: { variants: readonly { steps: readonly { target: string }[] }[] }) =>
  tour.variants.flatMap((v, i) => (document.querySelector(v.steps[0].target) ? [i] : []));

afterEach(() => page(""));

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

  it("keeps its four steps, then one more", () => {
    expect(steps.map(s => [s.id, s.kind, s.title])).toEqual([
      ["upload", "act", "Add your first file"],
      ["documents", "act", "Choose a file"],
      ["course", "act", "Pick its course"],
      ["confirm", "act", "Upload it"],
      ["done", "act", "Your file is in"],
    ]);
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

describe("the Library tour's last step", () => {
  const done = TOURS.file.variants[0].steps.find(s => s.id === "done")!;
  const dialog = (state: string) => page(
    `<div role="dialog" data-testid="library-upload-where" data-upload="${state}">`
    + `<button data-testid="library-upload-done"${state === "reading" ? " disabled" : ""}>Done</button></div>`,
  );

  it("says the file is in, and that Done shows it", () => {
    expect(done.title).toBe("Your file is in");
    expect(done.body).toBe("Sapling read it and added its concepts to your map. Press Done to see them.");
  });

  it("points at Done only once a file is in: not while it is read, not when every file failed", () => {
    for (const state of ["pick", "reading", "failed"]) {
      dialog(state);
      expect(document.querySelector(done.target), state).toBeNull();
    }
    dialog("done");
    expect(document.querySelector(done.target)).toBe(document.querySelector('[data-testid="library-upload-done"]'));
  });

  it("waits for as long as the dialog is open, whatever it is doing", () => {
    for (const state of ["reading", "failed", "done"]) {
      dialog(state);
      expect(document.querySelector(done.pending!), state).not.toBeNull();
    }
    page("");
    expect(document.querySelector(done.pending!)).toBeNull();
  });

  it("leads back to the map, and is the only step that leads anywhere", () => {
    expect(done.thenGo).toBe("/dashboard");
    const others = Object.values(TOURS).flatMap(t => t.variants.flatMap(v => v.steps)).filter(s => s !== done);
    expect(others.filter(s => s.thenGo || s.pending)).toEqual([]);
  });
});

describe("the tutor tour", () => {
  it("asks for a question without saying to send it: the tour ends at the first key", () => {
    for (const v of TOURS.tutor.variants) {
      const ask = v.steps.find(s => s.id === "ask")!;
      expect(ask.body).toBe(
        "Type what you want to learn, like a topic from this week's lecture. The tutor teaches it one question at a time.",
      );
    }
  });
});

describe("the Study tour", () => {
  const [tools, empty] = TOURS.study.variants;

  it("runs on Study", () => {
    expect(TOURS.study.path).toBe("/study");
    expect(onTourPage("/study", TOURS.study)).toBe(true);
  });

  it("with a course, waits for any of the study tools to be opened", () => {
    page(`<nav aria-label="Study tools" data-testid="study-tools"><button>Quiz</button><button>Flashcards</button></nav>`);
    expect(showing(TOURS.study)).toEqual([0]);
    expect(tools.steps).toHaveLength(1);
    const [step] = tools.steps;
    expect(step).toMatchObject({
      kind: "act",
      title: "Pick a course and practice",
      body: "Choose a course, then open a study tool such as Flashcards.",
    });
    // The whole nav is the control: a press on any tool inside it counts.
    const nav = document.querySelector<HTMLElement>(step.target)!;
    expect(nav.matches('nav[aria-label="Study tools"]')).toBe(true);
    expect(controlOf(step, nav)).toBe(nav);
  });

  it("with no course, explains the empty page in one step", () => {
    page(`<div data-testid="study-empty"><h1>Study</h1><p>Add a course to get a study roadmap.</p></div>`);
    expect(showing(TOURS.study)).toEqual([1]);
    expect(empty.steps).toHaveLength(1);
    expect(empty.steps[0]).toMatchObject({
      kind: "explain",
      title: "Add a course to start studying",
      body: "Your course unlocks a roadmap and targeted practice.",
    });
  });
});

describe("the deadlines tour", () => {
  /** A calendar with dates on it, as screens/Calendar.tsx and the Agenda mark it. */
  const calendar = (google: "off" | "connected" | null, syllabus: boolean) => page(
    `<div data-testid="calendar-screen"${google ? ` data-google="${google}"` : ""}>`
    + `<div data-testid="calendar-agenda"${syllabus ? ' data-syllabus="true"' : ""}><ul><li>Midterm</li></ul></div>`
    + (google === "connected" ? `<p data-testid="calendar-google-status">Google Calendar connected</p>` : `<button data-testid="calendar-google-connect">Connect Google Calendar</button>`)
    + `</div>`,
  );
  const only = () => {
    const on = showing(TOURS.deadlines);
    expect(on).toHaveLength(1);
    return TOURS.deadlines.variants[on[0]].steps;
  };
  const SYLLABUS = ["Your syllabus dates are in", "Sapling found these in your syllabus. Fix any date that looks off."];
  const PLAIN = ["Your deadlines are here", "Every due date shows up on this page. Fix any date that looks off."];

  it("on an empty calendar, still points at importing a syllabus", () => {
    page(`<div data-testid="calendar-screen" data-google="off"><section data-testid="calendar-empty"><button data-testid="calendar-empty-import">Import a syllabus</button></section></div>`);
    const steps = only();
    expect(steps).toBe(TOURS.deadlines.variants[0].steps);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      id: "import", kind: "act", title: "Import your syllabus",
      body: "Press “Import a syllabus”. Sapling finds every due date in it.",
    });
  });

  it("with dates and no Google Calendar: the dates, then Google Calendar", () => {
    for (const [syllabus, words] of [[true, SYLLABUS], [false, PLAIN]] as const) {
      calendar("off", syllabus);
      const steps = only();
      expect(steps.map(s => [s.id, s.kind])).toEqual([["dates", "explain"], ["google", "explain"]]);
      expect([steps[0].title, steps[0].body]).toEqual(words);
      expect(document.querySelector(steps[0].target)).toBe(document.querySelector('[data-testid="calendar-agenda"]'));
      expect(steps[1]).toMatchObject({
        title: "Sync with Google Calendar",
        body: "Connect it to see your events beside these dates, and to send your deadlines to Google.",
      });
      expect(document.querySelector(steps[1].target)?.textContent).toBe("Connect Google Calendar");
    }
  });

  it("with Google Calendar connected: the dates only, decided before the tour starts", () => {
    for (const [syllabus, words] of [[true, SYLLABUS], [false, PLAIN]] as const) {
      calendar("connected", syllabus);
      const steps = only();
      expect(steps.map(s => s.id)).toEqual(["dates"]);
      expect([steps[0].title, steps[0].body]).toEqual(words);
    }
  });

  it("waits until the page knows whether Google Calendar is connected", () => {
    calendar(null, true);
    expect(showing(TOURS.deadlines)).toEqual([]);
  });

  it("has dropped the header's Import syllabus step", () => {
    const targets = TOURS.deadlines.variants.flatMap(v => v.steps.map(s => s.target));
    expect(targets.some(t => t.includes("calendar-import-syllabus"))).toBe(false);
  });
});
