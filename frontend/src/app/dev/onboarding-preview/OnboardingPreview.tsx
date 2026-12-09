"use client";

import React, { useEffect, useState } from "react";
import type { OnboardingCourse, UploadEvent, UploadOutcome } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { Button, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Toggle } from "@/components/ui";
import { OnboardingFrame, type NoticeKind } from "@/components/onboarding/Frame";
import { ageOn, isMinor, isUnder13 } from "@/components/onboarding/age";
import { EMPTY_DRAFT, canAdvance, type Draft } from "@/components/onboarding/draft";
import { LAST, SCREENS, screenIndex, type ConnKey, type ScreenId } from "@/components/onboarding/flow";
import type { Dob } from "@/components/onboarding/screens";
import { useStage } from "@/components/onboarding/useStage";
import { FirstMapStep } from "@/components/onboarding/FirstMapStep";

const SAMPLE_CONCEPTS = [
  "Variables", "Conditionals", "Loops", "Functions", "Recursion", "Lists", "Dictionaries", "Big-O notation",
];

/** The upload's stand-in: the real stream's stages, a few seconds apart. */
function sampleUpload(_form: FormData, onEvent: (e: UploadEvent) => void, signal?: AbortSignal): Promise<UploadOutcome> {
  const steps: [number, UploadEvent][] = [
    [300, { type: "progress", step: "classify", message: "" }],
    [1300, { type: "progress", step: "extract", message: "" }],
    [2600, { type: "progress", step: "graph_update", message: "" }],
  ];
  return new Promise(resolve => {
    const timers = steps.map(([ms, e]) => window.setTimeout(() => onEvent(e), ms));
    timers.push(window.setTimeout(() => resolve({
      kind: "processed",
      documentId: "preview",
      result: { concepts: { concepts: SAMPLE_CONCEPTS.map(name => ({ name })) } },
    }), 3600));
    signal?.addEventListener("abort", () => timers.forEach(t => window.clearTimeout(t)));
  });
}

/** The graph's stand-in: the first sample course, its concepts in two strands. */
async function sampleGraph(): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const course = CATALOG[0];
  const node = (id: string, name: string, root = false): GraphNode => ({
    id, name, subject: course.course_code, color: "", course_id: course.id,
    mastery_tier: "unexplored", mastery_score: 0, ...(root ? { is_subject_root: true } : {}),
  });
  const nodes = [node("root", course.course_code, true), ...SAMPLE_CONCEPTS.map((n, i) => node(`c${i}`, n))];
  const link = (a: string, b: string): GraphEdge => ({ source: a, target: b, strength: 1 });
  const edges = [
    link("root", "c0"), link("root", "c3"), link("c0", "c1"), link("c1", "c2"), link("c3", "c4"),
    link("c3", "c5"), link("c5", "c6"), link("c4", "c7"),
  ];
  return { nodes, edges };
}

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
  // The guided flow (flag guided_onboarding), and its first-map step after setup.
  const [guided, setGuided] = useState(false);
  const [firstMap, setFirstMap] = useState(0);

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
  const canNext = active && (!gated || (age13 === "ok" && canAdvance(screen.id, draft, age, false, guided)));

  const finish = () => {
    setFirstMap(0);
    // The outro, then back to the first screen: nothing is saved here.
    outro(() => {
      setDraft(SAMPLE);
      enter(true);
    });
  };

  const next = () => {
    if (!canNext) return;
    // The guided flow saves here, then offers the first map.
    if (draft.screen === LAST && guided && draft.courses.length > 0) setFirstMap(n => n + 1);
    else if (draft.screen === LAST) finish();
    else goTo(draft.screen + 1);
  };
  const back = () => {
    if (active && draft.screen > 0) goTo(draft.screen - 1);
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
      flags={{}}
      post={firstMap > 0 ? (
        <FirstMapStep
          // A new key each time it opens: it starts again from the pick.
          key={firstMap}
          userId="preview"
          courses={draft.courses.length ? draft.courses : [CATALOG[0]]}
          continueLabel="Go to my dashboard"
          onContinue={finish}
          onSkip={finish}
          upload={sampleUpload}
          loadGraph={sampleGraph}
        />
      ) : null}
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
                  options={SCREEN_OPTIONS}
                  value={String(draft.screen)}
                  onChange={v => { setFirstMap(0); goTo(Number(v)); }}
                />
              </div>
            </div>
            <Menu>
              <MenuTrigger asChild>
                <Button size="sm" className="shrink-0">States ▾</Button>
              </MenuTrigger>
              <MenuContent label="Preview states" align="end" width="w-64">
                <MenuItem onSelect={() => { setFirstMap(0); setGuided(g => !g); }}>
                  {guided ? "Classic flow" : "Guided flow (goal, plan, first map)"}
                </MenuItem>
                <MenuItem onSelect={() => { setGuided(true); setFirstMap(n => n + 1); }}>
                  Guided: first map after setup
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
