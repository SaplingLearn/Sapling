"use client";

/**
 * Which quiz a student gets (Phase 3 step 17; spec §14).
 *
 * The `quiz_v2` flag is per-user and ships OFF, so this returns the old
 * screen for everyone until it is turned on — staff first, then 10%, 50%,
 * 100%, each step a flag change rather than a deploy.
 *
 * **Off means not rendered.** Not hidden, not mounted behind a `display:
 * none`, not prefetched: the v2 tree never enters the React tree, so a
 * student on the old quiz cannot pay for v2 with a single request. That is
 * the promise the whole PR rests on, and this file is where it is kept.
 *
 * It is also why the import is lazy. A static import would put quiz v2 in
 * the route's bundle for everyone — the flag would hide the screen and
 * still ship the code.
 */

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { QuizScreen } from "@/components/quiz";
import { useFlag } from "@/context/FlagsContext";

const QuizV2Screen = React.lazy(() =>
  import("@/components/quizV2/QuizV2Screen").then((m) => ({ default: m.QuizV2Screen })),
);

export function QuizRoute() {
  const quizV2 = useFlag("quiz_v2") === "on";
  // Flag off: exactly what it was before v2 existed — one flag read and the
  // old screen. No router, no search params, no effect. Everything v2 needs
  // lives in `QuizV2Entry`, which is not rendered at all, so the flag-off
  // path cannot pay for a v2 feature with so much as a hook.
  if (!quizV2) return <QuizScreen />;
  return <QuizV2Entry />;
}

/**
 * Quiz v2 at `/quiz`, and the one redirect it owes the links already in the
 * wild.
 *
 * §3.6 gives a session its own URL, `/quiz/session/[attemptId]`. `?session=`
 * is the older spelling — the Study hub's resume card, every link the app
 * has handed out — so it is forwarded rather than broken, keeping the rest
 * of the query (`?from=` decides where Close goes).
 */
function QuizV2Entry() {
  const router = useRouter();
  const params = useSearchParams();
  const session = (params?.get("session") ?? "").trim();

  React.useEffect(() => {
    if (!session) return;
    const rest = new URLSearchParams(params?.toString() ?? "");
    rest.delete("session");
    const query = rest.toString();
    router.replace(`/quiz/session/${encodeURIComponent(session)}${query ? `?${query}` : ""}`);
  }, [session, params, router]);

  // Mid-redirect: rendering the screen here would mount a second copy of the
  // session the new route is about to mount.
  if (session) return null;
  return (
    <React.Suspense fallback={null}>
      <QuizV2Screen />
    </React.Suspense>
  );
}
