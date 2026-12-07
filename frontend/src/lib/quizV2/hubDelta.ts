/**
 * What a finished quiz changed on the Study hub — `GET`/`POST
 * /api/quiz/v2/sessions/{id}/hub-delta[/seen]` (read-log §8.6).
 *
 * The hub opens as `/study?after=<sessionId>`, reads this once and plays the
 * progress update; `seen` is then recorded so a reload shows the end state.
 */

import { fetchJSON } from "@/lib/api";
import type { QuizV2HubDelta } from "./types";

const BASE = "/api/quiz/v2";

/** `require_self` checks `user_id` against the session, as on every v2 path. */
const deltaPath = (sessionId: string, userId: string, suffix = "") =>
  `${BASE}/sessions/${encodeURIComponent(sessionId)}/hub-delta${suffix}?${new URLSearchParams({ user_id: userId }).toString()}`;

/**
 * 404 when the session is not the student's or is not finished.
 *
 * `tzOffsetMin` is `Date#getTimezoneOffset`, as on the hub's own daily
 * read: today's minutes are the student's local today, and the two reads
 * have to mean the same day or the count would end on a different number
 * from the one the panel then shows.
 */
export const fetchQuizV2HubDelta = (
  userId: string,
  sessionId: string,
  tzOffsetMin: number = new Date().getTimezoneOffset(),
): Promise<QuizV2HubDelta> =>
  fetchJSON<QuizV2HubDelta>(`${deltaPath(sessionId, userId)}&tz_offset_min=${tzOffsetMin}`);

/** Marks the update as played, so the next visit draws the final state. */
export const markQuizV2HubDeltaSeen = (userId: string, sessionId: string): Promise<{ seen: boolean }> =>
  fetchJSON<{ seen: boolean }>(deltaPath(sessionId, userId, "/seen"), { method: "POST" });
