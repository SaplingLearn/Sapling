// @vitest-environment jsdom
/**
 * The Study guide tool's rules on the hub: settings, the exam's guide, the
 * bar's chips and the Start label.
 */
import { afterEach, describe, expect, it } from "vitest";

import { clearReadCache, setCached } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { GuideCard } from "@/lib/studyGuide/types";

import { guide } from "../../studyGuide/home/testKit";
import { cachedGuides, examGuide, guideDefaults, guideRows, guideStartLabel, guideSummary, normalizeGuide } from "./guideModel";
import { guideSetup } from "./guide";
import type { ToolContext } from "./types";

const bars = (...read: boolean[]) => read.map((r, i) => ({ title: `S${i}`, tier: "learning" as const, weight: 10, read: r }));

const ctx = (exam: ToolContext["exam"] = { id: "e1", title: "Midterm 2" }): ToolContext => ({
  userId: "u1", courseId: "c1", courseLabel: "CS101", exam, scopeConceptIds: [], returnTo: "/study", onNavigate: () => {},
});

const examGuideCard = (over: Partial<GuideCard> = {}) => guide({ scope_id: "e1", bars: bars(true, false, false), ...over });

afterEach(() => clearReadCache());

describe("settings", () => {
  it("default to exam prep, standard, quiz history on, the scope's suggested materials", () => {
    expect(guideDefaults()).toEqual({ goal: "exam_prep", depth: "standard", useHistory: true, materials: { mode: "suggested" } });
    expect(guideSetup.defaults(ctx())).toEqual(guideDefaults());
  });

  it("read back what was saved, and each unreadable field as its default", () => {
    expect(normalizeGuide(null)).toBeNull();
    expect(normalizeGuide("x")).toBeNull();
    expect(normalizeGuide({ goal: "review", depth: "deep", useHistory: false, materials: { mode: "all" } }))
      .toEqual({ goal: "review", depth: "deep", useHistory: false, materials: { mode: "all" } });
    expect(normalizeGuide({ goal: "nope", depth: 3, useHistory: "yes", materials: { mode: "custom", scope: "exam:e1", ids: [] } }))
      .toEqual(guideDefaults());
    expect(normalizeGuide({ materials: { mode: "custom", scope: "exam:e1", ids: ["d1", 4] } })?.materials)
      .toEqual({ mode: "custom", scope: "exam:e1", ids: ["d1"] });
  });
});

describe("the exam's guide", () => {
  it("is the newest guide made for the selected exam; with no exam, the course guide", () => {
    const course = guide({ id: "gc", scope_kind: "course", scope_label: "Whole course", scope_id: null });
    const exam = examGuideCard({ id: "ge" });
    expect(examGuide([course, exam], ctx())?.id).toBe("ge");
    expect(examGuide([course, exam], ctx(null))?.id).toBe("gc");
    expect(examGuide([course], ctx())).toBeNull();
    expect(examGuide([exam], ctx({ id: "e2", title: "Final" }))).toBeNull();
  });

  it("falls back to the label when the list carries no scope_id", () => {
    expect(examGuide([guide({ scope_label: "Midterm 2" })], ctx())?.id).toBe("g1");
  });
});

/** The bar's rows as words: a note's text, or a row's choices with the picked one starred. */
const rowWords = (rows: ReturnType<typeof guideRows>) =>
  [rows.first, ...rows.second].map(f => (f.kind === "note" ? f.note : f.choices!.map(c => (c.key === f.value ? `*${c.label}` : c.label)).join("|")));

describe("the bar and Start", () => {
  it("with a guide: which guide and the section to read next, labelled Continue reading", () => {
    const guides = [examGuideCard()];
    expect(guideSummary(guideDefaults(), ctx(), guides)).toBe("Midterm 2 guide · Section 2 of 3");
    // Start carries on reading, so the rows say where, not settings it would not use.
    expect(rowWords(guideRows(guideDefaults(), ctx(), guides))).toEqual(["Midterm 2 guide · Section 2 of 3", "Carries on reading where you left off"]);
    expect(guideStartLabel(ctx(), guides)).toBe("Continue reading");
  });

  it("says what a guide still needs: not finished, could not finish, new lectures", () => {
    expect(rowWords(guideRows(guideDefaults(), ctx(), [examGuideCard({ status: "generating", bars: [] })])))
      .toEqual(["Midterm 2 guide", "Carries on reading · Not finished"]);
    expect(rowWords(guideRows(guideDefaults(), ctx(), [examGuideCard({ status: "failed", new_materials: 1 })])))
      .toEqual(["Midterm 2 guide · Section 2 of 3", "Carries on reading · Could not finish · 1 new lecture"]);
  });

  it("Start reading before any section is read, Read again after the last", () => {
    expect(guideStartLabel(ctx(), [examGuideCard({ bars: bars(false, false) })])).toBe("Start reading");
    const done = [examGuideCard({ bars: bars(true, true) })];
    expect(guideStartLabel(ctx(), done)).toBe("Read again");
    expect(guideSummary(guideDefaults(), ctx(), done)).toBe("Midterm 2 guide · Read through");
  });

  it("a course guide is the Whole course guide", () => {
    const course = guide({ scope_kind: "course", scope_label: "Whole course", scope_id: null });
    expect(guideSummary(guideDefaults(), ctx(null), [course])).toMatch(/^Whole course guide/);
  });

  it("with no guide: the goal, the depth and what it is written from, and Generate guide", () => {
    expect(rowWords(guideRows(guideDefaults(), ctx(), []))).toEqual(["*Exam prep|Review|Practice", "Cram|*Standard|Deep", "*Suggested|All files"]);
    const picked = { ...guideDefaults(), goal: "review" as const, depth: "cram" as const, materials: { mode: "all" as const } };
    expect(rowWords(guideRows(picked, ctx(), []))).toEqual(["Exam prep|*Review|Practice", "*Cram|Standard|Deep", "Suggested|*All files"]);
    expect(guideSummary(picked, ctx(), [])).toBe("Midterm 2 · from all your materials");
    // A hand pick of materials is More options': no tile is picked, and a tile replaces it.
    const custom = { ...guideDefaults(), materials: { mode: "custom" as const, scope: "s", ids: ["d1"] } };
    const written = guideRows(custom, ctx(), []).second[1];
    expect(written.kind === "choice" && written.value).toBeNull();
    expect(written.kind === "choice" && written.pick(custom, "suggested").materials).toEqual({ mode: "suggested" });
    expect(guideStartLabel(ctx(), [])).toBe("Generate guide");
  });

  it("the setup reads the guides the hub has in the read cache", () => {
    expect(cachedGuides("u1")).toEqual([]);
    expect(guideSetup.startLabel(guideDefaults(), ctx())).toBe("Generate guide");
    setCached(reads.guides("u1").key, () => ({ guides: [examGuideCard()] }));
    expect(guideSetup.startLabel(guideDefaults(), ctx())).toBe("Continue reading");
    expect(guideSetup.summary(guideDefaults(), ctx())).toBe("Midterm 2 guide · Section 2 of 3");
    expect(guideSetup.changeLabel?.(guideDefaults(), ctx())).toBe("New guide");
  });

  it("is the guide tool, with a More options dialog", () => {
    expect(guideSetup.id).toBe("guide");
    expect(guideSetup.title).toBe("Study guide");
    expect(guideSetup.Dialog).not.toBeNull();
  });
});
