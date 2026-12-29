import { clearReadCache } from './readCache';

/**
 * Browser storage that belongs to ONE signed-in account (#756).
 *
 * On a shared browser, whatever the previous student left in localStorage /
 * sessionStorage is read by the next one: their active semester, an
 * onboarding draft with their courses, a quiz in progress, their tutor
 * privacy toggle. `clearUserScopedStorage` wipes it whenever this browser's
 * identity ends or changes — sign-out, account deletion, a dead session
 * (UserContext's clearStaleClientAuth) and a sign-in as someone else.
 *
 * Purely device-level UI preferences stay (sidebar collapsed, list/grid
 * layout, graph mode, tutor rail open, the landing animation): they say
 * nothing about the person. A new per-user key belongs in the lists below.
 *
 * The in-memory read cache (lib/readCache.ts) holds the same account's
 * answers, so it is wiped here too.
 *
 * Deliberately NOT here: onboarding's under-13 memory
 * (`sapling_age_gate_until:<user id>`, components/onboarding/age.ts). It is
 * per account already, and signing out and back in must not reset it. Nor
 * the upload rights confirmation (`sapling.upload-rights.v1:<user id>`,
 * lib/upload/uploadRights.ts), for the same reason.
 */

/** localStorage keys holding one account's data or choices. */
export const USER_SCOPED_LOCAL_KEYS = [
  'sapling_user', // identity (UserContext)
  'sapling_active_semester', // lib/useActiveSemester.ts
  'sapling_active_semester_epoch', // lib/useActiveSemester.ts (when that choice was made)
  'sapling_onboarding_draft', // onboarding's legacy shared draft (pre-#757)
  'sapling_quiz_session', // lib/quiz/session.ts
  'sapling_quiz_prefs', // lib/quiz/session.ts + prefs.ts
  'sapling_quiz_dismissed', // the retired quiz home's discarded attempts (stale values still cleared)
  'sapling_concept_descriptions_v2', // the retired quiz home's concept definitions (stale values still cleared)
  'sapling_concept_descriptions_v1', // its legacy unkeyed store
  'sapling_shared_ctx', // the retired Learn screen's shared-context toggle (stale values still cleared)
  'sapling_model_pref', // the retired Learn screen's model toggle (stale values still cleared)
  'ach:seen-ids', // screens/Achievements.tsx
  'sapling_last_feedback', // lib/feedbackPacing.ts: pulse (FeedbackFlow.tsx) cooldown
  'sapling_feedback_first_seen', // lib/feedbackPacing.ts: pulse new-student grace
  'sapling_last_session_feedback', // lib/feedbackPacing.ts: session prompt cooldown
  'sapling_feedback_sessions', // lib/feedbackPacing.ts: sessions that had a prompt
  'sapling_session_end_count', // retired session counter (stale values still cleared)
  'sapling_disclaimer_ack', // DisclaimerModal.tsx (each student acknowledges)
] as const;

/** localStorage key prefixes (one key per account). */
export const USER_SCOPED_LOCAL_PREFIXES = [
  'sapling_onboarding_draft:', // lib/onboardingDraft.ts onboardingDraftKey(userId), #757
  'sapling.flags.v1:', // context/FlagsContext.tsx last-known flags per user, #771
  'sapling.getting-started.v1:', // components/dashboard/gettingStartedSteps.ts: the dashboard's Getting started card
  'sapling.tour.v1:', // components/tour/tourStore.ts: the guided tours (welcome seen, a tour queued for its page)
  'sapling.library-tabs.v1:', // components/workspace/workspaceMemory.ts: the Library's open tabs
] as const;

/** sessionStorage keys holding one account's data. */
export const USER_SCOPED_SESSION_KEYS = [
  'sapling_last_session_context', // lib/feedbackPacing.ts ended session: LoopLearn / Learn.tsx → SessionFeedbackGlobal.tsx
  'sapling_pending_token', // lib/pendingToken.ts
  'sapling_crisis_card_shown_note', // lib/crisisSupport.ts (Send to tutor → Learn)
] as const;

/** sessionStorage key prefixes (one key per course). */
export const USER_SCOPED_SESSION_PREFIXES = [
  'gb-cats-', // screens/Gradebook/Course.tsx
] as const;

function keysOf(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null) keys.push(key);
  }
  return keys;
}

/** Remove every user-scoped key and the read cache. Never throws (storage
 * may be unavailable). */
export function clearUserScopedStorage(): void {
  clearReadCache();
  if (typeof window === 'undefined') return;
  try {
    const local = window.localStorage;
    for (const key of USER_SCOPED_LOCAL_KEYS) local.removeItem(key);
    for (const key of keysOf(local)) {
      if (USER_SCOPED_LOCAL_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        local.removeItem(key);
      }
    }
  } catch {}
  try {
    const session = window.sessionStorage;
    for (const key of USER_SCOPED_SESSION_KEYS) session.removeItem(key);
    for (const key of keysOf(session)) {
      if (USER_SCOPED_SESSION_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        session.removeItem(key);
      }
    }
  } catch {}
}
