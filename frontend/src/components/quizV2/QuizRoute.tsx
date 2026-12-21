"use client";

/**
 * `/quiz`: the Quizzes page (`list/QuizzesPage.tsx`), and the one redirect
 * it owes the links already in the wild.
 *
 * §3.6 gives a session its own URL, `/quiz/session/[attemptId]`. `?session=`
 * is the older spelling — the Study hub's resume card, every link the app
 * has handed out — so it is forwarded rather than broken, keeping the rest
 * of the query (`?from=` decides where Close goes).
 */

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { QuizzesPage } from "./list/QuizzesPage";

export function QuizRoute() {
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

  // Mid-redirect: the session's own route is about to mount, and the page
  // drawn here for a frame would read as the link having gone wrong.
  if (session) return null;
  return <QuizzesPage />;
}
