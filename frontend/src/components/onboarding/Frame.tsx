"use client";

/**
 * Onboarding as it is drawn: the graph, the current screen, the action row,
 * the progress stepper in the header and the intro and outro, from a draft and
 * a stage.
 *
 * Nothing here knows about an account, the stored draft or the save. The real
 * flow (screens/Onboarding.tsx) and the dev preview
 * (app/dev/onboarding-preview) both drive it.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PRIVACY, TERMS } from "@/lib/legal/documents";
import { SAPLING_WORDMARK_SRC } from "@/components/SaplingWordmark";
import { Button } from "@/components/ui";
import { OnboardingGraph } from "./OnboardingGraph";
import { CONNECTIONS, GUIDED_CHAPTERS, SCREENS, type ConnKey, type ScreenId } from "./flow";
import type { FlagMap } from "@/lib/flags";
import type { Draft } from "./draft";
import type { Stage } from "./useStage";
import {
  BirthdayScreen, ConnectScreen, FeaturesScreen, NameScreen, SchoolScreen, TourScreen, type Dob,
} from "./screens";
import { CourseStep, type CourseSearch } from "./CourseStep";
import { StudiesStep } from "./StudiesStep";
import type { CourseTermLoader } from "./term";
import { LegalStep } from "./LegalStep";
import { GoalScreen, PlanScreen } from "./guidedScreens";
import { asksGoal } from "./goal";
import { ConsentSheet } from "./ConsentSheet";
import { Actions, IntroMoment, KeyHints, OutroMoment, Progress, TopBar, Whiteout } from "./chrome";
import { uiScale } from "./uiScale";
import "./onboarding.css";

const PRIMARY_LABEL: Partial<Record<ScreenId, string>> = { features: "Read the terms", connect: "Finish" };

const noop = () => {};

function primaryLabel(id: ScreenId, draft: Draft, goal: boolean): string {
  // The goal screen's button says what pressing it does.
  if (goal && id === "tour") return draft.goal > 0 ? `Commit to ${draft.goal} minutes a day` : "Commit";
  return PRIMARY_LABEL[id] ?? "Next";
}

/** A save that sent the student back to fix something, shown on that screen. */
export type NoticeKind = "courses" | "legal";
const NOTICE_SCREEN: Record<NoticeKind, ScreenId> = { courses: "courses", legal: "terms" };

function NoticeText({ kind }: { kind: NoticeKind }) {
  if (kind === "courses") {
    return (
      <>
        None of the courses you picked are in the catalog any more. Search again, or choose
        &ldquo;My courses aren&apos;t listed&rdquo;.
      </>
    );
  }
  return (
    <>
      The Terms of Service or Privacy Policy changed after this page opened. Reload to read the
      current version, then agree again.{" "}
      <Button variant="link" data-testid="onboarding-legal-reload" className="text-accent" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </>
  );
}

export interface FrameProps {
  stage: Pick<Stage, "phase" | "zoom" | "introText" | "outroText" | "whiteout">;
  draft: Draft;
  patch: (p: Partial<Draft>) => void;
  /** The screens are on show and can be answered. */
  active: boolean;
  canNext: boolean;
  /** Under 13: the birthday screen explains, and nothing else can be done. */
  blocked: boolean;
  /** A birthday under 13 was picked and is waiting for the student to confirm it. */
  confirming: boolean;
  minor: boolean;
  notice: NoticeKind | null;
  /** Connect options left out for this student (useHiddenConnections). */
  hidden: Set<ConnKey>;
  /** The hand-off is waiting on the save. */
  settingUp: boolean;
  onNext: () => void;
  onBack: () => void;
  /** "Skip for now" on the Connect screen: finish with nothing connected. */
  onSkip: () => void;
  onSignOut: () => void;
  onDob: (dob: Dob) => void;
  onConfirmUnder13: () => void;
  onChangeBirthday: () => void;
  /** The catalog search the courses screen uses; the real one by default. */
  searchCourses?: CourseSearch;
  /** Loads the term the courses screen names; the real one by default. */
  courseTerm?: CourseTermLoader;
  /** The guided flow (flag `guided_onboarding`, flow.ts GUIDED_CHAPTERS). */
  guided?: boolean;
  /** The account's flags, for what the guided plan offers; null until in. */
  flags?: FlagMap | null;
  /** After the save, a step of its own (FirstMapStep) in place of the screen
   * and its actions: no progress, and Enter and Esc do nothing. */
  post?: React.ReactNode;
  /** Drawn over the stage (the preview's screen switcher). */
  children?: React.ReactNode;
}

type ScreenProps = Pick<
  FrameProps,
  "draft" | "patch" | "blocked" | "confirming" | "minor" | "notice" | "hidden"
  | "onDob" | "onConfirmUnder13" | "onChangeBirthday" | "onSignOut" | "searchCourses" | "courseTerm"
> & { onConnect: (key: ConnKey) => void; guided: boolean; goal: boolean; flags: FlagMap | null };

function CurrentScreen({
  draft: d, patch, blocked, confirming, minor, notice, hidden,
  onDob, onConfirmUnder13, onChangeBirthday, onSignOut, onConnect, searchCourses, courseTerm, guided, goal, flags,
}: ScreenProps) {
  const id = SCREENS[d.screen].id;
  const noticeHere = notice && NOTICE_SCREEN[notice] === id ? <NoticeText kind={notice} /> : undefined;
  switch (id) {
    case "name":
      return (
        <NameScreen
          name={d.name} lastName={d.lastName}
          onName={v => patch({ name: v })} onLastName={v => patch({ lastName: v })}
        />
      );
    case "birthday":
      return (
        <BirthdayScreen
          dob={{ m: d.dobM, d: d.dobD, y: d.dobY }} blocked={blocked} confirming={confirming} minor={minor}
          onDob={onDob} onConfirmUnder13={onConfirmUnder13} onChangeBirthday={onChangeBirthday} onSignOut={onSignOut}
        />
      );
    case "school":
      return <SchoolScreen school={d.school} onSchool={v => patch({ school: v })} onSignOut={onSignOut} />;
    case "studies":
      return (
        <StudiesStep
          year={d.year} majors={d.majors} minors={d.minors}
          onYear={v => patch({ year: v })} onMajors={v => patch({ majors: v })} onMinors={v => patch({ minors: v })}
        />
      );
    case "courses":
      return (
        <CourseStep
          courses={d.courses}
          later={d.coursesLater}
          notice={noticeHere}
          search={searchCourses}
          courseTerm={courseTerm}
          onCourses={v => patch({ courses: v, coursesLater: false })}
          onLater={() => patch({ courses: [], coursesLater: !d.coursesLater })}
        />
      );
    case "tour":
      return goal ? (
        <GoalScreen
          goal={d.goal}
          courseCodes={d.coursesLater ? [] : d.courses.map(c => c.course_code)}
          onGoal={v => patch({ goal: v })}
        />
      ) : (
        <TourScreen />
      );
    case "features":
      return guided ? <PlanScreen courses={d.coursesLater ? [] : d.courses} flags={flags} /> : <FeaturesScreen />;
    case "terms":
      return (
        <LegalStep
          key="terms" doc={TERMS} reachedEnd={d.termsEnd} agreed={d.termsOk} notice={noticeHere}
          onReachEnd={() => patch({ termsEnd: true })}
          onAgree={v => patch({ termsOk: v })}
        />
      );
    case "privacy":
      return (
        <LegalStep
          key="privacy" doc={PRIVACY} reachedEnd={d.privEnd} agreed={d.privOk}
          onReachEnd={() => patch({ privEnd: true })}
          onAgree={v => patch({ privOk: v })}
        />
      );
    case "connect":
      return (
        <ConnectScreen
          conn={d.conn}
          hidden={hidden}
          onConnect={onConnect}
          onRemove={key => patch({ conn: { ...d.conn, [key]: false } })}
        />
      );
  }
}

function scrollClass(id: ScreenId): string {
  const wide = id === "features" || id === "courses" ? " ob-scroll--wide" : "";
  const legal = id === "terms" || id === "privacy" ? " ob-scroll--legal" : "";
  return `ob-scroll${wide}${legal}`;
}

/** Keeps `--uiz` on the window's UI scale (uiScale.ts). */
function useUiScale(rootRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const apply = () => {
      el.style.setProperty("--uiz", String(uiScale(window.innerWidth, window.innerHeight)));
    };
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [rootRef]);
}

/** Enter is Next and Esc is Back, unless a control already used the key. */
function useOnboardingKeys(next: () => void, back: () => void, dialogOpen: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // An open dropdown's Enter or Esc, a search field's Enter (it adds a
      // course, a major or a minor), a dialog's Esc.
      if (e.defaultPrevented) return;
      if (e.key === "Enter") {
        const tag = (e.target as HTMLElement | null)?.tagName || "";
        if (/^(BUTTON|A|SELECT|TEXTAREA)$/.test(tag) || dialogOpen) return;
        e.preventDefault();
        next();
      } else if (e.key === "Escape") {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, back, dialogOpen]);
}

export function OnboardingFrame({
  stage, draft, patch, active, canNext, settingUp, onNext, onBack, onSkip, onSignOut, children,
  guided = false, flags = null, post, ...screenProps
}: FrameProps) {
  const { phase, zoom, introText, outroText, whiteout } = stage;
  // The account whose "what connecting means" dialog is open.
  const [consent, setConsent] = useState<ConnKey | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const screen = SCREENS[draft.screen];
  const consentDef = CONNECTIONS.find(c => c.key === consent);
  const goal = asksGoal(guided, flags);

  useUiScale(rootRef);

  // Each screen's heading takes focus as it arrives (and reads out the notice
  // it names), in a layout effect so nothing typed right after is lost.
  useLayoutEffect(() => {
    if (!active) return;
    contentRef.current?.querySelector<HTMLElement>("[data-screen-heading]")?.focus({ preventScroll: true });
  }, [active, draft.screen]);

  const back = useCallback(() => {
    if (consent) setConsent(null);
    else onBack();
  }, [consent, onBack]);
  useOnboardingKeys(post ? noop : onNext, post ? noop : back, consent !== null);
  const stepping = active && !post;

  return (
    <div ref={rootRef} className="ob-root" data-testid="onboarding-gate">
      <OnboardingGraph phase={phase} zoom={zoom} activeChapter={screen.ch} completed={draft.done} />

      <div className="ob-logo">
        <img src={SAPLING_WORDMARK_SRC} alt="Sapling" />
      </div>
      <TopBar active={active} onSignOut={onSignOut} />

      <div
        ref={contentRef}
        className={`ob-content${active ? "" : " ob-content--hidden"}`}
        aria-hidden={!active}
        inert={!active || consentDef !== undefined}
      >
        {post ?? (
          <>
            <div className={scrollClass(screen.id)}>
              <div className="ob-zoom">
                <CurrentScreen
                  draft={draft} patch={patch} onSignOut={onSignOut} onConnect={setConsent} guided={guided} goal={goal} flags={flags}
                  {...screenProps}
                />
              </div>
            </div>
            <Actions
              // The guided flow saves before its last step, on the page.
              label={guided && settingUp ? "Setting up…" : primaryLabel(screen.id, draft, goal)}
              canNext={canNext}
              canBack={draft.screen > 0}
              onNext={onNext}
              onBack={back}
              onSkip={screen.id === "connect" ? onSkip : undefined}
            />
          </>
        )}
      </div>

      <Progress active={stepping} screen={draft.screen} done={draft.done} chapters={goal ? GUIDED_CHAPTERS : undefined} />
      <KeyHints active={stepping} onNext={onNext} onBack={back} />

      {consentDef && (
        <ConsentSheet
          connection={consentDef}
          onConfirm={() => {
            patch({ conn: { ...draft.conn, [consentDef.key]: true } });
            setConsent(null);
          }}
          onClose={() => setConsent(null)}
        />
      )}

      <IntroMoment shown={introText} started={phase !== "idle"} />
      <OutroMoment shown={outroText} complete={phase === "complete"} />
      <Whiteout on={whiteout} settingUp={settingUp} />
      {children}
    </div>
  );
}
