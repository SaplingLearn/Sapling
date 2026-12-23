"use client";

/**
 * Onboarding's screens, one component each (the flow itself is
 * screens/Onboarding.tsx). The courses and legal screens live in
 * CourseStep.tsx and LegalStep.tsx.
 */
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Chip, fieldClass } from "@/components/ui";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { CakeArt, FEATURES, TourArt } from "./illustrations";
import { BirthdayField } from "./BirthdayField";
import type { Dob } from "./birthdayCalendar";
import { CONNECTIONS, type ConnChoices, type ConnKey, type Connection } from "./flow";
import { PANEL, Screen, ScreenBody, ScreenHead } from "./ScreenHead";
import { SCHOOL_NAME_MAX } from "./customCourses";
import type { School } from "./draft";

/** Where the legal contact sends a request about an under-13 account. */
const CONTACT_EMAIL = "careers@saplinglearn.com";

/** The app's text field, a step larger for a screen that asks one thing. */
const NAME_FIELD = cn(fieldClass, "px-3 py-2.5 text-base placeholder:text-text-muted");
/** A name field under its label; first and last name share a row. */
const NAME_LABEL = "flex min-w-0 flex-1 flex-col gap-1.5 text-left text-sm font-medium text-text-dim";
/** The figure on the name screen. Its body is the left 145 of the drawing's
 * 212 units, the raised arm the rest: the shift (29.5 / 212 of the width)
 * centres the body over the fields. */
const NAME_FIGURE = "block h-30 w-auto translate-x-[13.9%]";
/** A quiet line under a control. */
const NOTE = "m-0 text-center text-base leading-normal text-text-muted [text-shadow:var(--ob-halo)]";
/** A panel that explains something and offers a way on. */
const EXPLAIN = cn(PANEL, "flex max-w-115 flex-col gap-2.5 px-6 py-5.5 text-center");
const EXPLAIN_TITLE = "h-sans m-0 text-xl text-text";
const EXPLAIN_BODY = "m-0 text-base leading-relaxed text-text-dim";

export function NameScreen({ name, lastName, onName, onLastName }: {
  name: string;
  lastName: string;
  onName: (v: string) => void;
  onLastName: (v: string) => void;
}) {
  return (
    <Screen roomy>
      <ScreenHead title="First, what should I call you?" />
      <ScreenBody className="gap-3">
        <img src="/art/onboarding/name-character.svg" alt="" className={NAME_FIGURE} />
        <div className="mt-3 flex w-full max-w-105 gap-3">
          <label className={NAME_LABEL}>
            First name
            <input
              data-testid="onboarding-name"
              className={NAME_FIELD}
              value={name}
              onChange={e => onName(e.target.value)}
              placeholder="First name"
              autoComplete="given-name"
              maxLength={80}
            />
          </label>
          <label className={NAME_LABEL}>
            <span>Last name <span className="font-normal text-text-muted">(optional)</span></span>
            <input
              data-testid="onboarding-last-name"
              className={NAME_FIELD}
              value={lastName}
              onChange={e => onLastName(e.target.value)}
              placeholder="Last name"
              autoComplete="family-name"
              maxLength={80}
            />
          </label>
        </div>
      </ScreenBody>
    </Screen>
  );
}

export type { Dob } from "./birthdayCalendar";

/**
 * Why the birthday is asked for, and where it goes. Each claim is the code's
 * own, so a change to any of these changes this line with it: the Terms set
 * the age of 13 (lib/legal/documents.ts, Terms 1 and Privacy 7); an under-18
 * account is saved with a private profile (backend routes/onboarding.py, step
 * 4); the date is read in the browser (age.ts) and kept only in this
 * browser's draft (lib/onboardingDraft.ts); and the save sends `under_18`,
 * never the date (profile.ts saveProfile).
 */
function WhyBirthday({ id }: { id: string }) {
  return (
    <p id={id} className={cn(NOTE, "max-w-108 text-pretty")} data-testid="onboarding-dob-why">
      Sapling is for students 13 and up, and under-18s start with a private profile, so we check
      your age. Your birthday stays in this browser: all we receive is whether you&apos;re under
      18.{" "}
      <a
        className="whitespace-nowrap text-accent underline underline-offset-2"
        href="/privacy"
        target="_blank"
        rel="noopener noreferrer"
        data-testid="onboarding-dob-privacy"
      >
        Privacy Policy<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </p>
  );
}

/**
 * Shown instead of the date field once the student confirms they are under
 * 13 (and, for that account, for a day after: components/onboarding/age.ts). It
 * says what is true: signing in made an account, nothing from this flow was
 * kept, and how to have the account removed.
 */
function AgeBlocked({ onSignOut }: { onSignOut: () => void }) {
  const titleRef = useRef<HTMLParagraphElement>(null);
  // The date field this replaces had focus; hand it to the explanation.
  useLayoutEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <div className={EXPLAIN} data-testid="onboarding-blocked">
      <p ref={titleRef} tabIndex={-1} data-focus-quiet="" className={EXPLAIN_TITLE} data-testid="onboarding-blocked-title">
        Sapling is for students 13 and up.
      </p>
      <p className={EXPLAIN_BODY}>
        Signing in with Google created a Sapling account with your name and email address, but it
        can&apos;t be used until you&apos;re 13. We haven&apos;t kept your birthday or anything else you
        entered here.
      </p>
      <p className={EXPLAIN_BODY}>
        To have the account deleted, email{" "}
        <a className="text-accent underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
      <Button data-testid="onboarding-blocked-sign-out" className="mt-1 self-center" onClick={onSignOut}>
        Sign out
      </Button>
    </div>
  );
}

/**
 * Shown when the date picked makes the student under 13, before anything is
 * blocked: a slipped year (2015 for 2005) is put right here, and only a
 * confirmed answer blocks the account.
 */
function ConfirmUnder13({ onConfirm, onChange }: { onConfirm: () => void; onChange: () => void }) {
  const titleRef = useRef<HTMLParagraphElement>(null);
  // The calendar that set this off had focus; hand it to the question.
  useLayoutEffect(() => {
    titleRef.current?.focus();
  }, []);
  return (
    <div className={EXPLAIN} data-testid="onboarding-under13-confirm">
      <p ref={titleRef} tabIndex={-1} data-focus-quiet="" className={EXPLAIN_TITLE} data-testid="onboarding-under13-confirm-title">
        That birthday makes you under 13. Is it right?
      </p>
      <p className={EXPLAIN_BODY}>Sapling is for students 13 and up.</p>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2.5">
        <Button data-testid="onboarding-under13-change" variant="primary" onClick={onChange}>
          No, change it
        </Button>
        <Button data-testid="onboarding-under13-yes" onClick={onConfirm}>
          Yes, it&apos;s right
        </Button>
      </div>
    </div>
  );
}

export function BirthdayScreen({ dob, blocked, confirming, minor, onDob, onConfirmUnder13, onChangeBirthday, onSignOut }: {
  dob: Dob;
  blocked: boolean;
  /** A birthday under 13 was picked and is waiting for the student to confirm it. */
  confirming: boolean;
  minor: boolean;
  onDob: (dob: Dob) => void;
  onConfirmUnder13: () => void;
  onChangeBirthday: () => void;
  onSignOut: () => void;
}) {
  const whyId = useId();
  // The year of the date last picked. "No, change it" clears it from the
  // date, and the calendar reopens on that month of that year to put right.
  const [pickedYear, setPickedYear] = useState("");
  // "No, change it" removes itself: hand focus to the field it emptied.
  const fieldsRef = useRef<HTMLDivElement>(null);
  const wasConfirming = useRef(confirming);
  useLayoutEffect(() => {
    if (wasConfirming.current && !confirming && !blocked) {
      fieldsRef.current?.querySelector<HTMLElement>('[data-testid="onboarding-dob"]')?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming, blocked]);
  return (
    <Screen roomy>
      <ScreenHead title="When's your birthday?" />
      {/* One group: the cake, the date, why it is asked. Spaced by margins,
          so the under-18 note's empty holder adds no gap of its own. */}
      <ScreenBody className="gap-0">
        <CakeArt />
        {blocked ? (
          <div className="mt-5"><AgeBlocked onSignOut={onSignOut} /></div>
        ) : confirming ? (
          <div className="mt-5"><ConfirmUnder13 onConfirm={onConfirmUnder13} onChange={onChangeBirthday} /></div>
        ) : (
          <div className="mt-4 flex w-full flex-col items-center gap-4" ref={fieldsRef}>
            <BirthdayField
              dob={dob}
              yearHint={pickedYear}
              describedBy={whyId}
              onDob={picked => {
                setPickedYear(picked.y);
                onDob(picked);
              }}
            />
            <WhyBirthday id={whyId} />
          </div>
        )}
        {/* On the page before it is filled, so the note is read out when it appears. */}
        <div aria-live="polite">
          {minor && !blocked && (
            <p
              className="mx-0 mt-4 mb-0 max-w-110 rounded-md border border-border bg-bg-subtle px-4 py-3 text-center text-base leading-normal text-text-dim"
              data-testid="onboarding-minor-note"
            >
              Since you&apos;re under 18, your profile starts private and sharing with your class starts
              off. You can change both later.
            </p>
          )}
        </div>
      </ScreenBody>
    </Screen>
  );
}

/** A school's tile: its logo over its name. */
const SCHOOL_TILE = cn(
  PANEL,
  "flex w-full max-w-50 flex-col items-center gap-2.5 px-3 pt-3.5 pb-4 text-base leading-tight",
);
const SCHOOL_LOGO = "flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-md";

export function SchoolScreen({ school, schoolName, onSchool, onSchoolName }: {
  school: School;
  schoolName: string;
  onSchool: (v: "bu" | "other") => void;
  onSchoolName: (v: string) => void;
}) {
  const fieldId = useId();
  const noteId = useId();
  const fieldRef = useRef<HTMLInputElement>(null);
  // Set by a press of "My school isn't listed" (not by a resumed draft), so
  // the field it reveals takes focus.
  const [revealed, setRevealed] = useState(0);
  useEffect(() => {
    if (revealed) fieldRef.current?.focus();
  }, [revealed]);
  const other = school === "other";
  return (
    <Screen>
      <ScreenHead title="Where do you study?" sub="Tap your school's logo, or tell us its name." />
      <ScreenBody className="gap-4.5">
        <button
          type="button"
          data-testid="onboarding-school-bu"
          className={cn(
            SCHOOL_TILE,
            "cursor-pointer font-semibold text-text [transition:border-color_var(--dur-fast)_var(--ease),background_var(--dur-fast)_var(--ease),transform_var(--dur-fast)_var(--ease)]",
            "hover:-translate-y-0.5 hover:border-border-strong aria-pressed:border-accent aria-pressed:bg-accent-soft",
          )}
          aria-pressed={school === "bu"}
          onClick={() => onSchool("bu")}
        >
          <div className={SCHOOL_LOGO}>
            <img src="/art/onboarding/schools/bu-t.png" alt="" className="block h-[52%] w-auto max-w-[90%] object-contain" />
          </div>
          Boston University
        </button>
        <Button
          variant="link"
          data-testid="onboarding-school-missing"
          aria-pressed={other}
          onClick={() => {
            onSchool("other");
            setRevealed(n => n + 1);
          }}
        >
          My school isn&apos;t listed
        </Button>
        {other && (
          <div
            // It opens under the tile, where a short window has no room: bring it into view.
            ref={el => el?.scrollIntoView?.({ block: "nearest" })}
            className="flex w-full max-w-110 flex-col gap-2"
          >
            <label htmlFor={fieldId} className={NAME_LABEL}>Your school&apos;s name</label>
            <input
              ref={fieldRef}
              id={fieldId}
              data-testid="onboarding-school-name"
              className={NAME_FIELD}
              value={schoolName}
              maxLength={SCHOOL_NAME_MAX}
              autoComplete="organization"
              aria-describedby={noteId}
              placeholder="Like University of Michigan"
              onChange={e => onSchoolName(e.target.value)}
            />
            <p id={noteId} className={cn(NOTE, "text-left")} data-testid="onboarding-school-name-note">
              You&apos;ll type in your own courses next. They&apos;re private to you.
            </p>
          </div>
        )}
      </ScreenBody>
    </Screen>
  );
}

export function TourScreen() {
  return (
    <Screen>
      <ScreenHead
        title="Your notes become a map."
        sub="Drop syllabi, slides or notes into the library, and Sapling extracts the concepts intelligently."
      />
      <ScreenBody><TourArt /></ScreenBody>
    </Screen>
  );
}

export function FeaturesScreen() {
  return (
    <Screen>
      <ScreenHead title="More than a map." sub="Everything you upload also powers these." />
      <ScreenBody>
        {/* `auto-rows-fr` keeps every panel the same size: with auto rows,
            the row holding the two-line captions grew taller than the other. */}
        <div className="grid w-full max-w-205 auto-rows-fr grid-cols-3 gap-[clamp(8px,1.2vw,14px)] max-[720px]:grid-cols-2">
          {FEATURES.filter(f => !f.parked).map(f => (
            <div
              key={f.caption}
              className={cn(
                PANEL,
                "flex flex-col items-center justify-center gap-[clamp(4px,0.8vh,10px)] px-[clamp(8px,1.2vw,16px)] py-[clamp(6px,1.2vh,16px)]",
                "text-center text-balance text-[clamp(12px,1.7vh,15px)] font-medium leading-snug text-text",
              )}
            >
              {f.art}
              <span>{f.caption}</span>
            </div>
          ))}
        </div>
      </ScreenBody>
    </Screen>
  );
}

function ConnectionRow({ connection: c, chosen, undoHintId, onConnect, onRemove }: {
  connection: Connection;
  chosen: boolean;
  undoHintId: string;
  onConnect: (key: ConnKey) => void;
  onRemove: (key: ConnKey) => void;
}) {
  return (
    // On a phone the button drops under the text when the two cannot share a
    // line ("Will connect after setup" next to the name leaves no room).
    <div className={cn(PANEL, "flex items-center gap-3 rounded-md px-3.5 py-3 max-[720px]:flex-wrap")}>
      <div
        className="flex size-9 flex-none items-center justify-center rounded-sm border border-border bg-white p-1.5"
        aria-hidden="true"
      >
        <img src={`/art/onboarding/icons/${c.icon}`} alt="" className="block size-full rounded-xs object-contain" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 max-[720px]:min-w-40">
        <span className="text-base font-semibold leading-tight text-text">{c.name}</span>
        {/* One line beside the button on a wide screen; on a phone the line is too short to cut. */}
        <span className="truncate text-sm leading-snug text-text-dim max-[720px]:whitespace-normal">{c.desc}</span>
      </div>
      {!c.consent ? (
        // Nothing is recorded for these yet, so nothing to press.
        <Chip data-testid={`onboarding-connect-${c.key}`} className="flex-none whitespace-nowrap max-[720px]:ml-auto">Coming soon</Chip>
      ) : chosen ? (
        <Button
          size="sm"
          data-testid={`onboarding-connect-${c.key}`}
          className="flex-none whitespace-nowrap border-accent-border bg-accent-soft text-sap-600 max-[720px]:ml-auto"
          aria-pressed="true"
          aria-label={`Will connect after setup: ${c.name}`}
          aria-describedby={undoHintId}
          onClick={() => onRemove(c.key)}
        >
          <Icon name="check" size={13} />
          Will connect after setup
        </Button>
      ) : (
        <Button
          size="sm"
          variant="primary"
          data-testid={`onboarding-connect-${c.key}`}
          className="flex-none whitespace-nowrap max-[720px]:ml-auto"
          aria-label={`Connect ${c.name}`}
          onClick={() => onConnect(c.key)}
        >
          Connect
        </Button>
      )}
    </div>
  );
}

export function ConnectScreen({ conn, hidden, onConnect, onRemove }: {
  conn: ConnChoices;
  /** Options whose feature is switched off for this student (useHiddenConnections). */
  hidden: Set<ConnKey>;
  onConnect: (key: ConnKey) => void;
  onRemove: (key: ConnKey) => void;
}) {
  const undoHintId = useId();
  return (
    <Screen>
      <ScreenHead
        title="Connect your accounts"
        sub="Bring your deadlines and grades in. Every one is optional, and nothing connects until setup is done."
      />
      <span id={undoHintId} className="sr-only">Press again to cancel.</span>
      <div className="flex min-h-0 w-full flex-auto items-center justify-center pt-[clamp(4px,1.5vh,16px)]">
        <div className="grid w-full max-w-190 grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-2.5">
          {CONNECTIONS.filter(c => !hidden.has(c.key)).map(c => (
            <ConnectionRow
              key={c.key}
              connection={c}
              chosen={!!conn[c.key]}
              undoHintId={undoHintId}
              onConnect={onConnect}
              onRemove={onRemove}
            />
          ))}
        </div>
      </div>
    </Screen>
  );
}
