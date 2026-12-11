"use client";

/**
 * Runs the guided tours (flag `guided_onboarding`; the tours are in
 * tours.ts). Mounted once in the signed-in shell, it waits for a tour to be
 * queued (the dashboard's pointer and its welcome by the Getting started
 * card, a page's tour by the step that opens it), starts it when the student
 * is on its page, and ends it when they leave.
 */
import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useFlag } from "@/context/FlagsContext";
import { useUser } from "@/context/UserContext";
import { TourOverlay } from "./TourOverlay";
import { TOURS, onTourPage, WAIT_MS, type Tour } from "./tours";
import { clearPending, freshPending, markWelcomeSeen, queuedHere, useTourMemory, type TourId } from "./tourStore";
import { findTarget, targetReady, watchPage } from "./target";

/** How long a later variant waits for an earlier one, which is preferred, to show. */
export const VARIANT_GRACE_MS = 1_500;

/** How long a tour's anchor may be gone (re-rendered, or closed) before the tour ends. */
const ANCHOR_GONE_MS = 1_000;

/** Ends the tour once its anchor has left the page: the student closed what it is about. */
function useAnchor(anchor: string | undefined, end: () => void) {
  const endRef = useRef(end);
  useEffect(() => {
    endRef.current = end;
  });
  useEffect(() => {
    if (!anchor) return;
    let goneSince = 0;
    const tick = window.setInterval(() => {
      if (document.querySelector(anchor)) {
        goneSince = 0;
        return;
      }
      goneSince ||= performance.now();
      if (performance.now() - goneSince >= ANCHOR_GONE_MS) endRef.current();
    }, 250);
    return () => window.clearInterval(tick);
  }, [anchor]);
}

/**
 * Which of a tour's variants this page calls for: the first whose first
 * target is ready. A page fills in over a few renders (the tutor's course
 * button comes after its message box), so a later variant is taken only
 * once it has held for VARIANT_GRACE_MS with no earlier one showing.
 * `null` while looking; -1 when none showed in time.
 */
function useVariant(tour: Tour): number | null {
  const single = tour.variants.length === 1;
  const [chosen, setChosen] = useState<number | null>(single ? 0 : null);
  useEffect(() => {
    if (single) return;
    const firsts = tour.variants.map(v => v.steps[0]);
    const timeout = Math.max(...firsts.map(s => WAIT_MS[s.wait ?? "page"]));
    let candidate = -1;
    let since = 0;
    return watchPage(() => {
      const i = firsts.findIndex(s => {
        const el = findTarget(s.target);
        return !!el && targetReady(s, el);
      });
      if (i !== candidate) {
        candidate = i;
        since = performance.now();
      }
      if (i < 0) return "wait";
      if (i > 0 && performance.now() - since < VARIANT_GRACE_MS) return "frame";
      setChosen(i);
      return "found";
    }, timeout, () => setChosen(-1));
  }, [tour, single]);
  return chosen;
}

function TourRun({ tour, queuedAt, onEnd, onShown }: {
  tour: Tour;
  queuedAt: number;
  onEnd: () => void;
  onShown?: () => void;
}) {
  const variant = useVariant(tour);
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  useAnchor(tour.anchor, onEnd);
  // A tour asked for long ago (a step clicked, the page never reached) is dropped.
  useEffect(() => {
    if (!freshPending({ welcomeSeen: false, pending: { id: tour.id, at: queuedAt } }, Date.now())) end.current();
  }, [tour.id, queuedAt]);
  useEffect(() => {
    if (variant === -1) end.current();
  }, [variant]);
  if (variant === null || variant < 0) return null;
  const steps = tour.variants[variant].steps;
  const backTo = steps[index].backTo;
  const back = backTo ? steps.findIndex(s => s.id === backTo) : -1;
  const next = (acted = false) => {
    // Where using this step's control leads (`TourStep.thenGo`): never for a step passed over.
    const then = acted ? steps[index].thenGo : undefined;
    if (index + 1 < steps.length) setIndex(index + 1);
    else onEnd();
    if (then) router.push(then);
  };
  return (
    <TourOverlay
      step={steps[index]}
      index={index}
      total={steps.length}
      ahead={steps.slice(index + 1)}
      onNext={next}
      onJump={offset => setIndex(index + 1 + offset)}
      back={back >= 0 ? steps[back] : null}
      onBack={() => back >= 0 && setIndex(back)}
      onMissing={() => next()}
      onSkip={onEnd}
      onShown={onShown}
    />
  );
}

export function TourHost() {
  const { userId } = useUser();
  const on = useFlag("guided_onboarding") === "on";
  const pathname = usePathname();
  const memory = useTourMemory(on ? userId : null);
  const pending = memory?.pending ?? null;
  const [run, setRun] = useState<{ id: TourId; at: number } | null>(null);

  // A tour queued for this page starts; leaving a tour's page ends it.
  // Adjusted while rendering, as React does for state that follows its inputs.
  const [last, setLast] = useState<{ path: string | null; at: number | null }>({ path: null, at: null });
  if (last.path !== pathname || last.at !== (pending?.at ?? null)) {
    setLast({ path: pathname, at: pending?.at ?? null });
    // Only the tab that queued it: another tab already on that page must not take it.
    if (pending && queuedHere(pending) && onTourPage(pathname, TOURS[pending.id])) setRun(pending);
    else if (run && !onTourPage(pathname, TOURS[run.id])) setRun(null);
  }

  // The queue empties once its tour has started.
  useEffect(() => {
    if (userId && pending && run?.at === pending.at) clearPending(userId);
  }, [userId, pending, run]);

  if (!on || !userId || !run) return null;
  return (
    <TourRun
      key={run.at}
      tour={TOURS[run.id]}
      queuedAt={run.at}
      // Only this run: a late call from a tour already replaced (its last
      // step pressed as the next page's tour started) must not end that one.
      onEnd={() => setRun(current => (current?.at === run.at ? null : current))}
      // Either of the dashboard's two: after the welcome, the pointer has nothing to add.
      onShown={run.id === "start" || run.id === "welcome" ? () => markWelcomeSeen(userId) : undefined}
    />
  );
}
