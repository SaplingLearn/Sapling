"use client";

import React, { useEffect, useState } from "react";
import type { OnboardingCourse } from "@/lib/api";
import { Button, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Toggle } from "@/components/ui";
import { OnboardingFrame, type NoticeKind } from "@/components/onboarding/Frame";
import { ageOn, isMinor, isUnder13 } from "@/components/onboarding/age";
import { EMPTY_DRAFT, canAdvance, type Draft } from "@/components/onboarding/draft";
import { LAST, SCREENS, inFlow, screenIndex, stepFrom, type ConnKey, type ScreenId } from "@/components/onboarding/flow";
import type { Dob } from "@/components/onboarding/screens";
import { useStage } from "@/components/onboarding/useStage";

const CATALOG: OnboardingCourse[] = [
  { id: "p1", course_code: "CAS CS 111", course_name: "Introduction to Computer Science 1" },
  { id: "p2", course_code: "CAS CS 112", course_name: "Introduction to Computer Science 2" },
  { id: "p3", course_code: "CAS CS 131", course_name: "Combinatoric Structures" },
  { id: "p4", course_code: "CAS MA 123", course_name: "Calculus I" },
  { id: "p5", course_code: "CAS MA 124", course_name: "Calculus II" },
  { id: "p6", course_code: "CAS MA 213", course_name: "Basic Statistics and Probability" },
  { id: "p7", course_code: "CAS EC 101", course_name: "Introductory Microeconomic Analysis" },
  { id: "p8", course_code: "CAS PS 101", course_name: "General Psychology" },
  { id: "p9", course_code: "CAS WR 120", course_name: "First-Year Writing Seminar" },
  { id: "p10", course_code: "QST FE 223", course_name: "Introduction to Finance" },
  { id: "p11", course_code: "ENG EK 125", course_name: "Introduction to Programming for Engineers" },
  { id: "p12", course_code: "CAS PH 211", course_name: "General Physics 1" },
];

/** The catalog search's stand-in: the same matching by code or name, no backend. */
async function searchCatalog(query: string) {
  const q = query.toLowerCase();
  return { courses: CATALOG.filter(c => `${c.course_code} ${c.course_name}`.toLowerCase().includes(q)) };
}

/** The term loader's stand-in: a made-up term, so the label shows as it will with a real one. */
async function sampleTerm() {
  return { label: "Spring 2027" };
}

/** Answers that pass every screen, so each one can be seen filled in. */
const SAMPLE: Draft = {
  ...EMPTY_DRAFT,
  name: "Ada", lastName: "Lovelace", dobM: "4", dobD: "12", dobY: "2004", school: "bu", year: "junior",
  majors: ["Computer Science"], minors: ["Mathematics"],
  courses: [CATALOG[0], CATALOG[3]],
};

/** A student at a school Sapling has no catalog for: a typed school and typed courses. */
const SAMPLE_OTHER: Draft = {
  ...SAMPLE,
  school: "other", schoolName: "University of Michigan",
  courses: [
    { id: "custom:chem%20130/general%20chemistry", course_code: "CHEM 130", course_name: "General Chemistry", custom: true },
    { id: "custom:/writing%20seminar", course_code: "", course_name: "Writing Seminar", custom: true },
  ],
};

const LABELS: Record<ScreenId, string> = {
  name: "Name", birthday: "Birthday", school: "School", studies: "Studies", courses: "Courses", tour: "Tour",
  features: "Features", terms: "Terms", privacy: "Privacy", connect: "Connect",
};
const SCREEN_OPTIONS = SCREENS.map((s, i) => ({ value: String(i), label: LABELS[s.id] }));
const NO_HIDDEN = new Set<ConnKey>();

/** Every chapter before the screen's own: what the real flow has marked done by then. */
function doneBefore(screen: number): number[] {
  return Array.from({ length: SCREENS[screen].ch }, (_, i) => i);
}

type AgeState = "ok" | "confirming" | "blocked";

export default function OnboardingPreview() {
  const stage = useStage();
  const { enter, outro } = stage;
  const [draft, setDraft] = useState<Draft>(SAMPLE);
  const [age13, setAge13] = useState<AgeState>("ok");
  const [notice, setNotice] = useState<NoticeKind | null>(null);
  // Off: Next is always available, so any screen is one press from the next.
  const [gated, setGated] = useState(false);
  const [open, setOpen] = useState(true);
  // The guided flow (flag guided_onboarding): no explainer screens.
  const [guided, setGuided] = useState(false);

  // Straight to the screens; "Replay intro" plays the way in.
  useEffect(() => { enter(true); }, [enter]);

  // Plain functions throughout: the React Compiler memoises them.
  const patch = (p: Partial<Draft>) => setDraft(prev => ({ ...prev, ...p }));
  const goTo = (screen: number) => {
    setNotice(null);
    setDraft(prev => ({ ...prev, screen, done: [...new Set([...prev.done, ...doneBefore(screen)])] }));
  };

  const age = ageOn(new Date(), draft.dobM, draft.dobD, draft.dobY);
  const screen = SCREENS[draft.screen];
  const active = stage.phase === "active";
  const canNext = active && (!gated || (age13 === "ok" && canAdvance(screen.id, draft, age, false)));

  const finish = () => {
    // The outro, then back to the first screen: nothing is saved here.
    outro(() => {
      setDraft(SAMPLE);
      enter(true);
    });
  };

  const next = () => {
    if (!canNext) return;
    if (draft.screen === LAST) finish();
    else goTo(stepFrom(draft.screen, 1, guided));
  };
  const back = () => {
    if (active && draft.screen > 0) goTo(stepFrom(draft.screen, -1, guided));
  };
  const toggleGuided = () => {
    // A screen the guided flow leaves out gives way to the one after it.
    if (!guided && !inFlow(draft.screen, true)) goTo(stepFrom(draft.screen, 1, true));
    setGuided(g => !g);
  };

  const onDob = (dob: Dob) => {
    patch({ dobM: dob.m, dobD: dob.d, dobY: dob.y });
    if (isUnder13(ageOn(new Date(), dob.m, dob.d, dob.y))) setAge13("confirming");
  };

  const showBirthday = (state: AgeState, year?: number) => {
    setAge13(state);
    if (year) patch({ dobY: String(new Date().getFullYear() - year) });
    goTo(screenIndex("birthday"));
  };
  const showNotice = (kind: NoticeKind) => {
    goTo(screenIndex(kind === "courses" ? "courses" : "terms"));
    setNotice(kind);
  };

  return (
    <OnboardingFrame
      stage={stage}
      draft={draft}
      patch={patch}
      active={active}
      canNext={canNext}
      blocked={age13 === "blocked"}
      confirming={age13 === "confirming"}
      minor={isMinor(age)}
      notice={notice}
      hidden={NO_HIDDEN}
      settingUp={false}
      onNext={next}
      onBack={back}
      onSkip={finish}
      onSignOut={() => {}}
      onDob={onDob}
      onConfirmUnder13={() => setAge13("blocked")}
      onChangeBirthday={() => { setAge13("ok"); patch({ dobY: "" }); }}
      searchCourses={searchCatalog}
      courseTerm={sampleTerm}
      guided={guided}
    >
      {/* Bottom-left, under the action row and clear of the key hints in the
          other corner (and of Next's dev badge in this one): one row at every
          width, the screen list scrolling sideways where it does not fit. */}
      <div
        data-testid="onboarding-preview-bar"
        className="absolute bottom-3 left-16 z-80 flex max-w-[calc(100vw-76px)] items-center gap-2 rounded-lg border border-border bg-bg-panel px-2 py-1.5 shadow-md min-[721px]:max-w-[calc(100vw-280px)]"
      >
        <Button size="sm" variant="ghost" className="shrink-0" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          Preview {open ? "▴" : "▾"}
        </Button>
        {open && (
          <>
            <div className="min-w-0 overflow-x-auto [scrollbar-width:none]">
              <div className="w-max">
                <Toggle
                  size="sm"
                  testid="onboarding-preview-screen"
                  options={SCREEN_OPTIONS.filter((_, i) => inFlow(i, guided))}
                  value={String(draft.screen)}
                  onChange={v => goTo(Number(v))}
                />
              </div>
            </div>
            <Menu>
              <MenuTrigger asChild>
                <Button size="sm" className="shrink-0">States ▾</Button>
              </MenuTrigger>
              <MenuContent label="Preview states" align="end" width="w-64">
                <MenuItem onSelect={toggleGuided}>
                  {guided ? "Classic flow" : "Guided flow (no explainer screens)"}
                </MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => enter(false)}>Replay the intro</MenuItem>
                <MenuItem onSelect={finish}>Play the outro</MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => showBirthday("ok", 16)}>Birthday: under 18 note</MenuItem>
                <MenuItem onSelect={() => showBirthday("confirming", 10)}>Birthday: under 13 question</MenuItem>
                <MenuItem onSelect={() => showBirthday("blocked", 10)}>Birthday: blocked</MenuItem>
                <MenuItem onSelect={() => showNotice("courses")}>Courses: sent back by the save</MenuItem>
                <MenuItem onSelect={() => showNotice("legal")}>Terms: changed since the page opened</MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => { setAge13("ok"); setNotice(null); setDraft(d => ({ ...SAMPLE, screen: d.screen, done: d.done })); }}>
                  Sample answers
                </MenuItem>
                <MenuItem onSelect={() => { setAge13("ok"); setNotice(null); setDraft(d => ({ ...SAMPLE_OTHER, screen: d.screen, done: d.done })); }}>
                  Sample answers: another school
                </MenuItem>
                <MenuItem onSelect={() => { setAge13("ok"); setNotice(null); setDraft(d => ({ ...EMPTY_DRAFT, screen: d.screen, done: d.done })); }}>
                  Empty answers
                </MenuItem>
                <MenuItem onSelect={() => setGated(g => !g)}>
                  {gated ? "Let Next through without answers" : "Require answers for Next"}
                </MenuItem>
              </MenuContent>
            </Menu>
          </>
        )}
      </div>
    </OnboardingFrame>
  );
}
