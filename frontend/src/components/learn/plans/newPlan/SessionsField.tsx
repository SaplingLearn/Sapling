"use client";
// Step 3, "Sessions": two columns that wrap. The schedule on the left: how
// many (one row, the label beside a small Toggle), then the days they fall on
// (WeekStrip, its hint under it). The options on the right, top-aligned with
// the count: the check-in and practice-exam switches stacked, a hairline
// between them, no box (owner, 2026-12-06). Where the column is too narrow
// for both, the options wrap under the schedule. There is no "how long": a
// session's length is the backend's estimate, shown in "Your plan". For a
// target due today the count and the days give way to one line (`oneDay`):
// the plan is one session, today, with no practice exam.
import React, { useId } from "react";
import { Switch, Toggle } from "@/components/ui";
import type { PlanOptions } from "@/lib/plans/types";
import { PlanField } from "./bits";
import { WeekStrip } from "./WeekStrip";

function CountRow({ values, value, onChange }: { values: readonly number[]; value: number; onChange: (n: number) => void }) {
  const labelId = useId();
  const options = values.map((n) => ({ value: String(n), label: String(n) }));
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1.5">
      <span className="label-micro" id={labelId}>How many</span>
      <Toggle size="sm" options={options} value={String(value)} onChange={(v) => onChange(Number(v))} testid="new-plan-count" labelledBy={labelId} />
    </div>
  );
}

function SwitchRow({ title, sub, checked, testid, onChange }: {
  title: string; sub: string; checked: boolean; testid: string; onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className="mt-px shrink-0"><Switch checked={checked} onChange={onChange} label={title} testid={testid} /></span>
      <div className="min-w-0">
        <b className="block text-md font-semibold text-text">{title}</b>
        <span className="text-sm leading-normal text-text-muted">{sub}</span>
      </div>
    </div>
  );
}

export type StripProps = React.ComponentProps<typeof WeekStrip>;

export function SessionsField({ options, count, oneDay = null, checkIn, practice, strip, onCount, onCheckIn, onPractice }: {
  options: Pick<PlanOptions, "session_counts">;
  count: number;
  /** Said in place of the count and the days when only today is left. */
  oneDay?: string | null;
  checkIn: boolean;
  practice: boolean;
  strip: StripProps;
  onCount: (n: number) => void;
  onCheckIn: (on: boolean) => void;
  onPractice: (on: boolean) => void;
}) {
  return (
    <PlanField step={3} label="Sessions">
      <div data-testid="new-plan-sessions-row" className="flex flex-wrap items-start gap-x-12 gap-y-6">
        <div className="flex min-w-0 flex-none flex-col gap-4">
          {oneDay ? <p data-testid="new-plan-one-day" className="m-0 max-w-96 text-sm text-text-muted">{oneDay}</p> : (
            <>
              <CountRow values={options.session_counts} value={count} onChange={onCount} />
              <WeekStrip {...strip} />
            </>
          )}
        </div>
        <div data-testid="new-plan-switches" className="flex min-w-64 flex-1 basis-72 flex-col divide-y divide-border">
          <SwitchRow title="Start with a check-in" sub="Quick questions, so session 1 starts where you are."
            checked={checkIn} testid="new-plan-checkin" onChange={onCheckIn} />
          {!oneDay && (
            <SwitchRow title="End with a practice exam" sub="The last session mixes your weakest concepts."
              checked={practice} testid="new-plan-practice" onChange={onPractice} />
          )}
        </div>
      </div>
    </PlanField>
  );
}
