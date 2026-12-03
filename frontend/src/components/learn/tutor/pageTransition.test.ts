// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOX, BOX_SEND, pageTransition } from "./pageTransition";

type Doc = { startViewTransition?: unknown };
const doc = document as unknown as Doc;
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height } as DOMRect);
const part = (name: string, at: DOMRect) => {
  const el = document.createElement("div");
  el.className = `flex ${name}`;
  el.getBoundingClientRect = () => at;
  document.body.append(el);
  return el;
};
const vars = () => document.documentElement.style;
/** The student's motion setting (the suite's default stub asks for reduced motion). */
const reducedMotion = (on: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && q.includes("reduce") }));
/** A browser with view transitions: the update runs as the transition starts. */
const withTransitions = (t: object = {}) => { reducedMotion(false); doc.startViewTransition = (update: () => void) => { update(); return t; }; };

afterEach(() => {
  delete doc.startViewTransition;
  document.body.replaceChildren();
  document.documentElement.removeAttribute("style");
  vi.unstubAllGlobals();
});

describe("pageTransition", () => {
  it("applies the change at once where the browser has no view transitions", async () => {
    let applied = false;
    const done = pageTransition(() => { applied = true; return "x"; });
    expect(applied).toBe(true); // in the same tick: nothing waits on a frame
    expect(await done).toBe("x");
  });

  it("applies the change at once under reduced motion", () => {
    const start = vi.fn();
    doc.startViewTransition = start;
    reducedMotion(true);
    let applied = false;
    void pageTransition(() => { applied = true; });
    expect(applied).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });

  it("aims each part from where it was to where it is, and clears the aim when the transition ends", async () => {
    let finish!: () => void;
    const finished = new Promise<void>((r) => { finish = r; });
    withTransitions({ ready: Promise.resolve(), finished });
    const shell = part(BOX, rect(300, 320, 860, 90));
    const send = part(BOX_SEND, rect(1100, 370, 36, 26));
    const out = await pageTransition(() => {
      // the next page: the box at the foot, wider and shorter
      shell.getBoundingClientRect = () => rect(344, 806, 1040, 60);
      send.getBoundingClientRect = () => rect(1330, 828, 36, 26);
      return Promise.resolve("started");
    });
    expect(out).toBe("started"); // what the change returned, awaited
    expect(vars().getPropertyValue("--tutor-box-move")).toBe("-44px -486px");
    expect(vars().getPropertyValue("--tutor-box-size")).toBe(`${860 / 1040} 1.5`);
    expect(vars().getPropertyValue("--tutor-box-send-move")).toBe("-230px -458px");
    expect(vars().getPropertyValue("--tutor-box-text-move")).toBe(""); // no text on either page: it has no flight
    finish();
    await finished; await Promise.resolve();
    expect(vars().getPropertyValue("--tutor-box-move")).toBe("");
    expect(vars().getPropertyValue("--tutor-box-size")).toBe("");
  });

  it("gives a part on one page only no flight", async () => {
    withTransitions();
    const shell = part(BOX, rect(300, 320, 860, 90));
    await pageTransition(() => { shell.remove(); });
    expect(vars().getPropertyValue("--tutor-box-move")).toBe("");
  });

  it("rejects with what the change threw", async () => {
    withTransitions();
    await expect(pageTransition(() => { throw new Error("no"); })).rejects.toThrow("no");
  });
});
