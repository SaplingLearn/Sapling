// @vitest-environment jsdom
/**
 * The plan as a turn in the conversation (design: Chat.dc.html "Plan
 * proposed"): the placing line, the plan's artifact card, Start this plan ·
 * Set goal. Words and structure, not pixels (jsdom has no layout).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoopDiagnosis, LoopDiagnosisSkill, LoopPlanConcept } from "@/lib/api";
import { PLAN_V2_COPY, PlanV2, nameList, planIntro, startingRows } from "./PlanV2";

afterEach(cleanup);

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

  it("the placing line, in the design's words", () => {
    expect(planIntro(startingRows(DIAGNOSIS, STARTING, PLAN, names))).toBe(
      "Thanks, that's enough to place you. Stacks looks solid, Hash tables is the gap and Collision resolution is new.",
    );
    expect(planIntro([])).toBeNull();
    expect(nameList(["A", "B", "C"])).toBe("A, B and C");
  });
});

describe("the turn", () => {
  it("the line, the plan's card, then Start this plan · Change goal", () => {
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
