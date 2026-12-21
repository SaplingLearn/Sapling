// @vitest-environment jsdom
/**
 * The Study guide tool on the hub: Start (carry on reading, or make a new
 * guide from the settings) and Study guide options (More options) over the hub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/lib/api", () => ({ getCourses: vi.fn() }));
vi.mock("@/lib/studyGuide/api", () => ({
  listGuides: vi.fn(),
  getGuideOptions: vi.fn(),
  planGuide: vi.fn(),
  createGuide: vi.fn(),
}));
vi.mock("@/components/DocumentUploadModal", () => ({ DocumentUploadModal: () => null }));

import { clearReadCache } from "@/lib/readCache";
import { ApiError } from "@/lib/apiError";

import { OPTIONS, guide, mocks, resetMocks } from "../../studyGuide/home/testKit";
import { GuideSetupDialog } from "./guide";
import { guideDefaults, type GuideSettings } from "./guideModel";
import type { ToolContext } from "./types";
import { useGuideStart } from "./useGuideStart";

const onNavigate = vi.fn();
const ctx = (exam: ToolContext["exam"] = { id: "e1", title: "Midterm 2" }): ToolContext => ({
  userId: "u1", courseId: "c1", courseLabel: "CS101", exam, scopeConceptIds: [], returnTo: "/study?course=c1", onNavigate,
});
const bars = (...read: boolean[]) => read.map((r, i) => ({ title: `S${i}`, tier: "learning" as const, weight: 10, read: r }));

beforeEach(() => {
  resetMocks();
  onNavigate.mockReset();
  clearReadCache();
  mocks.list.mockResolvedValue({ guides: [] });
});
afterEach(cleanup);

async function started(settings: GuideSettings = guideDefaults(), c: ToolContext = ctx()) {
  const hook = renderHook(() => useGuideStart(settings, c));
  await waitFor(() => expect(hook.result.current.busy).toBe(false));
  return hook;
}

describe("Start", () => {
  it("waits for the guides list before it can tell carrying on from starting over", async () => {
    let answer!: (v: { guides: [] }) => void;
    mocks.list.mockReturnValue(new Promise(res => { answer = res; }));
    const hook = renderHook(() => useGuideStart(guideDefaults(), ctx()));
    expect(hook.result.current.busy).toBe(true);
    act(() => hook.result.current.start());
    expect(mocks.options).not.toHaveBeenCalled();
    await act(async () => answer({ guides: [] }));
    expect(hook.result.current.busy).toBe(false);
  });

  it("carries on reading the exam's guide, at the first section not read", async () => {
    mocks.list.mockResolvedValue({ guides: [guide({ id: "g-mid", scope_id: "e1", bars: bars(true, false) })] });
    const hook = await started();
    act(() => hook.result.current.start());
    expect(onNavigate).toHaveBeenCalledWith("/study/guide/g-mid?at=next");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("when the guides list could not be read, makes no second guide: it says so and reads it again", async () => {
    mocks.list.mockRejectedValueOnce(new Error("503"));
    const hook = await started();
    act(() => hook.result.current.start());
    expect(hook.result.current.error).toBe("Couldn't check your guides. Try again.");
    expect(mocks.options).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it("with no guide, makes one from the settings for the exam, and opens it", async () => {
    const hook = await started({ goal: "review", depth: "deep", useHistory: false, materials: { mode: "suggested" } });
    act(() => hook.result.current.start());
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/study/guide/g-new"));
    expect(mocks.options).toHaveBeenCalledWith("u1", "c1", null);
    expect(mocks.create).toHaveBeenCalledWith("u1", {
      course_id: "c1", semester: null, scope_kind: "exam", scope_id: "e1",
      goal: "review", depth: "deep", material_ids: ["d2", "d3"], use_history: false,
    });
    expect(hook.result.current.busy).toBe(true);
  });

  it("uses every material, or the hand pick for this exam, when that is what was saved", async () => {
    const all = await started({ ...guideDefaults(), materials: { mode: "all" } });
    act(() => all.result.current.start());
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
    expect(mocks.create.mock.calls[0][1].material_ids).toEqual(["d1", "d2", "d3"]);

    const own = await started({ ...guideDefaults(), materials: { mode: "custom", scope: "exam:e1", ids: ["d1"] } });
    act(() => own.result.current.start());
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(mocks.create.mock.calls[1][1].material_ids).toEqual(["d1"]);
  });

  it("with no exam selected, makes a guide for the whole course", async () => {
    const hook = await started(guideDefaults(), ctx(null));
    act(() => hook.result.current.start());
    await waitFor(() => expect(mocks.create).toHaveBeenCalled());
    expect(mocks.create.mock.calls[0][1]).toMatchObject({ scope_kind: "course", scope_id: null, material_ids: ["d1", "d2", "d3"] });
  });

  it("says so when the class has no materials, and creates nothing", async () => {
    mocks.options.mockResolvedValue({ scopes: OPTIONS.scopes, materials: [] });
    const hook = await started();
    act(() => hook.result.current.start());
    await waitFor(() => expect(hook.result.current.error).toBe("This class has no materials yet. Add one to your Library to make a guide."));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(hook.result.current.busy).toBe(false);
  });

  it("says so when nothing is suggested for the exam", async () => {
    mocks.options.mockResolvedValue({ ...OPTIONS, scopes: OPTIONS.scopes.map(s => ({ ...s, suggested_material_ids: [] })) });
    const hook = await started();
    act(() => hook.result.current.start());
    await waitFor(() => expect(hook.result.current.error).toContain("Nothing in this class is suggested for Midterm 2 yet."));
  });

  it("a refused create (too many requests) shows the reason, and Start can be pressed again", async () => {
    mocks.create.mockRejectedValueOnce(new ApiError(JSON.stringify({ detail: "Too many guides this hour. Try again in 30 minutes." }), 429));
    const hook = await started();
    act(() => hook.result.current.start());
    await waitFor(() => expect(hook.result.current.error).toBe("Too many guides this hour. Try again in 30 minutes."));
    expect(onNavigate).not.toHaveBeenCalled();
    act(() => hook.result.current.start());
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/study/guide/g-new"));
    expect(hook.result.current.error).toBeNull();
  });
});

describe("Study guide options (More options)", () => {
  const onClose = vi.fn();
  const onSave = vi.fn();
  const open = (settings: GuideSettings = guideDefaults(), isOpen = true, c: ToolContext = ctx()) =>
    render(<GuideSetupDialog open={isOpen} onClose={onClose} ctx={c} settings={settings} onSave={onSave} />);
  const ticked = (id: string) => screen.getByTestId(`guide-new-material-${id}`).getAttribute("aria-checked");

  beforeEach(() => { onClose.mockReset(); onSave.mockReset(); });

  it("is nothing while closed, and reads nothing", () => {
    open(guideDefaults(), false);
    expect(screen.queryByTestId("study-setup-guide")).toBeNull();
    expect(mocks.options).not.toHaveBeenCalled();
  });

  it("opens on the hub's exam, with no class, scope, goal or depth", async () => {
    open();
    expect(screen.getByTestId("study-setup-guide")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Study guide options" })).toBeTruthy();
    await screen.findByTestId("guide-new-material-d1");
    expect(screen.getByTestId("guide-new-for")).toHaveTextContent("For Midterm 2, as picked on the Study page");
    expect(screen.queryByTestId("guide-new-class")).toBeNull();
    expect(screen.queryByTestId("guide-new-scope-option-exam:e1")).toBeNull();
    expect(screen.queryByTestId("guide-new-goal-practice")).toBeNull();
    expect(screen.queryByTestId("guide-new-depth-cram")).toBeNull();
    expect(mocks.options).toHaveBeenCalledWith("u1", "c1", null);
  });

  it("with no exam picked, is for the whole course", async () => {
    open(guideDefaults(), true, ctx(null));
    await screen.findByTestId("guide-new-material-d1");
    expect(screen.getByTestId("guide-new-for")).toHaveTextContent("For the whole course, as picked on the Study page");
    expect(screen.getByTestId("guide-new-summary")).toHaveTextContent("A guide for the whole course from 3 materials");
  });

  it("the materials: the saved pick, Suggested, All and None, and a row ticked by hand", async () => {
    open({ ...guideDefaults(), materials: { mode: "all" } });
    await screen.findByTestId("guide-new-material-d1");
    const user = userEvent.setup();
    expect(screen.getByTestId("guide-new-materials-count")).toHaveTextContent("3 of 3 selected");
    await user.click(screen.getByTestId("guide-new-materials-suggested"));
    expect([ticked("d1"), ticked("d2"), ticked("d3")]).toEqual(["false", "true", "true"]);
    expect(screen.getByTestId("guide-new-summary")).toHaveTextContent("A guide for Midterm 2 from 2 materials");
    await user.click(screen.getByTestId("guide-new-materials-none"));
    expect(screen.getByTestId("guide-new-materials-count")).toHaveTextContent("0 of 3 selected");
    expect(screen.getByTestId("guide-new-summary")).toHaveTextContent("Pick at least one material to make a guide.");
    expect(screen.getByTestId("guide-new-generate")).toBeDisabled();
    await user.click(screen.getByTestId("guide-new-materials-all"));
    await user.click(screen.getByTestId("guide-new-material-d1"));
    expect(ticked("d1")).toBe("false");
    expect(screen.getByTestId("guide-new-materials-count")).toHaveTextContent("2 of 3 selected");
  });

  it("Save for next time keeps the choices and closes, without generating", async () => {
    open({ goal: "practice", depth: "cram", useHistory: true, materials: { mode: "suggested" } });
    await screen.findByTestId("guide-new-material-d1");
    const user = userEvent.setup();
    await user.click(screen.getByTestId("guide-new-history"));
    await user.click(screen.getByTestId("guide-new-material-d1"));
    await user.click(screen.getByTestId("guide-new-save"));
    expect(onSave).toHaveBeenCalledWith({
      goal: "practice", depth: "cram", useHistory: false,
      materials: { mode: "all" },
    });
    expect(onClose).toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("Generate sends the bar's goal and depth, saves the choices, creates the guide and opens it", async () => {
    open({ goal: "review", depth: "deep", useHistory: true, materials: { mode: "suggested" } });
    await screen.findByTestId("guide-new-material-d1");
    const user = userEvent.setup();
    await user.click(screen.getByTestId("guide-new-history"));
    await user.click(screen.getByTestId("guide-new-generate"));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/study/guide/g-new"));
    expect(onSave).toHaveBeenCalledWith({ goal: "review", depth: "deep", useHistory: false, materials: { mode: "suggested" } });
    expect(mocks.create).toHaveBeenCalledWith("u1", {
      course_id: "c1", semester: null, scope_kind: "exam", scope_id: "e1",
      goal: "review", depth: "deep", material_ids: ["d2", "d3"], use_history: false,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("a refused create says why, and nothing opens", async () => {
    mocks.create.mockRejectedValueOnce(new ApiError(JSON.stringify({ detail: "Too many guides this hour. Try again in 30 minutes." }), 429));
    open();
    await screen.findByTestId("guide-new-material-d1");
    await userEvent.setup().click(screen.getByTestId("guide-new-generate"));
    expect(await screen.findByTestId("guide-new-error")).toHaveTextContent("Too many guides this hour. Try again in 30 minutes.");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByTestId("guide-new-generate")).toBeEnabled();
  });

  it("plans the outline for the choices", async () => {
    open();
    expect(await screen.findByTestId("guide-new-outline-section-0", {}, { timeout: 2000 })).toHaveTextContent("Recursion");
  });

  it("offers the exam's guide, and Continue reading opens it where the student left off", async () => {
    mocks.list.mockResolvedValue({ guides: [guide({ id: "g-mid", scope_id: "e1", new_materials: 2, bars: bars(true, false) })] });
    open();
    const banner = await screen.findByTestId("guide-new-existing");
    expect(banner).toHaveTextContent("Midterm 2 already has a guide");
    expect(banner).toHaveTextContent("Section 2 of 2 · 2 new lectures since it was made");
    await userEvent.setup().click(screen.getByTestId("guide-new-existing-continue"));
    expect(onNavigate).toHaveBeenCalledWith("/study/guide/g-mid?at=next");
    expect(onClose).toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a class whose materials could not be read offers Try again", async () => {
    mocks.options.mockRejectedValueOnce(new Error("down"));
    open();
    const retry = await screen.findByTestId("guide-new-options-retry");
    expect(screen.getByTestId("guide-new-save")).toBeDisabled();
    expect(screen.getByTestId("guide-new-generate")).toBeDisabled();
    await userEvent.setup().click(retry);
    expect(await screen.findByTestId("guide-new-material-d1")).toBeTruthy();
  });

  it("reopens on the settings, not on what the last opening ticked", async () => {
    const view = open();
    await screen.findByTestId("guide-new-material-d1");
    await userEvent.setup().click(screen.getByTestId("guide-new-materials-none"));
    view.rerender(<GuideSetupDialog open={false} onClose={onClose} ctx={ctx()} settings={guideDefaults()} onSave={onSave} />);
    view.rerender(<GuideSetupDialog open onClose={onClose} ctx={ctx()} settings={guideDefaults()} onSave={onSave} />);
    await waitFor(() => expect(screen.getByTestId("guide-new-materials-count")).toHaveTextContent("2 of 3 selected"));
  });

  it("Escape closes it", async () => {
    open();
    await screen.findByTestId("guide-new-material-d1");
    // The modal takes the focus a beat after it opens; Escape is its key.
    await waitFor(() => expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement));
    await userEvent.setup().keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });
});
