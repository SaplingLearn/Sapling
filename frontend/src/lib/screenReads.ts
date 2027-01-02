/**
 * The cached reads (lib/readCache.ts) the sidebar screens show, in one place,
 * so a screen and the nav link that prefetches it (`SCREEN_PREFETCH`) always
 * agree on the key. A key is the GET path the read hits; the write rules in
 * lib/readCacheRules.ts drop keys by that path's prefix.
 *
 * Only list/overview reads belong here: never a chat transcript or a
 * per-message read.
 */
import {
  getAllAssignments,
  getCalendarStatus,
  getCourses,
  getDocuments,
  getFlashcards,
  getGradebookSummary,
  getGraph,
  getSemesters,
  getSessions,
  getUpcomingAssignments,
  fetchAchievements,
  fetchActivity,
  fetchFriendRequests,
  fetchFriends,
  fetchGamificationMe,
  getRoomOverview,
  getUserRooms,
  listNotes,
  listPublicRooms,
} from "@/lib/api";
import { getFolders, getTrashedDocuments } from "@/lib/libraryApi";
import { listFlashcardSets } from "@/lib/flashcardSetsApi";
import { listAttempts } from "@/lib/quiz/api";
import { fetchQuizV2History, fetchQuizV2Resume } from "@/lib/quizV2/api";
import { QUIZ_V2_HISTORY_LIMIT } from "@/lib/quizV2/history";
import { getStudyDaily, getStudyNext, getStudyReadiness } from "@/lib/studyApi";
import { listGuides } from "@/lib/studyGuide/api";
import { getTopicChecklist } from "@/lib/topicChecklistApi";
import { fetchLearnNext } from "@/components/dashboard/learnNext";
import type { ReadSpec } from "./readCache";

const enc = encodeURIComponent;
const query = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
};

/** The specs, by what they read. `semester` "" is "All semesters". */
export const reads = {
  graph: (u: string, semester: string) => ({
    key: `/api/graph/${u}${query({ semester })}`,
    read: () => getGraph(u, semester || undefined),
  }),
  courses: (u: string) => ({ key: `/api/graph/${u}/courses`, read: () => getCourses(u) }),
  upcomingAssignments: (u: string) => ({
    key: `/api/calendar/upcoming/${u}`,
    read: () => getUpcomingAssignments(u),
  }),
  allAssignments: (u: string) => ({ key: `/api/calendar/all/${u}`, read: () => getAllAssignments(u) }),
  calendarStatus: (u: string) => ({ key: `/api/calendar/status/${u}`, read: () => getCalendarStatus(u) }),
  sessions: (u: string, limit: number) => ({
    key: `/api/learn/sessions/${u}?limit=${limit}`,
    read: () => getSessions(u, limit),
  }),
  /** The Dashboard's learner-next read, with its graph fallback. */
  learnNext: (u: string, semester: string) => ({
    key: `/api/study/${enc(u)}/next${query({ for: "dashboard", semester })}`,
    read: () => fetchLearnNext(u, semester),
  }),
  activity: (u: string) => ({ key: `/api/gamification/activity?user_id=${enc(u)}`, read: () => fetchActivity(u) }),
  gamificationMe: (u: string) => ({ key: `/api/gamification/me?user_id=${enc(u)}`, read: () => fetchGamificationMe(u) }),
  /** The term list: the same for every student. */
  semesters: () => ({ key: "/api/semesters", read: () => getSemesters() }),
  gradebookSummary: (u: string, semester: string) => ({
    key: `/api/gradebook/summary${query({ user_id: u, semester })}`,
    read: () => getGradebookSummary(u, semester),
  }),
  achievements: (u: string) => ({ key: `/api/profile/${u}/achievements`, read: () => fetchAchievements(u) }),
  userRooms: (u: string) => ({ key: `/api/social/rooms/${u}`, read: () => getUserRooms(u) }),
  roomOverview: (roomId: string) => ({
    key: `/api/social/rooms/${roomId}/overview`,
    read: () => getRoomOverview(roomId),
  }),
  publicRooms: (u: string) => ({ key: `/api/social/public-rooms?user_id=${enc(u)}`, read: () => listPublicRooms(u) }),
  friends: (u: string) => ({ key: `/api/social/friends/${enc(u)}`, read: () => fetchFriends(u) }),
  friendRequests: (u: string) => ({
    key: `/api/social/friends/requests?user_id=${enc(u)}`,
    read: () => fetchFriendRequests(u),
  }),
  notes: (u: string) => ({ key: `/api/notes/user/${u}`, read: () => listNotes(u) }),
  documents: (u: string) => ({ key: `/api/documents/user/${u}`, read: () => getDocuments(u) }),
  trash: (u: string) => ({ key: `/api/documents/user/${u}/trash`, read: () => getTrashedDocuments(u) }),
  folders: (u: string) => ({ key: `/api/documents/folders?user_id=${enc(u)}`, read: () => getFolders(u) }),
  flashcards: (u: string, semester: string) => ({
    key: `/api/flashcards/user/${u}${query({ semester })}`,
    read: () => getFlashcards(u, undefined, semester || undefined),
  }),
  flashcardSets: (u: string, courseId: string) => ({
    key: `/api/flashcards/sets/${enc(u)}${query({ course_id: courseId })}`,
    read: () => listFlashcardSets(u, courseId),
  }),
  /** The sets of every course (the Flashcards page's "Other courses"). */
  allFlashcardSets: (u: string) => ({
    key: `/api/flashcards/sets/${enc(u)}`,
    read: () => listFlashcardSets(u),
  }),
  quizAttempts: (u: string, limit: number) => ({
    key: `/api/quiz/attempts${query({ user_id: u, limit: String(limit) })}`,
    read: () => listAttempts(u, { limit }),
  }),
  /** Finished quiz v2 sessions, the server's own cap (Study's Recent Activity). */
  quizV2History: (u: string) => ({
    key: `/api/quiz/v2/history${query({ user_id: u, limit: String(QUIZ_V2_HISTORY_LIMIT) })}`,
    read: () => fetchQuizV2History(u, { limit: QUIZ_V2_HISTORY_LIMIT }),
  }),
  studyDaily: (u: string) => ({ key: `/api/study/${enc(u)}/daily`, read: () => getStudyDaily(u) }),
  studyNext: (u: string, courseId: string) => ({
    key: `/api/study/${enc(u)}/next${query({ course_id: courseId })}`,
    read: () => getStudyNext(u, courseId),
  }),
  /** An exam's readiness today and on its day (spec §13 A159): the hub's forecast. */
  studyReadiness: (u: string, courseId: string, assessmentId: string) => ({
    key: `/api/study/${enc(u)}/readiness${query({ course_id: courseId, assessment_id: assessmentId })}`,
    read: () => getStudyReadiness(u, courseId, assessmentId),
  }),
  /** The course's unfinished quiz v2 session, if any (the hub's Pick up row). */
  quizV2Resume: (u: string, courseId: string) => ({
    key: `/api/quiz/v2/resume${query({ user_id: u, course_id: courseId })}`,
    read: () => fetchQuizV2Resume(u, courseId),
  }),
  guides: (u: string) => ({ key: `/api/study-guide/${enc(u)}/guides`, read: () => listGuides(u) }),
  topicChecklist: (u: string, courseId: string, semester: string) => ({
    key: `/api/topic-checklist/${enc(u)}/courses/${enc(courseId)}${query({ semester })}`,
    read: () => getTopicChecklist(u, courseId, semester || undefined),
  }),
} satisfies Record<string, (...args: never[]) => ReadSpec<unknown>>;

/** How many tutor sessions the Dashboard's Today column reads. */
export const DASHBOARD_SESSIONS = 10;
/** How many tutor sessions the Study hub reads: the Clov module's own count
 *  (setup/clovActivity.ts `CLOV_SESSIONS_READ`), so the prefetch warms its key. */
export const STUDY_SESSIONS = 50;
/** How many attempts the Study hub reads. */
export const STUDY_ATTEMPTS = 100;

type Prefetch = (u: string, semester: string) => ReadSpec<unknown>[];

/**
 * The reads a nav destination shows first, warmed when its link is hovered
 * or focused (SideNav, PhoneNav). Keyed by the href in lib/navFeatures.ts.
 */
export const SCREEN_PREFETCH: Record<string, Prefetch> = {
  "/dashboard": (u, s) => [
    reads.graph(u, s), reads.courses(u), reads.upcomingAssignments(u),
    reads.sessions(u, DASHBOARD_SESSIONS), reads.learnNext(u, s),
  ],
  "/study": (u, s) => [
    reads.courses(u), reads.graph(u, s), reads.flashcards(u, s), reads.allAssignments(u),
    reads.quizAttempts(u, STUDY_ATTEMPTS), reads.quizV2History(u), reads.guides(u), reads.studyDaily(u),
    reads.sessions(u, STUDY_SESSIONS),
  ],
  "/library": (u) => [reads.documents(u), reads.courses(u), reads.folders(u), reads.trash(u)],
  "/calendar": (u) => [reads.allAssignments(u), reads.courses(u), reads.calendarStatus(u)],
  "/social": (u) => [reads.userRooms(u), reads.friends(u), reads.friendRequests(u), reads.publicRooms(u)],
  "/achievements": (u) => [reads.achievements(u), reads.gamificationMe(u)],
  "/gradebook": (u) => [reads.courses(u), reads.semesters()],
  "/notetaker": (u) => [reads.courses(u), reads.notes(u)],
};
