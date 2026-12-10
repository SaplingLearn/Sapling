/**
 * The student's quiz v2 preferences — `GET`/`PATCH /api/quiz/v2/prefs`.
 * Today that is one switch, shown in Settings → Preferences → Quiz.
 */

import { fetchJSON } from "@/lib/api";

const BASE = "/api/quiz/v2";

export interface QuizV2Prefs {
  /** True: Skip is always available. False (the default): Skip unlocks after
   *  the student has used all three hints on the question. */
  skip_anytime: boolean;
}

/** `require_self` checks `user_id` against the session, as on every v2 path. */
const prefsPath = (userId: string) => `${BASE}/prefs?${new URLSearchParams({ user_id: userId }).toString()}`;

export const fetchQuizV2Prefs = (userId: string): Promise<QuizV2Prefs> =>
  fetchJSON<QuizV2Prefs>(prefsPath(userId));

export const saveQuizV2Prefs = (userId: string, prefs: QuizV2Prefs): Promise<QuizV2Prefs> =>
  fetchJSON<QuizV2Prefs>(prefsPath(userId), {
    method: "PATCH",
    body: JSON.stringify({ skip_anytime: prefs.skip_anytime }),
  });
