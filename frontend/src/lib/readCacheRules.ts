/**
 * Which cached reads a write makes stale (lib/readCache.ts).
 *
 * The network chokepoints call `invalidateForWrite` after every successful
 * write: `fetchJSON` for any non-GET, `streamSSE` when a POST stream ends,
 * and the two FormData posts that bypass both (`uploadDocument`,
 * `extractSyllabus`). The first rule whose pattern matches `METHOD /path`
 * (query string dropped) names the keys to drop; a write NO rule names drops
 * the whole cache, so a forgotten rule costs speed, never correctness.
 *
 * `readCacheRules.test.ts` calls every write in the api clients and fails on
 * one that falls through to that default: a new endpoint gets a rule here.
 */
import { invalidateReads, type KeyMatcher } from "./readCache";

// The cached reads, by the path prefix their keys start with.
const DOCUMENTS = "/api/documents/";
const GRAPH = "/api/graph/";
const CALENDAR = "/api/calendar/";
const CHECKLIST = "/api/topic-checklist/";
const QUIZ = "/api/quiz/";
const STUDY = "/api/study/";
const STUDY_GUIDES = "/api/study-guide/";
const GAMIFICATION = "/api/gamification/";
const ACHIEVEMENTS = /^\/api\/profile\/[^/?]+\/achievements/;
const PROFILE = "/api/profile/";
const REVIEW = "/api/learn/loop/review/";
const RETENTION = "/api/learn/loop/posttest/due";
const FLASHCARDS = "/api/flashcards/";
const SESSIONS = "/api/learn/sessions/";
const LOOP_SESSIONS = "/api/learn/loop/sessions";
const PLANS = "/api/learn/plans";
const ARTIFACTS = "/api/learn/artifacts/";
const GRADEBOOK = "/api/gradebook/";
const GRADESCOPE = "/api/gradescope/";
const NOTES = "/api/notes/";
const SOCIAL = "/api/social/";

export type WriteRule = {
  /** Matched against `METHOD /path`, e.g. `POST /api/quiz/submit`. */
  write: RegExp;
  /** The keys to drop: none (`[]`), some, or everything. */
  drops: readonly KeyMatcher[] | "all";
  why: string;
};

const ID = "[^/]+";
const W = "(?:POST|PUT|PATCH|DELETE)";
const rule = (pattern: string, drops: WriteRule["drops"], why: string): WriteRule => ({
  write: new RegExp(`^${pattern}$`),
  drops,
  why,
});

const SESSION_LISTS = [SESSIONS, LOOP_SESSIONS, PLANS, STUDY];
const ASSIGNMENT_READS = [CALENDAR, GRADEBOOK, STUDY];
const DOCUMENT_READS = [DOCUMENTS, GRAPH, CALENDAR, CHECKLIST];

/** First match wins: the narrow exceptions sit above the broad prefixes. */
export const WRITE_RULES: readonly WriteRule[] = [
  // ── Frequent turns: one per message or answer, so they drop nothing. ──
  rule(`POST /api/learn/chat(?:/stream)?`, [], "a tutor turn"),
  rule(`POST /api/learn/loop/(?:start-session|close)`, SESSION_LISTS, "a loop session opens or closes"),
  rule(`POST /api/learn/loop/.+`, [], "a loop turn, check, review or retention answer"),
  rule(`POST /api/quiz/attempts/${ID}/answer`, [], "one quiz answer (the submit drops)"),
  rule(
    `(?:POST /api/quiz/v2/(?:items/${ID}/(?:answer|hint|skip|self-assess|report|dialogue)|sessions/${ID}/(?:start|retry))|PATCH /api/quiz/v2/sessions/${ID}/progress)`,
    [],
    "one quiz v2 answer, hint or step (finishing drops)",
  ),
  rule(`POST /api/notes/${ID}/chat`, [], "a notes chat turn"),
  rule(`PUT ${ARTIFACTS}${ID}/attempt`, [ARTIFACTS], "an artifact's attempt link"),
  rule(`DELETE ${ARTIFACTS}${ID}`, [ARTIFACTS], "a Tutor artifact deleted"),

  // ── Previews and sends that store nothing a screen reads. ──
  rule(`POST /api/flashcards/(?:import/(?:parse|generate|cleanup|cloze)|sets/suggest)`, [], "an import or set preview"),
  rule(`POST /api/calendar/extract`, [], "a syllabus read, saved separately"),
  rule(`POST ${PLANS}/preview`, [], "a plan preview"),
  rule(`POST ${STUDY_GUIDES}${ID}/plan`, [], "a study-guide outline preview"),
  rule(`POST /api/profile/${ID}/export`, [], "a data export"),
  rule(`POST /api/(?:feedback|issue-reports(?:/screenshot)?|careers/apply|newsletter/subscribe)`, [], "a message to the team"),
  rule(`POST /api/auth/pending/(?:status|join)`, [], "the waitlist, before any account"),
  rule(
    `(?:POST /api/auth/passkeys/(?:register|verify)(?:/options)?|DELETE /api/auth/passkeys/.+)`,
    [],
    "an admin passkey ceremony or removal: no cached screen reads passkeys",
  ),
  rule(`POST /api/card/preview`, [], "a promo card's preview: reads only"),
  rule(`POST /api/card/claim`, [PROFILE], "a promo card claim can change the account's AI plan"),

  // ── The whole cache: who the student is or what they take changed. ──
  rule(`${W} ${GRAPH}${ID}/courses(?:/.+)?`, "all", "an enrolment, drop or course colour"),
  rule(`POST /api/onboarding/profile`, "all", "onboarding sets the courses"),
  rule(`${W} ${GRAPH}${ID}/nodes(?:/.+)?`, "all", "a concept added to or removed from the graph"),
  rule(`DELETE /api/profile/${ID}/account`, "all", "the account is deleted"),
  rule(`POST /api/auth/local-seed`, "all", "a local reseed replaces every course and all study data"),
  rule(`${W} /api/admin/.+`, "all", "an admin tool (seed, wipe, roles …)"),

  // ── Documents. ──
  rule(`${W} ${DOCUMENTS}folders(?:/.+)?`, [DOCUMENTS], "a folder"),
  rule(`POST ${DOCUMENTS}upload(?:/sync)?`, DOCUMENT_READS, "an upload (concepts, a syllabus's dates)"),
  // A blank document is created empty, so it has no concepts and no dates:
  // only the Library's own lists have changed.
  rule(`POST ${DOCUMENTS}blank`, [DOCUMENTS], "a blank document is created"),
  rule(`POST ${DOCUMENTS}doc/${ID}/notes/create`, [DOCUMENTS], "a document's notes are written (its row shows a mark)"),
  rule(`(?:PUT|POST) ${DOCUMENTS}doc/${ID}/notes(?:/.+)?`, [], "a document's notes saved as they are typed, or asked about"),
  rule(`${W} ${DOCUMENTS}(?:doc|course)/.+`, DOCUMENT_READS, "a document edited, deleted, restored or scanned"),
  rule(`POST ${GRAPH}${ID}/concept-description`, [GRAPH], "a concept's description"),

  // ── Practice. ──
  rule(
    `POST /api/quiz/(?:submit|attempts/${ID}/abandon)`,
    [QUIZ, GRAPH, STUDY, GAMIFICATION, ACHIEVEMENTS, REVIEW, RETENTION],
    "a quiz scored or discarded",
  ),
  rule(`POST /api/quiz/generate`, [QUIZ], "a quiz started"),
  rule(
    `POST /api/quiz/v2/sessions/${ID}/(?:complete|abandon)`,
    [QUIZ, GRAPH, STUDY, CHECKLIST, REVIEW, RETENTION],
    "a quiz v2 session finished or discarded",
  ),
  rule(`${W} /api/quiz/v2/(?:sessions|source-sets(?:/${ID})?)`, [QUIZ], "a quiz v2 session or file set made"),
  rule(`POST /api/flashcards/rate`, [FLASHCARDS, REVIEW, STUDY, GAMIFICATION], "a flashcard rated"),
  rule(`${W} ${FLASHCARDS}.+`, [FLASHCARDS, STUDY], "flashcards or sets added, edited or deleted"),
  rule(`PATCH ${STUDY}${ID}/daily-goal`, [STUDY], "the daily goal"),
  rule(`POST ${STUDY_GUIDES}${ID}/guides/${ID}/blocks/${ID}/answer`, [STUDY_GUIDES, GRAPH, STUDY], "a check question answered"),
  rule(`${W} ${STUDY_GUIDES}.+`, [STUDY_GUIDES], "a study guide made, edited or written"),
  rule(`${W} ${CHECKLIST}.+`, [CHECKLIST], "the topic checklist"),

  // ── Tutor sessions and plans. ──
  rule(`POST /api/learn/start-session(?:/stream)?`, SESSION_LISTS, "a tutor session started"),
  rule(`${W} ${SESSIONS}.+`, SESSION_LISTS, "a session renamed, ended or deleted"),
  rule(`${W} ${PLANS}(?:/.+)?`, SESSION_LISTS, "a plan made, edited or started"),

  // ── Assignments and grades. ──
  rule(`${W} ${CALENDAR}.+`, ASSIGNMENT_READS, "an assignment or the calendar link"),
  rule(`${W} ${GRADEBOOK}.+`, ASSIGNMENT_READS, "the gradebook"),
  rule(`${W} ${GRADESCOPE}.+`, [GRADESCOPE, ...ASSIGNMENT_READS], "Gradescope's link or sync"),

  // ── Notes, social, profile. ──
  rule(`POST ${NOTES}${ID}/generate-quiz`, [QUIZ], "a quiz from a note"),
  rule(`POST ${NOTES}${ID}/send-to-tutor`, SESSION_LISTS, "a note sent to the tutor"),
  rule(`${W} ${NOTES}${ID}/(?:concepts|extract-concepts)(?:/.+)?`, [NOTES, GRAPH], "a note's concepts"),
  rule(`${W} /api/notes(?:/.+)?`, [NOTES], "a note"),
  rule(`${W} ${SOCIAL}rooms/${ID}/messages(?:/.+)?`, [], "a chat message (transcripts are never cached)"),
  rule(`${W} ${SOCIAL}.+`, [SOCIAL], "rooms, members, friends"),
  rule(`${W} ${PROFILE}.+`, [PROFILE, SOCIAL], "the profile, settings or cosmetics"),
];

/** The rule a write matches, or `undefined` (which drops everything). */
export function ruleFor(method: string, url: string): WriteRule | undefined {
  const path = url.replace(/^[a-z]+:\/\/[^/]+/i, "").split(/[?#]/)[0];
  const write = `${method.toUpperCase()} ${path}`;
  return WRITE_RULES.find((r) => r.write.test(write));
}

/** Drop what a successful write made stale. A GET writes nothing. */
export function invalidateForWrite(method: string | undefined, url: string): void {
  const verb = (method ?? "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD") return;
  const drops = ruleFor(verb, url)?.drops ?? "all";
  if (drops !== "all" && drops.length === 0) return;
  invalidateReads(drops);
}
