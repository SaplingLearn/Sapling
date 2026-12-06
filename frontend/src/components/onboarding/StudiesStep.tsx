"use client";

/**
 * The studies screen: the student's year, and their major and minor if they
 * have them. Only the year is needed to move on: a first-year may not have
 * declared, and plenty of students have no minor. Three fields that look and
 * work alike; a second major or minor is a link away.
 */
import React, { useRef, useState } from "react";
import { CustomSelect } from "@/components/CustomSelect";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { YEARS } from "./flow";
import { ProgramSelect } from "./ProgramSelect";
import { GROUP_LABEL, Screen, ScreenBody, ScreenHead } from "./ScreenHead";
import { BU_MAJORS, BU_MINORS, MAX_PROGRAMS, withSlot } from "./studies";

const YEAR_OPTIONS = YEARS.map(([value, label]) => ({
  value: value as string, label, testId: `onboarding-year-${value}`,
}));
/** The year dropdown at the size of this flow's text fields. */
const YEAR_TRIGGER: React.CSSProperties = { padding: "calc(var(--spacing) * 2.5) calc(var(--spacing) * 3)", fontSize: "var(--fs-base)" };
/** One labelled field (or pair of them) on the screen. */
const FIELD = "flex w-full flex-col gap-2";

/**
 * The majors, or the minors: one field, and a second under it once the
 * student asks for one. `slots` is the draft's list, an entry a field ("" for
 * one left empty: studies.ts withSlot).
 */
function Programs({ label, noun, plural, list, slots, onChange, testid }: {
  /** "Major". */
  label: string;
  noun: string;
  plural: string;
  list: readonly string[];
  slots: string[];
  onChange: (slots: string[]) => void;
  /** The first field's; the second is `${testid}-2`, its remove `${testid}-2-remove`, the link `${testid}-add`. */
  testid: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  // The second field was asked for on this visit: it takes focus as it appears.
  const [asked, setAsked] = useState(false);
  const first = slots[0] ?? "";
  const second = slots[1] ?? "";
  const hasSecond = slots.length >= MAX_PROGRAMS;

  const removeSecond = () => {
    onChange([first]);
    setAsked(false);
    // The button that had focus is gone: the first field takes it.
    wrapRef.current?.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.focus();
  };

  return (
    <div ref={wrapRef} className={FIELD}>
      <div className={GROUP_LABEL}>
        {label} <span className="font-normal text-text-muted">(optional)</span>
      </div>
      <ProgramSelect
        className="w-full"
        testid={testid}
        label={`${label} (optional)`}
        placeholder={`Select your ${noun}`}
        plural={plural}
        list={list}
        value={first}
        taken={[second]}
        onChange={v => onChange(withSlot(slots, 0, v))}
      />
      {hasSecond ? (
        <div className="flex w-full items-center gap-1.5">
          <ProgramSelect
            className="flex-1"
            testid={`${testid}-2`}
            label={`Second ${noun} (optional)`}
            placeholder={`Select a second ${noun}`}
            plural={plural}
            list={list}
            value={second}
            taken={[first]}
            onChange={v => onChange(withSlot(slots, 1, v))}
            autoFocus={asked}
          />
          <button
            type="button"
            data-testid={`${testid}-2-remove`}
            className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-text-muted hover:bg-bg-subtle hover:text-text"
            aria-label={`Remove the second ${noun}`}
            onClick={removeSecond}
          >
            <Icon name="x" size={11} />
          </button>
        </div>
      ) : (
        <Button
          variant="link"
          data-testid={`${testid}-add`}
          className="self-start text-md [text-shadow:var(--ob-halo)]"
          onClick={() => { setAsked(true); onChange(withSlot(slots, 1, "")); }}
        >
          Add another {noun}
        </Button>
      )}
    </div>
  );
}

export function StudiesStep({ year, majors, minors, onYear, onMajors, onMinors }: {
  year: string;
  /** A field each, "" for one left empty (studies.ts withSlot). */
  majors: string[];
  minors: string[];
  onYear: (v: string) => void;
  onMajors: (v: string[]) => void;
  onMinors: (v: string[]) => void;
}) {
  return (
    <Screen roomy>
      <ScreenHead
        title="What are you studying?"
        sub="Pick your year, and your major and minor if you have them."
      />
      <ScreenBody className="max-w-115 gap-4.5">
        <div className={FIELD}>
          <div className={GROUP_LABEL}>Your year</div>
          <CustomSelect
            className="w-full"
            testId="onboarding-year"
            ariaLabel="Your year"
            placeholder="Select your year"
            options={YEAR_OPTIONS}
            value={year}
            onChange={onYear}
            triggerStyle={YEAR_TRIGGER}
          />
        </div>
        <Programs
          label="Major" noun="major" plural="majors" list={BU_MAJORS}
          slots={majors} onChange={onMajors} testid="onboarding-major"
        />
        <Programs
          label="Minor" noun="minor" plural="minors" list={BU_MINORS}
          slots={minors} onChange={onMinors} testid="onboarding-minor"
        />
        {/* True of all three: the profile shows the year beside the name and
            the majors and minors as "Fields of study" (ProfileView.tsx), to
            whoever may see the profile. */}
        <p
          className="m-0 text-center text-base leading-normal text-text-muted [text-shadow:var(--ob-halo)]"
          data-testid="onboarding-studies-note"
        >
          Your year, major and minor show on your profile.
        </p>
      </ScreenBody>
    </Screen>
  );
}
