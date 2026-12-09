"use client";
import React from "react";
import type { GradedAssignment, GradeCategory } from "@/lib/types";
import {
  clampEarned,
  dueSuffix,
  fractionToPercentText,
  parseCurvePercent,
  parseFinite,
  resolveSliderRow,
  type HypotheticalScore,
  type SliderRowValues,
} from "./predictorRow";
import { Button, Toggle } from "@/components/ui";

interface Props {
  ungradedAssignments: GradedAssignment[];
  categories: GradeCategory[];
  hypotheticals: Map<string, HypotheticalScore>;
  onHypotheticalChange: (id: string, score: HypotheticalScore) => void;
  onReset: () => void;
  isCurved: boolean;
  predictorCurveEnabled: boolean;
  onTogglePredictorCurve: () => void;
}

/**
 * "Predict your grade": a section of the course page, always open. Each
 * ungraded assignment gets a slider; the first score tried makes a prediction
 * (the masthead's Predicted grade, the dashed composition bar), and Reset
 * clears them. Nothing here is saved.
 */
export function GradePredictorPanel({
  ungradedAssignments,
  categories,
  hypotheticals,
  onHypotheticalChange,
  onReset,
  isCurved,
  predictorCurveEnabled,
  onTogglePredictorCurve,
}: Props) {
  const catMap = React.useMemo(
    () => new Map<string | null, string>(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const allHaveTotal =
    ungradedAssignments.length > 0 &&
    ungradedAssignments.every(
      (a) =>
        (a.points_possible !== null && (a.points_possible as number) > 0) ||
        (hypotheticals.get(a.id)?.possible ?? 0) > 0,
    );
  const count = ungradedAssignments.length;

  return (
    <section className="mb-11" data-testid="gradebook-predictor">
      <div className="flex items-baseline justify-between gap-4 flex-wrap pb-3 border-b border-b-border">
        <div className="flex items-baseline gap-4 min-w-0 flex-wrap">
          <span className="mono text-sm text-text-muted font-semibold">Predict your grade</span>
          <span className="text-sm text-text-dim">
            {count === 0
              ? "Add an assignment without a score to try one here."
              : allHaveTotal
                ? `Try scores for ${count} ungraded assignment${count !== 1 ? "s" : ""}. Nothing is saved.`
                : "Set each assignment's total to predict your grade."}
          </span>
        </div>
        {count > 0 && (isCurved || hypotheticals.size > 0) && (
          <div className="flex items-center gap-4">
            {isCurved && (
              <Toggle
                size="sm"
                testid="gradebook-predictor-curve"
                options={[{ value: "raw", label: "Raw" }, { value: "curved", label: "Curved" }]}
                value={predictorCurveEnabled ? "curved" : "raw"}
                onChange={(mode) => { if ((mode === "curved") !== predictorCurveEnabled) onTogglePredictorCurve(); }}
              />
            )}
            {hypotheticals.size > 0 && (
              <Button variant="link" className="text-sm" onClick={onReset}>
                Reset
              </Button>
            )}
          </div>
        )}
      </div>

      {count > 0 && (
        <div className="flex flex-col gap-0.5">
          {ungradedAssignments.map((a) => (
            <AssignmentSliderRow
              key={a.id}
              assignment={a}
              categoryName={catMap.get(a.category_id) ?? "Uncategorized"}
              hyp={hypotheticals.get(a.id) ?? null}
              isCurved={predictorCurveEnabled}
              onChange={(score) => onHypotheticalChange(a.id, score)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

type EmitScore = (patch: Partial<HypotheticalScore>) => void;

function AssignmentSliderRow({
  assignment,
  categoryName,
  hyp,
  isCurved,
  onChange,
}: {
  assignment: GradedAssignment;
  categoryName: string;
  hyp: HypotheticalScore | null;
  isCurved: boolean;
  onChange: (score: HypotheticalScore) => void;
}) {
  // Predictor override takes priority; falls back to stored assignment class stats
  const row = resolveSliderRow(assignment, hyp);
  const { earned, possible, curveClassMean, curveClassSd } = row;

  const emit: EmitScore = (patch) =>
    onChange({ earned, possible, curveClassMean, curveClassSd, ...patch });

  const handleEarnedChange = (val: number) => {
    emit({ earned: clampEarned(val, possible) });
  };

  const handlePossibleChange = (val: number) => {
    if (val <= 0) return;
    emit({ possible: val, earned: Math.min(earned, val) });
  };

  // The row's slots are filled by plain render functions (called, never
  // mounted as components) so the element tree is exactly the inline one.
  return (
    <div
      className="grid grid-cols-[minmax(0,_1fr)_minmax(160px,_220px)_auto] gap-3 items-center py-2.5 px-0 border-b border-b-border"
    >
      {renderRowMeta(assignment, categoryName, row)}
      {renderEarnedSlider(row, handleEarnedChange)}
      {renderScoreInputs(assignment, hyp, row, handleEarnedChange, handlePossibleChange)}
      {/* Inline class stats — shown when curved mode is on; overrides stored assignment stats */}
      {isCurved && renderCurveStats(assignment, hyp, row, emit)}
    </div>
  );
}

/** Name + meta column. */
function renderRowMeta(assignment: GradedAssignment, categoryName: string, row: SliderRowValues) {
  return (
    <div className="min-w-0">
      <div
        className="font-serif text-md font-medium text-text overflow-hidden text-ellipsis whitespace-nowrap"
      >
        {assignment.title}
      </div>
      <div
        className="mono text-xs text-text-dim mt-0.5"
      >
        {categoryName}
        {dueSuffix(assignment.due_date)}
      </div>
      {!row.hasTotal && (
        <div
          className="mono text-xs text-err mt-[3px] font-medium"
        >
          ⚠ No Total Score
        </div>
      )}
    </div>
  );
}

/** Slider column. */
function renderEarnedSlider(row: SliderRowValues, onEarned: (val: number) => void) {
  return (
    <div className="flex flex-col gap-[3px]">
      <input
        type="range"
        min={0}
        max={row.sliderMax}
        step="any"
        value={row.earned}
        onChange={(e) => onEarned(Number(e.target.value))}
        className="w-full accent-accent"
      />
      <div
        className="mono flex justify-between text-[9px] text-text-muted"
      >
        <span>0</span>
        <span>{row.hasTotal ? `${row.possible} pts` : "— pts"}</span>
      </div>
    </div>
  );
}

/** Earned / Total inputs column. */
function renderScoreInputs(
  assignment: GradedAssignment,
  hyp: HypotheticalScore | null,
  row: SliderRowValues,
  onEarned: (val: number) => void,
  onPossible: (val: number) => void,
) {
  return (
    <div className="flex items-center gap-1 whitespace-nowrap">
      <input
        type="number"
        value={row.earned}
        min={0}
        step="any"
        onChange={(e) => { const v = parseFinite(e.target.value); if (v !== null) onEarned(v); }}
        className="w-13 py-1 px-1.5 border border-border rounded-sm text-right text-md font-sans"
      />
      <span className="text-text-muted text-sm">/</span>
      {row.hasSetTotal ? (
        <span
          className="mono text-md text-text-muted min-w-8"
        >
          {assignment.points_possible}
        </span>
      ) : (
        <input
          type="number"
          value={hyp?.possible ?? ""}
          min={1}
          step="any"
          placeholder="—"
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v > 0) onPossible(v);
          }}
          className="w-11.5 py-1 px-1.5 border border-dashed border-border rounded-sm text-right text-sm font-sans bg-bg"
        />
      )}
    </div>
  );
}

/** Bell-curve class-stat row (full grid width). */
function renderCurveStats(
  assignment: GradedAssignment,
  hyp: HypotheticalScore | null,
  row: SliderRowValues,
  emit: EmitScore,
) {
  return (
    <div
      className="[grid-column:1_/_-1] flex gap-2 items-center mt-1.5 pt-1.5 [border-top:1px_dashed_var(--border)]"
    >
      <span className="mono text-2xs text-text-muted whitespace-nowrap">
        Bell Curve:
      </span>
      {renderCurveField("Class Avg", assignment.curve_class_mean, hyp?.curveClassMean, (v) => emit({ curveClassMean: v }))}
      {renderCurveField("SD", assignment.curve_class_sd, hyp?.curveClassSd, (v) => emit({ curveClassSd: v }))}
      {(row.curveClassMean !== null || row.curveClassSd !== null) && (
        <span className="mono text-2xs text-accent ml-0.5">
          ✓ Curve Active
        </span>
      )}
    </div>
  );
}

/** One class-stat percent input: stored stat as placeholder, override as value. */
function renderCurveField(
  label: string,
  stored: number | null,
  override: number | null | undefined,
  onValue: (v: number | null) => void,
) {
  return (
    <label className="flex items-center gap-1 text-xs">
      <span className="text-text-dim">{label}</span>
      <input
        type="number"
        min={0}
        max={100}
        step="any"
        placeholder={fractionToPercentText(stored, "—")}
        value={fractionToPercentText(override, "")}
        onChange={(e) => {
          const v = parseCurvePercent(e.target.value);
          if (v !== undefined) onValue(v);
        }}
        className="w-11 py-0.5 px-1 border border-accent-border rounded-xs text-right text-xs font-sans bg-accent-soft"
      />
      <span className="text-text-muted">%</span>
    </label>
  );
}
