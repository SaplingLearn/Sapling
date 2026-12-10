"use client";

/**
 * First-run onboarding. Seven chapters over ten screens: name, birthday →
 * school → year, majors + minors → courses → two-page tour → Terms + Privacy
 * → connect accounts, over an animated node graph that grows a cluster per finished
 * chapter. Ends with the "Welcome to Sapling" outro and a hand-off into the
 * app.
 *
 * Onboarding needs an account (owner decision, 2026-11-12: sign in first).
 * The middleware sends a signed-out visitor through sign-in and an onboarded
 * student to /dashboard; the app shell sends a student who hasn't finished
 * here. Kept from before: the per-account draft (#757, now expiring), the
 * local-seed hold redirect (#715), the real catalog search and profile save.
 *
 * With flag `guided_onboarding` on, the guided flow: the tour's two places
 * ask for a daily goal (Study shown) and show the plan,
 * and, with courses chosen, the save comes before a last step that builds the
 * first map from one file (FirstMapStep.tsx). Off, the flow is as it was.
 *
 * This file is the account's side of it: the draft, the age rules, the save
 * and its failures. What is drawn is components/onboarding/Frame.tsx (shared
 * with the dev preview); the screens, the draft, the save (profile.ts) and the
 * intro/outro (useStage.ts) live beside it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useToast } from "@/components/ToastProvider";
import { onboardingRedirect } from "@/lib/localSeed";
import { ageOn, isMinor, isUnder13, rememberUnder13, under13Remembered } from "@/components/onboarding/age";
import { LAST, SCREENS, screenIndex } from "@/components/onboarding/flow";
import { EMPTY_DRAFT, advance, canAdvance, finished, type Draft } from "@/components/onboarding/draft";
import { useOnboardingDraft } from "@/components/onboarding/useOnboardingDraft";
import { useStage } from "@/components/onboarding/useStage";
import { useHiddenConnections, visibleChoices } from "@/components/onboarding/useHiddenConnections";
import { classifySaveError, handoffFor, handoffLabel, saveProfile, type Handoff, type SaveFailure } from "@/components/onboarding/profile";
import type { Dob } from "@/components/onboarding/screens";
import { OnboardingFrame, type NoticeKind } from "@/components/onboarding/Frame";
import { FirstMapStep } from "@/components/onboarding/FirstMapStep";
import { setStudyDailyGoal } from "@/lib/studyApi";
import type { FlagMap } from "@/lib/flags";
import { asksGoal } from "@/components/onboarding/goal";

/** Where a signed-out visitor goes: the landing, with the sign-in box open. */
const SIGN_IN_ROUTE = "/?signin=1";

const BIRTHDAY = screenIndex("birthday");

/** The guided flow's first-map step follows the save only with a course to
 * add a file to, and only where the Library is shown: with `hide_library` on
 * the plan leaves mapping out, so the last step doesn't ask for it either. */
function offersFirstMap(d: Draft, flags: FlagMap | null): boolean {
  return !d.coursesLater && d.courses.length > 0 && flags !== null && flags.hide_library !== "on";
}

/** The guided flow's daily goal, saved after the profile, when it was asked
 * (guide.ts asksGoal). Best effort: the Study hub keeps its default (30). */
function saveGoal(userId: string, d: Draft, flags: FlagMap | null) {
  if (d.goal <= 0 || !asksGoal(true, flags)) return;
  void setStudyDailyGoal(userId, d.goal).catch(() => {});
}

/** #715: on a local backend this account is getting (or has) the sample
 * dataset; the hold screen waits for it and moves on to the dashboard. */
function useLocalSeedRedirect(replace: (route: string) => void) {
  useEffect(() => {
    let cancelled = false;
    void onboardingRedirect().then(route => { if (route && !cancelled) replace(route); });
    return () => { cancelled = true; };
  }, [replace]);
}

export function Onboarding() {
  const router = useRouter();
  const { userId, userName, userReady, isAuthenticated, signOut, refreshProfile, markOnboarded } = useUser();
  const toast = useToast();
  const { phase, zoom, introText, outroText, whiteout, enter, outro, abort } = useStage();
  const [ageGate, setAgeGate] = useState(false);
  // A birthday under 13, picked and not yet confirmed: kept here, never in the draft.
  const [under13Dob, setUnder13Dob] = useState<Dob | null>(null);
  const { draft, hydrated, setDraft, patch, discard } = useOnboardingDraft(userId, userName, resumed => {
    setAgeGate(under13Remembered(userId));
    setUnder13Dob(null);
    enter(resumed);
  });
  const [notice, setNotice] = useState<NoticeKind | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  // Accounts whose feature is switched off for this student aren't offered.
  const { flags, hidden, current: hiddenNow } = useHiddenConnections(userId);
  const guided = flags?.guided_onboarding === "on";
  // The guided flow's last step, once the profile is saved: the draft it saved.
  const [mapFor, setMapFor] = useState<Draft | null>(null);
  const leaving = useRef(false);

  useLocalSeedRedirect(router.replace);
  useEffect(() => {
    if (userReady && !isAuthenticated && !leaving.current) router.replace(SIGN_IN_ROUTE);
  }, [userReady, isAuthenticated, router]);

  const screen = SCREENS[draft.screen];
  const age = ageOn(new Date(), draft.dobM, draft.dobD, draft.dobY);
  const blocked = ageGate || isUnder13(age);
  // Not before the signed-in account's own draft is in: after a switch of
  // account nothing can be answered or finished until it is.
  const active = phase === "active" && hydrated;
  // Not while an under-13 birthday waits for its answer: the draft still
  // holds the date picked before it.
  const canNext = active && !settingUp && mapFor === null && under13Dob === null
    && canAdvance(screen.id, draft, age, blocked, asksGoal(guided, flags));

  const go = useCallback((h: Handoff) => {
    // The calendar consent flow is a backend redirect: a full page load.
    if ("page" in h) window.location.assign(h.page);
    else router.replace(h.route);
  }, [router]);

  const recover = useCallback((failure: SaveFailure) => {
    if (failure.kind === "already") {
      // #757: finished in another tab or a stale page; the server keeps the
      // profile it has. Nothing to save, nothing to wait for.
      discard();
      // The greeting and the nav show the name that was saved there.
      void refreshProfile();
      markOnboarded();
      toast.info("Your account was already set up.");
      go({ route: "/dashboard" });
      return;
    }
    if (failure.kind === "not_approved") {
      go({ route: "/pending" });
      return;
    }
    abort();
    setSettingUp(false);
    if (failure.kind === "courses") {
      patch({ screen: screenIndex("courses"), courses: [], coursesLater: false });
      setNotice("courses");
    } else if (failure.kind === "legal") {
      patch({ screen: screenIndex("terms"), termsEnd: false, termsOk: false, privEnd: false, privOk: false });
      setNotice("legal");
    } else {
      toast.error(failure.message);
    }
  }, [abort, discard, go, markOnboarded, patch, refreshProfile, toast]);

  // Under 13: the birthday screen says so, and nothing the student entered
  // is kept, the birthday included.
  const blockUnder13 = useCallback(() => {
    setAgeGate(true);
    setDraft({ ...EMPTY_DRAFT, screen: BIRTHDAY });
  }, [setDraft]);

  // Checked again at Finish: another tab may have confirmed an under-13
  // birthday for this account since.
  const refuseFinish = useCallback((): boolean => {
    if (!under13Remembered(userId)) return false;
    blockUnder13();
    return true;
  }, [userId, blockUnder13]);

  const finish = useCallback((skipConnections: boolean) => {
    // Not `active` while the draft in state is another account's.
    if (!userId || !active) return;
    if (refuseFinish()) return;
    // "Skip for now" finishes with nothing chosen.
    const final = finished(skipConnections ? { ...draft, conn: {} } : draft);
    setDraft(final);
    setNotice(null);
    setSettingUp(true);
    const saved = saveProfile({ userId, draft: final, under18: isMinor(age) }).then(
      () => {
        discard();
        // The greeting and the nav show the name just chosen.
        void refreshProfile();
        if (guided) saveGoal(userId, final, flags);
        return true;
      },
      (err: unknown) => {
        recover(classifySaveError(err));
        return false;
      },
    );
    if (guided && offersFirstMap(final, flags)) {
      // The account is set up first: the step uploads into its courses.
      void saved.then(ok => {
        if (!ok) return;
        setSettingUp(false);
        setMapFor(final);
      });
      return;
    }
    outro(() => {
      void saved.then(ok => {
        if (!ok) return;
        // Before leaving: the shell would otherwise send a still-"new" student back here.
        markOnboarded();
        // A choice whose feature is switched off (since it was made) is dropped.
        go(handoffFor(userId, visibleChoices(final.conn, hiddenNow())));
      });
    });
  }, [userId, active, refuseFinish, draft, age, setDraft, discard, refreshProfile, guided, flags, recover, outro, markOnboarded, hiddenNow, go]);

  // From the first-map step into the app: the outro, then the hand-off.
  const leaveMap = useCallback(() => {
    if (!mapFor) return;
    const conn = mapFor.conn;
    outro(() => {
      markOnboarded();
      go(handoffFor(userId, visibleChoices(conn, hiddenNow())));
    });
  }, [mapFor, outro, markOnboarded, go, userId, hiddenNow]);

  const next = useCallback(() => {
    if (!canNext) return;
    if (draft.screen === LAST) {
      finish(false);
      return;
    }
    setNotice(null);
    setDraft(advance);
  }, [canNext, draft.screen, finish, setDraft]);

  const back = useCallback(() => {
    if (!active || settingUp || mapFor || draft.screen === 0) return;
    setNotice(null);
    patch({ screen: draft.screen - 1 });
  }, [active, settingUp, mapFor, draft.screen, patch]);

  const leave = useCallback(() => {
    leaving.current = true;
    discard();
    void signOut().catch(() => {}).finally(() => router.replace("/"));
  }, [discard, signOut, router]);

  const onDob = useCallback((dob: Dob) => {
    if (isUnder13(ageOn(new Date(), dob.m, dob.d, dob.y))) {
      // Asked first: a slipped year is fixed here, not blocked for a day.
      setUnder13Dob(dob);
      return;
    }
    patch({ dobM: dob.m, dobD: dob.d, dobY: dob.y });
  }, [patch]);

  const confirmUnder13 = useCallback(() => {
    // Remembered for this account for a day (age.ts).
    rememberUnder13(userId);
    setUnder13Dob(null);
    blockUnder13();
  }, [userId, blockUnder13]);

  // Back to the date fields with the month and day kept and the year to pick again.
  const changeBirthday = useCallback(() => {
    if (under13Dob) patch({ dobM: under13Dob.m, dobD: under13Dob.d, dobY: "" });
    setUnder13Dob(null);
  }, [under13Dob, patch]);

  const skip = useCallback(() => finish(true), [finish]);

  return (
    <OnboardingFrame
      stage={{ phase, zoom, introText, outroText, whiteout }}
      draft={draft}
      patch={patch}
      active={active}
      canNext={canNext}
      blocked={blocked}
      confirming={under13Dob !== null}
      minor={isMinor(age)}
      notice={notice}
      hidden={hidden}
      settingUp={settingUp}
      onNext={next}
      onBack={back}
      onSkip={skip}
      onSignOut={leave}
      onDob={onDob}
      onConfirmUnder13={confirmUnder13}
      onChangeBirthday={changeBirthday}
      guided={guided}
      flags={flags}
      post={mapFor ? (
        <FirstMapStep
          userId={userId}
          courses={mapFor.courses}
          continueLabel={handoffLabel(visibleChoices(mapFor.conn, hidden))}
          keepsUploading={!("page" in handoffFor(userId, visibleChoices(mapFor.conn, hidden)))}
          onContinue={leaveMap}
          onSkip={leaveMap}
        />
      ) : null}
    />
  );
}
