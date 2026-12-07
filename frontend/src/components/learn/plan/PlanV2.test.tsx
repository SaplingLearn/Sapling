// @vitest-environment jsdom
/**
 * The plan as a turn in the conversation (design: Chat.dc.html "Plan
 * proposed"): the placing line, the plan's artifact card, Start this plan ·
 * Set goal. Words and structure, not pixels (jsdom has no layout).
 */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoopDiagnosis, LoopDiagnosisSkill, LoopPlanConcept } from "@/lib/api";
import { PLAN_V2_COPY, PlanV2, nameList, planIntro, startingRows } from "./PlanV2";
import { PanelResizer } from "../tutor/PanelResizer";
import { PANEL_STEP, PANEL_W } from "../tutor/panelWidth";

afterEach(() => {
  cleanup();
});

const names = new Map([["st", "Stacks"], ["ht", "Hash tables"], ["cr", "Collision resolution"], ["q", "Queues"]]);
const skill = (node_id: string, observations: number): LoopDiagnosisSkill => ({
  node_id, status: observations ? "bracketed" : "untested", floor_difficulty: null, ceiling_difficulty: null,
  independent_correct: 0, independent_incorrect: 0, independent_observations: observations, observations,
  tested_difficulties: [], available_difficulties: [], contradictory_difficulties: [],
});
// The board's session, as the server sends it: the diagnosis lists by node id.
const DIAGNOSIS: LoopDiagnosis = { status: "bracketed", stop_reason: null, skills: [skill("cr", 0), skill("ht", 2), skill("st", 2)] };
const STARTING = [{ node_id: "ht", p_known: 0.14 }, { node_id: "st", p_known: 0.44 }];
const concept = (node_id: string, kind: string, p_known = 0.1): LoopPlanConcept =>
  ({ node_id, concept_name: names.get(node_id) ?? "", kind, p_known });
const PLAN = [concept("st", "review", 0.44), concept("ht", "new", 0.14), concept("cr", "new"), concept("q", "sibling")];

function renderPlan(props: Partial<React.ComponentProps<typeof PlanV2>> = {}) {
  const onApprove = vi.fn();
  const open = vi.fn();
  render(
    <PlanV2 diagnosis={DIAGNOSIS} names={names} plan={PLAN} starting={STARTING} busy={false} artifact={<div data-testid="plan-card" />}
      loadFailed={false} onApprove={onApprove} onRetry={() => {}} goal={{ has: true, disabled: false, open }} goalRef={() => {}} {...props} />,
  );
  return { onApprove, open };
}

describe("what the plan says", () => {
  it("where you're starting: the check-in's concepts in plan order; one it never reached is new, never the prior", () => {
    const rows = startingRows(DIAGNOSIS, STARTING, PLAN, names);
    expect(rows.map((r) => [r.name, r.level])).toEqual([["Stacks", "develop"], ["Hash tables", "novice"], ["Collision resolution", "not_started"]]);
    expect(rows[2].p).toBeNull();
    expect(startingRows(null, STARTING, PLAN, names)).toEqual([]);
  });

  it("leaves out a check-in concept nothing names, never 'A concept'", () => {
    const skill = { ...DIAGNOSIS.skills[0], node_id: "gone" };
    const rows = startingRows({ ...DIAGNOSIS, skills: [...DIAGNOSIS.skills, skill] }, STARTING, PLAN, names);
    expect(rows.map((r) => r.id)).not.toContain("gone");
    expect(rows.map((r) => r.name)).not.toContain("A concept");
  });

  it("the placing line, in the design's words", () => {
    expect(planIntro(startingRows(DIAGNOSIS, STARTING, PLAN, names))).toBe(
      "Thanks, that's enough to place you. Stacks looks solid, Hash tables is the gap and Collision resolution is new.",
    );
    expect(planIntro([])).toBeNull();
    expect(nameList(["A", "B", "C"])).toBe("A, B and C");
  });
});

describe("the turn", () => {
  it("the line, the plan's card, then Start this plan · Change the plan", () => {
    const { onApprove, open } = renderPlan();
    expect(screen.getByTestId("loop-plan-intro").textContent).toContain(PLAN_V2_COPY.today);
    expect(screen.getByTestId("plan-card")).toBeTruthy();
    fireEvent.click(screen.getByTestId("loop-plan-approve"));
    expect(onApprove).toHaveBeenCalled();
    expect(screen.getByTestId("loop-set-goal").textContent).toBe(PLAN_V2_COPY.changeGoal);
    fireEvent.click(screen.getByTestId("loop-set-goal"));
    expect(open).toHaveBeenCalled();
  });

  it("no goal yet: Set goal; loading and failed keep their own line and no card", () => {
    renderPlan({ goal: { has: false, disabled: false, open: vi.fn() } });
    expect(screen.getByTestId("loop-set-goal").textContent).toBe(PLAN_V2_COPY.setGoal);
    cleanup();
    renderPlan({ plan: null });
    expect(screen.getByTestId("loop-plan-intro").textContent?.trim()).toBe(PLAN_V2_COPY.building);
    expect(screen.queryByTestId("plan-card")).toBeNull();
    expect(screen.queryByTestId("loop-plan-approve")).toBeNull();
    cleanup();
    renderPlan({ plan: null, loadFailed: true });
    expect(screen.getByTestId("loop-plan-intro").textContent?.trim()).toBe(PLAN_V2_COPY.failed);
    expect(screen.getByTestId("loop-plan-retry")).toBeTruthy();
  });
});

describe("the plan's first line taking focus", () => {
  const plan = (props: Partial<React.ComponentProps<typeof PlanV2>> = {}) => (
    <PlanV2 diagnosis={DIAGNOSIS} names={names} plan={PLAN} starting={STARTING} busy={false} loadFailed={false}
      onApprove={() => {}} onRetry={() => {}} goal={{ has: true, disabled: false, open: () => {} }} goalRef={() => {}} {...props} />
  );
  /** A session's screen: the artifacts panel's resize handle beside the conversation the plan arrives in. */
  function Screen({ shown, composer = false }: { shown: boolean; composer?: boolean }) {
    const [w, setW] = useState(PANEL_W);
    return (
      <>
        <PanelResizer width={w} max={Number.POSITIVE_INFINITY} onResize={setW} onReset={() => setW(PANEL_W)} />
        <div data-conversation>
          {shown && plan()}
          {composer && <textarea data-testid="tutor-input" aria-label="Message" />}
        </div>
      </>
    );
  }
  const press = () => fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });

  it("leaves the keys on a resize handle when the session lands mid-resize (every press counts)", () => {
    const { rerender } = render(<Screen shown={false} />);
    const handle = screen.getByTestId("tutor-panel-resize");
    handle.focus();
    press();
    // the session's plan arrives between two presses
    rerender(<Screen shown />);
    for (let i = 0; i < 5; i++) press();
    expect(handle).toHaveFocus();
    expect(handle).toHaveAttribute("aria-valuenow", String(PANEL_W + 6 * PANEL_STEP));
  });

  it("still takes focus from the page, or from the conversation it replaces (the check-in's composer)", () => {
    const { rerender } = render(<Screen shown={false} />);
    rerender(<Screen shown />);
    expect(screen.getByTestId("loop-plan-intro")).toHaveFocus();
    cleanup();
    const again = render(<Screen shown={false} composer />);
    screen.getByTestId("tutor-input").focus();
    again.rerender(<Screen shown composer />);
    expect(screen.getByTestId("loop-plan-intro")).toHaveFocus();
  });
});
