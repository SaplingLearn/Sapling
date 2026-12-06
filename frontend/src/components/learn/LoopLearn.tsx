"use client";
// Learning loop (PKG-13): the loop-path Learn screen (build phase: the
// staff/QA toggle; after launch: every student — spec §13 A14). The flow is
// probe → plan → teach ⇄ check → feedback → close, and the phase is
// SERVER-DRIVEN: every change comes from a loop route's response, a stream
// event, a listed session or GET /status (`reduceLoopEvent` never advances it
// on its own). No model toggle and no tier preference is sent (A15/A26).
// Resume before probe: a reload of /learn never starts a probe while an open
// loop session exists (§11.3), and a resume only READS (GET /status restores a
// check's pose). The attempt box grades only through /check/answer/stream,
// never as a chat turn (A16). Spec:
// docs/superpowers/specs/2026-09-26-learning-loop-design.md §9, §11.3; routes:
// backend/routes/learn_loop.py.
import { VerdictSlot, useVerdictSkill } from "./verdict/VerdictCard";
import { useHintSteps } from "./question/HintLadder";
import { graphUsesSkill } from "@/lib/levels";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { FullHeightScreen } from "../FullHeightScreen";
import { DisclaimerModal } from "../DisclaimerModal";
import { ChatIndent, ChatPanel, type ChatMsg } from "../chat/ChatPanel";
import { Icon } from "../Icon";
import { cn } from "@/lib/cn";
import { useToast } from "../ToastProvider";
import { useUser } from "@/context/UserContext";
import { useIsMobile } from "@/lib/useIsMobile";
import { extractErrorDetail, humanizeError } from "@/lib/errorMessage";
import { apiToGraphNode, type GraphEdge, type GraphNode } from "@/lib/data";
import type { GraphEdge as ApiEdge, GraphNode as ApiNode } from "@/lib/types";
import {
  answerLoopProbe,
  approveLoopPlan,
  loopPauseOf,
  closeLoopSession,
  getCourses,
  getGraph,
  getLoopPlan,
  getLoopSessionStatus,
  listLoopSessionsFor,
  nextLoopCheck,
  nextLoopProbe,
  postLoopAttempt,
  postLoopSelfExplain,
  requestLoopHint,
  requestLoopHintTurn,
  resumeSession,
  setLoopGoal,
  startLoopSession,
  streamLoopChat,
  streamLoopCheckAnswer,
  streamLoopPrequestionAnswer,
  type EnrolledCourse,
  type LoopCheckAnswer,
  type LoopCheckItem,
  type LoopCloseResponse,
  type LoopGoal,
  type LoopGoalProgress,
  type LoopDiagnosis,
  type LoopLearningScope,
  type LoopOpenSession,
  type LoopPendingGrade,
  type LoopPhase,
  type LoopPlanConcept,
  type LoopPlanStarting,
  type LoopPrequestion,
  type LoopPrequestionGuess,
  type LoopProbeItem,
  type LoopProbeAnswerResult,
  type LoopSelfExplain,
  type LoopSessionStatus,
  type LoopTurnResult,
  type StreamChatHandlers,
} from "@/lib/api";
import { useFlag } from "@/context/FlagsContext";
import { useStudyNavShown } from "../useRetentionNav";
import { LOOP_ANSWER_MAX } from "@/lib/inputLimits";
import { forgetEndedSession, noteLearningSession, useFeedbackHold } from "@/lib/feedbackPacing";
import { type DwellArm, dwellArm, useHypercorrectionDwell } from "@/lib/hypercorrectionDwell";
import { checkIsOpen, hintTurnEvents, initialLoopState, isGradedTurn, reduceLoopEvent } from "@/lib/learn/machine";
import { hasDeepLink, readDeepLink, useMilestoneLink } from "./deepLink";
import styles from "./LoopLearn.module.css";
import { GoalEditor, ScopeSummary } from "./LearningScope";
import { CrisisSupportCard, useCrisisSupport } from "../safety/CrisisSupportCard";
import { crisisSupportIn, crisisSupportInError, takeNoteCardShown, type CrisisSupport } from "@/lib/crisisSupport";
import { PrequestionCard, renderGuess } from "./PrequestionCard";
import { SelfExplainCard } from "./SelfExplainCard";
import { useRetentionDue } from "@/context/RetentionDueContext";
import { TutorSidebar } from "./tutor/TutorSidebar";
import { HomeSlot, RailSlot, useSessionArtifacts, type PanelConcept } from "./chat/ChatSlots";
import { ShowSessions } from "./chat/ChatHome";
import { ArtifactCard } from "./chat/artifacts/ArtifactCard";
import { ChatCourse } from "./chat/ChatCourse";
import { SessionMap } from "./tutor/SessionMap";
import { PhaseStepper } from "./tutor/PhaseStepper";
import { TutorDrawer } from "./tutor/TutorDrawer";
import { ChangeFade, Presence, SideSlide, useOpening } from "./tutor/ChangeFade";
import { useTutorLayout } from "./tutor/useTutorLayout";
import { answerLine, poseRow, useAnsweredChecks, useAnsweredProbes, useTypedAnswerFocus, type AnsweredProbe } from "./tutor/answered";
import { useTutorCourses, useTutorLists } from "./tutor/useTutorLists";
import { useSessionEdits } from "./tutor/useSessionEdits";
import { courseColor, mergeSessions, sessionToLeave, type TutorSessionRow } from "./tutor/sessions";
import tutorStyles from "./tutor/tutor.module.css";
import { CenteredCard } from "./CenteredCard";
import { ClosePanel } from "./ClosePanel";
import { claimWrapUpAsk, useWrapUpAsk } from "./WrapUpRating";
import { checkMeFailure, checkMeNote, FEEDBACK_PENDING_COPY } from "./checkNote";
import { TeachActions } from "./TeachActions";
import { SESSION_CLOSED_DETAIL, sessionRefusal } from "./sessionErrors";
import { withPlanHistory } from "./loopHistory";
import { dropInterruptedTurn } from "./chatRetry";
import { modalOpen } from "./modalOpen";
import { LOOP_GOAL_MAX_TARGETS, LOOP_GOAL_TEXT_MAX, OPEN_QUESTION_ID, hintDenial, type Draft, type HintView } from "./loopShared";
import { ProbeCard, ProbePanel } from "./ProbePanel";
import { PlanV2, goalLocked } from "./plan/PlanV2";
import { CheckCard } from "./CheckCard";
import { LoopNotices } from "./LoopNotices";
import { ReadOnlyTranscript } from "./ReadOnlyTranscript";
import {
  conceptAt, conceptGoal, currentConcept, dueLink, findRow, isOpenPhase, linkGoal, panelPlanOf, learnProgressOf,
  tutorTopTitle,
  weakestConcept, type ApprovedPlan,
} from "./tutor/sessionView";
import { TUTOR_GUTTER } from "./tutor/gutter";
import { PlanPills } from "./tutor/PlanPills";

import {
  ALREADY_GRADED_DETAIL, CHAT_NOTE, CLOSED_ELSEWHERE_COPY, CLOSE_RETRY_COPY, CONTINUE_MESSAGE, EMPTY_DRAFT, EXPLAIN_AGAIN_MESSAGE,
  LearnerStateHook, MAX_TIMER_MS, MOVED_ELSEWHERE_COPY, PREQUESTION_COMPOSER_COPY, PROBE_REFUSED_COPY, PROBE_UNAVAILABLE_COPY,
  SELF_EXPLAIN_GONE_DETAIL, SELF_EXPLAIN_SAVED_COPY, TEACHING, allOf, anyOf, asMsg, checkClosedCopy, draftAnswer, groundedExtra,
  statusPhase, toChat, type FocusAfter, type TutorView,
} from "./loopLearnParts";

export function LoopLearn() {
  const { userId } = useUser();
  const toast = useToast();
  // docs/safety/crisis-support.md: an action with no conversation to answer in
  // (a session start, a goal, a probe answer, a hint attempt) shows the card here
  const {
    intercept: interceptCrisis,
    dialog: crisisDialog,
    support: crisisDialogSupport,
  } = useCrisisSupport();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const [state, dispatch] = useReducer(reduceLoopEvent, undefined, initialLoopState);
  const [deepLink] = useState(() => readDeepLink(searchParams));

  // The Tutor shell (wireframes T1–T3, T17): which page the main column shows,
  // the tutor sidebar, the session panel, and the sessions they list.
  const [view, setView] = useState<TutorView>("session");
  const [courseView, setCourseView] = useState<string | null>(null);
  const [ungraded, setUngraded] = useState(false); // "Just ask": the session grades nothing (no Check me)
  const [sideQuery, setSideQuery] = useState("");
  const [paneOpenId, setPaneOpenId] = useState<string | null>(null); // the artifact open in the session's pane
  const { courseIds: dueCourseIds } = useRetentionDue();
  // A link to a page a `hide_*` flag hides would only land on the dashboard
  // (NavFeatureGate): with Study or the Library hidden, those links are not shown.
  // Study reads the nav's own answer (useStudyNavShown, as TopNav and the
  // Dashboard do): no Study link until the flags are in.
  const studyVisible = useStudyNavShown();
  const libraryVisible = useFlag("hide_library") !== "on";
  // The map is the dashboard's graph (the Tree page and hide_tree are gone, #950).
  const treeVisible = true;
  const quizVisible = useFlag("hide_quiz") !== "on";
  // tutor: this screen is Tutor; hide_tutor would not render LoopLearn
  // A session picked in another course: resumed once that course's sessions list.
  const pendingResume = useRef<string | null>(null);

  // Course + sessions
  const [courses, setCourses] = useState<EnrolledCourse[] | null>(null);
  const [courseId, setCourseId] = useState<string | null>(null);
  const listedCourses = useTutorCourses(courses, courseId, setCourseId);
  const [openSessions, setOpenSessions] = useState<LoopOpenSession[] | null>(null); // null = loading
  const [openComplete, setOpenComplete] = useState(true); // K29: it lists every open session
  const [sessionsError, setSessionsError] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  // a start from a page, until its session is here (tutor/opening.ts)
  const { adopt: adoptOpening, log: withOpening, ...opening } = useOpening(sessionId);
  const [readOnly, setReadOnly] = useState<{ id: string; topic: string; messages: ChatMsg[] } | null>(null);
  const [starting, setStarting] = useState(false);
  // A route the current view is waiting on failed (not a budget pause): the
  // panel offers a retry instead of sitting empty.
  const [loadError, setLoadError] = useState<"start" | "probe" | "plan" | null>(null);
  // docs/safety/crisis-support.md: a session start answered with the card (no
  // session was opened) shows it where the session would be
  const [startCrisis, setStartCrisis] = useState<CrisisSupport | null>(null);
  // A chat message the budget pause answered (no reply) comes back to the
  // composer: ChatPanel applies `text` whenever `key` changes.
  const [chatDraft, setChatDraft] = useState<{ text: string; key: number }>({ text: "", key: 0 });

  // Goals are session-owned. New sessions start whole-course unless the student
  // chose concepts: the goal editor, or a concept they clicked (K05: its node
  // id, never typed text matched to a concept); nothing is inherited across courses.
  const [goal, setGoal] = useState<LoopGoal | null>(null);
  const [goalProgress, setGoalProgress] = useState<LoopGoalProgress | null>(null);
  const [practiceUnavailable, setPracticeUnavailable] = useState<string[]>([]);
  const [diagnosis, setDiagnosis] = useState<LoopDiagnosis | null>(null);
  const [scopeReady, setScopeReady] = useState(false);
  const [scopeLoading, setScopeLoading] = useState(false);
  const [scopeError, setScopeError] = useState(false);
  const [goalEditor, setGoalEditor] = useState(false);
  const [goalBusy, setGoalBusy] = useState(false);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [startGoal, setStartGoal] = useState<LoopGoal | null>(null); // K30: the goal a start was refused on
  const goalButton = useRef<HTMLButtonElement>(null);

  // Probe
  const [probeItem, setProbeItem] = useState<LoopProbeItem | null>(null);
  const [probeDraft, setProbeDraft] = useState<Draft>(EMPTY_DRAFT);
  const [probeNote, setProbeNote] = useState<string | null>(null);
  const [probeCount, setProbeCount] = useState(0);
  const [probeBusy, setProbeBusy] = useState(false);
  // A26: the course has no check items — or (A128) none YET: the student's upload is being drafted
  const [noCheckItems, setNoCheckItems] = useState<"none" | "preparing" | null>(null);
  // A128: this session's course materials could not be retrieved (served once per session)
  const [materialsNote, setMaterialsNote] = useState(false);

  // Plan
  const [plan, setPlan] = useState<LoopPlanConcept[] | null>(null);
  // W3.1: GET /plan prereq pairs — kept through approve for SessionPanel
  const [planStarting, setPlanStarting] = useState<LoopPlanStarting[]>([]); 
  const [planBusy, setPlanBusy] = useState(false);
  const [planLoading, setPlanLoading] = useState(false);
  const [planGoalVersion, setPlanGoalVersion] = useState<number | undefined>(undefined);
  // The approved plan as GET /status reports it: the session panel's list after a reload
  const [approvedPlan, setApprovedPlan] = useState<ApprovedPlan | null>(null);

  // Teach / check / feedback
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<Draft>(EMPTY_DRAFT);
  const [attemptBusy, setAttemptBusy] = useState(false);
  const [hint, setHint] = useState<HintView>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintRetry, setHintRetry] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [feedbackPending, setFeedbackPending] = useState(false);
  const [pendingGrade, setPendingGrade] = useState<LoopPendingGrade | null>(null);
  // PKG-14: the session a graded check asked to rate (done.ask_rating); one click hides it
  // Wireframe T9: the last graded check's verdict, shown over the feedback turn
  const [verdict, setVerdict] = useState<{ verdict: string; nodeId: string | null; credit?: LoopTurnResult["credit"]; reasons?: LoopTurnResult["credit_reasons"]; correctOption?: string | null } | null>(null);
  // W2.5: ms Continue / probe Next holds after high-confidence wrong (server-scaled)
  const [feedbackDwellMs, setFeedbackDwellMs] = useState<DwellArm>(null);
  const hypercorrectionHold = useHypercorrectionDwell(feedbackDwellMs);
  // Spec §13 A138: the open segment-opening guess; A139: the open "why" prompt.
  // Both are server-driven: a served turn closes them and may open new ones.
  const [prequestion, setPrequestion] = useState<LoopPrequestion | null>(null);
  /** Spec §13 A138 (review fix): an unanswered guess card holds the composer. */
  const guessCardOpen = !!prequestion && !prequestion.answered;
  const [prequestionBusy, setPrequestionBusy] = useState(false);
  const [selfExplain, setSelfExplain] = useState<LoopSelfExplain | null>(null);
  const [selfExplainBusy, setSelfExplainBusy] = useState(false);
  const [explainDraft, setExplainDraft] = useState(false); // Z60: unsent "why" text holds the chat
  const [selfExplainSaved, setSelfExplainSaved] = useState(false);

  // Close
  const [close, setClose] = useState<LoopCloseResponse | null>(null);
  const [closeBusy, setCloseBusy] = useState(false);
  const [closeNote, setCloseNote] = useState<string | null>(null);
  // The wrap-up that asks "How was that session?" (claimWrapUpAsk), and its topic
  const [wrapUpAsk, setWrapUpAsk] = useWrapUpAsk(close);

  // Knowledge map
  const [graphLoading, setGraphLoading] = useState(false);
  const [graphError, setGraphError] = useState(false);
  const [graph, setGraph] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({ nodes: [], edges: [] });

  // A visible session id is not readiness: resume still reads its scope and
  // may pose a probe or materialise its plan. Let those operations settle before
  // wrapping up that session, rather than racing them against /close.
  const sessionTransitionBusy = anyOf(starting, scopeLoading, probeBusy, planLoading, planBusy, goalBusy, closeBusy, !!pendingGrade);

  // A session "generation": bumped whenever the screen switches session, so a
  // response for the previous one is dropped instead of landing on the new one.
  const gen = useRef(0);
  const bootKey = useRef<string | null>(null);
  const resumePending = useRef(true); // the deep link's ?resume= is honoured once
  const topicStarted = useRef(false); // the deep link's ?topic= starts a session once
  const lastStart = useRef<{ topic?: string; mode?: string; goal?: LoopGoal; ask?: boolean }>({}); // the start card's "Try again" repeats it
  const sessionRef = useRef<string | null>(null);
  // K26: re-enter the session on screen as the server now has it (set below,
  // once `resume` exists). One at a time.
  const resyncRef = useRef<(sid: string) => void>(() => {});
  const phaseRef = useRef<LoopPhase>("probe");
  const streamAbort = useRef<AbortController | null>(null);
  const turnEpoch = useRef(0); // a late recovery snapshot cannot undo a newer turn
  const countedAttempt = useRef<string | null>(null); // `${qh}:${text}` the server counted
  const hintEpoch = useRef(0);
  const earnedHint = useRef<{ sessionId: string; questionHash: string; rung: number } | null>(null);
  const mounted = useRef(true);
  const graphRequest = useRef(0);
  // spec §13 A135: where keyboard focus goes once an action settles (FocusAfter)
  const focusAfter = useRef<FocusAfter | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // The sidebar and the session panel: collapse when the conversation would
  // be too narrow, keep the student's own Show/Hide, return focus (U5, F6).
  const layout = useTutorLayout(rootRef, isMobile, allOf(view === "session", !!sessionId, !readOnly), sessionId);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const checkMeRef = useRef<HTMLButtonElement>(null);
  // spec §13 A139: the reply box of a "why" prompt that replaced the Continue row
  const selfExplainRef = useRef<HTMLTextAreaElement>(null);
  const invalidateHint = useCallback(() => {
    ++hintEpoch.current;
    earnedHint.current = null;
    setHintRetry(false);
    setHintBusy(false);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      streamAbort.current?.abort();
    };
  }, []);
  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId]);
  useEffect(() => {
    phaseRef.current = state.phase;
  }, [state.phase]);

  // The deep link is consumed at mount: drop it from the URL so a reload, or a
  // later session/course switch, never re-applies it (it was sticky).
  const urlCleaned = useRef(false);
  useEffect(() => {
    if (urlCleaned.current || !hasDeepLink(deepLink)) return;
    urlCleaned.current = true;
    router.replace(pathname || "/learn", { scroll: false });
  }, [deepLink, router, pathname]);

  const course = useMemo(() => courses?.find((c) => c.course_id === courseId) ?? null, [courses, courseId]);

  // Feedback pacing (lib/feedbackPacing.ts): the session on screen is the one a
  // feedback prompt counts against, and its wrap-up is what "How was that
  // session?" asks about once the student leaves /learn. Moving into another
  // session drops that marker. The row's topic is kept while it is listed: the
  // close drops it from the picker in the same render that shows the wrap-up.
  const listedTopic = openSessions?.find((s) => s.session_id === sessionId)?.topic || null;
  const lastListedTopic = useRef<{ sessionId: string; topic: string } | null>(null);
  useEffect(() => {
    if (sessionId && listedTopic) lastListedTopic.current = { sessionId, topic: listedTopic };
  }, [sessionId, listedTopic]);
  const courseName = course?.course_name;
  // The wrap-up asks "How was that session?" on its own screen (U9), so no ended
  // session is left for the shell to ask about after the student leaves /learn.
  useEffect(() => {
    if (!sessionId || readOnly) return;
    noteLearningSession(sessionId);
    forgetEndedSession();
  }, [sessionId, readOnly]);
  /** The wrap-up arrived: show it, and decide (once) whether it asks for a rating. */
  const showClose = useCallback((sid: string, r: LoopCloseResponse) => {
    setClose(r);
    const listed = lastListedTopic.current;
    const topic = (listed?.sessionId === sid ? listed.topic : courseName) || undefined;
    setWrapUpAsk(claimWrapUpAsk(sid) ? { sessionId: sid, topic } : null);
  }, [courseName, setWrapUpAsk]);

  const applyLearningScope = useCallback((payload: LoopLearningScope | null | undefined) => {
    if (!payload) return;
    if (payload.goal !== undefined) setGoal(payload.goal);
    if (payload.diagnosis !== undefined) setDiagnosis(payload.diagnosis);
    if (payload.goal_progress !== undefined) setGoalProgress(payload.goal_progress);
    if (payload.goal === null) setPracticeUnavailable([]);
    else if (payload.practice_unavailable_node_ids !== undefined) setPracticeUnavailable(payload.practice_unavailable_node_ids);
  }, []);
  const paused = state.budgetPause;
  const item = state.item;
  const hintLadder = useHintSteps(item);
  const verdictSkill = useVerdictSkill();
  const answeredChecks = useAnsweredChecks<NonNullable<typeof verdict>>();
  const answeredProbes = useAnsweredProbes();
  const checkOpen = checkIsOpen(state);
  const exhaustedPracticeAttempt = practiceUnavailable.some((id) => goalProgress?.attempted_node_ids.includes(id));

  // A daily (or per-minute) pause lifts at its reset time — never earlier, and
  // a session cap never (a new session starts fresh, A39). Owner question in
  // HANDOFF-13: whether a pause with no reset time should re-check on a timer.
  useEffect(() => {
    if (!paused || paused.sessionCapped || !paused.resetAt) return;
    const ms = Date.parse(paused.resetAt) - Date.now();
    if (Number.isNaN(ms) || ms > MAX_TIMER_MS) return;
    const t = setTimeout(() => dispatch({ type: "budget_clear" }), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [paused]);

  // ── Knowledge map ──────────────────────────────────────────────────────
  const refreshGraph = useCallback(async () => {
    if (!userId) return;
    const request = ++graphRequest.current;
    setGraphLoading(true);
    setGraphError(false);
    try {
      const g = await getGraph(userId);
      if (!mounted.current || request !== graphRequest.current) return;
      const nodes = ((g.nodes ?? []) as ApiNode[]).map((n) => apiToGraphNode(n, courses ?? []));
      const edges = ((g.edges ?? []) as ApiEdge[]).map((e) => ({
        source: e.source as string, target: e.target as string, strength: e.strength,
      }));
      setGraph({ nodes, edges });
    } catch {
      if (mounted.current && request === graphRequest.current) setGraphError(true);
    } finally {
      if (mounted.current && request === graphRequest.current) setGraphLoading(false);
    }
  }, [userId, courses]);

  const dropFromPicker = useCallback((sid: string) => {
    setOpenSessions((prev) => (prev ?? []).filter((s) => s.session_id !== sid));
  }, []);

  /** The session is closed (a 409 from any teaching route, or /status): show its
   *  stored close — POST /close is idempotent (A60) — and drop it from the picker. */
  const enterClosed = useCallback(async (sid: string) => {
    // A terminal close invalidates pre-close status/plan/hint requests too,
    // not only the active stream. Their snapshots must never reopen it.
    const g = ++gen.current;
    invalidateHint();
    streamAbort.current?.abort();
    setStarting(false);
    setScopeLoading(false);
    setProbeBusy(false);
    setPlanLoading(false);
    setPlanBusy(false);
    setGoalBusy(false);
    setCloseBusy(false);
    setFeedbackPending(false);
    setPendingGrade(null);
    setPrequestion(null);
    setSelfExplain(null);
    dispatch({ type: "check", item: null });
    dispatch({ type: "phase", phase: "close" });
    dropFromPicker(sid);
    try {
      const r = await closeLoopSession(sid, userId);
      if (g === gen.current) showClose(sid, r);
    } catch {
      if (g === gen.current) setCloseNote(CLOSED_ELSEWHERE_COPY);
    }
  }, [userId, dropFromPicker, invalidateHint, showClose]);

  // ── Error routing: a budget 429 is the banner, a closed session is the
  // close, anything else a toast — unless the screen already says it inline
  // (`shownInline`: a load error with its own Try again), because one event
  // gets one message, never a toast and an inline line both ───────────────
  const reportError = useCallback((err: unknown, fallback: string, opts?: { shownInline?: boolean }) => {
    const pause = loopPauseOf(err); // K11: the loop's tutor budget, or the daily AI limit
    if (pause) {
      dispatch({ type: "budget", level: "hard", resetAt: pause.resetAt, sessionCapped: pause.sessionCapped, pauseNovice: pause.pauseNovice, aiLimit: pause.aiLimit });
      return;
    }
    const { status, detail } = extractErrorDetail(err);
    const sid = sessionRef.current;
    const refusal = sessionRefusal(status, detail); // K26: closed (or gone), or moved
    if (refusal === "closed" && sid) {
      void enterClosed(sid);
      return;
    }
    if (refusal === "moved" && sid) {
      resyncRef.current(sid); // one in flight already re-reads it
      return;
    }
    if (opts?.shownInline) return;
    toast.error(humanizeError(err, fallback));
  }, [toast, enterClosed]);

  /** Apply GET /status: the phase, and the open item's pose or none. */
  const applyStatus = useCallback((sid: string, st: LoopSessionStatus) => {
    invalidateHint();
    applyLearningScope(st); setUngraded(st.ungraded === true); // a resumed "Just ask" session stays ungraded
    if (st.approved_plan) setApprovedPlan(st.approved_plan);
    if (st.practiced_node_ids) dispatch({ type: "practiced", nodeIds: st.practiced_node_ids }); // W3.2
    setPendingGrade(st.pending_grade ?? null);
    if (st.loop_phase === "close") {
      void enterClosed(sid);
      return;
    }
    dispatch({ type: "check", item: st.check ?? null });
    dispatch({ type: "phase", phase: statusPhase(st) });
    setFeedbackPending(statusPhase(st) === "feedback");
    // spec §13 A138/A139: an open guess or "why" prompt is restored read-only
    // (its pose row is already in the transcript)
    setPrequestion(st.prequestion ?? null);
    setSelfExplain(st.self_explain ?? null);
  }, [enterClosed, applyLearningScope, invalidateHint]);

  /** After a submission that did not settle (a 409, a stream error, Stop): the
   *  server may already have graded it, so re-read where the session stands.
   *  Read-only. If even that fails, the item is cleared (fail closed): "Check
   *  me" re-poses it while it is still open (/check/next is idempotent then). */
  const reconcile = useCallback(async (sid: string, g: number, epoch = turnEpoch.current) => {
    const current = () => g === gen.current && epoch === turnEpoch.current && sid === sessionRef.current;
    try {
      const st = await getLoopSessionStatus(sid, userId);
      if (current()) applyStatus(sid, st);
    } catch {
      if (current()) dispatch({ type: "check", item: null });
    }
  }, [userId, applyStatus]);

  // ── Session lifecycle ──────────────────────────────────────────────────
  const clearSessionView = useCallback(() => {
    ++turnEpoch.current;
    invalidateHint();
    streamAbort.current?.abort();
    streamAbort.current = null;
    dispatch({ type: "reset" });
    answeredChecks.clear();
    answeredProbes.clear();
    setReadOnly(null);
    setGoal(null);
    setGoalProgress(null);
    setPracticeUnavailable([]);
    setDiagnosis(null);
    setScopeReady(false);
    setScopeLoading(false);
    setScopeError(false);
    setGoalEditor(false);
    setGoalBusy(false);
    setGoalError(null);
    setStarting(false);
    setLoadError(null);
    setStartCrisis(null);
    setProbeItem(null);
    setProbeDraft(EMPTY_DRAFT);
    setProbeNote(null);
    setProbeCount(0);
    setProbeBusy(false);
    setNoCheckItems(null);
    setMaterialsNote(false);
    setPlan(null);
    setApprovedPlan(null);
    setPlanGoalVersion(undefined);
    setPlanBusy(false);
    setPlanLoading(false);
    setMessages([]);
    setStreamingText(null);
    setAttempt(EMPTY_DRAFT);
    setAttemptBusy(false);
    setHint(null);
    setHintBusy(false);
    setCheckNote(null);
    setCheckBusy(false);
    setFeedbackPending(false);
    setPendingGrade(null);
    setVerdict(null);
    setPrequestion(null);
    setPrequestionBusy(false);
    setSelfExplain(null);
    setSelfExplainBusy(false);
    setSelfExplainSaved(false);
    setClose(null);
    setCloseBusy(false);
    setCloseNote(null);
    countedAttempt.current = null;
  }, [invalidateHint, answeredChecks, answeredProbes]);

  const loadPlan = useCallback(async (sid: string, g: number) => {
    if (g !== gen.current) return;
    setPlanLoading(true);
    setLoadError(null);
    setPlan(null);
    setPlanStarting([]);
    setPlanGoalVersion(undefined);
    try {
      const r = await getLoopPlan(sid, userId);
      if (g !== gen.current) return;
      applyLearningScope(r);
      setScopeReady(true);
      setScopeError(false);
      setPlanGoalVersion(r.goal_version);
      setPlan(r.concepts ?? []);
      setPlanStarting(r.starting ?? []);
      if (r.phase) dispatch({ type: "phase", phase: r.phase }); // an empty plan teaches at once
    } catch (err) {
      if (g !== gen.current) return;
      setLoadError("plan");
      reportError(err, "Couldn't load today's plan.", { shownInline: true });
    } finally {
      if (g === gen.current) setPlanLoading(false);
    }
  }, [userId, reportError, applyLearningScope]);

  const nextProbe = useCallback(async (sid: string, g: number) => {
    if (g !== gen.current) return;
    setProbeBusy(true);
    setLoadError(null);
    try {
      const r = await nextLoopProbe(sid, userId);
      if (g !== gen.current) return;
      applyLearningScope(r);
      if (r.done) {
        setPendingGrade(null);
        setProbeItem(null);
        if (r.no_check_items) setNoCheckItems(r.preparing ? "preparing" : "none");
        dispatch({ type: "phase", phase: r.phase });
        if (r.phase === "plan") await loadPlan(sid, g);
      } else if ("pending_grade" in r) {
        setPendingGrade(r.pending_grade);
        setProbeItem(null);
      } else {
        setPendingGrade(null);
        setProbeItem(r);
        setProbeDraft(EMPTY_DRAFT);
      }
    } catch (err) {
      if (g !== gen.current) return;
      setLoadError("probe");
      reportError(err, "Couldn't load the next question.", { shownInline: true });
    } finally {
      if (g === gen.current) setProbeBusy(false);
    }
  }, [userId, loadPlan, reportError, applyLearningScope]);

  const loadLearningScope = useCallback(async (sid: string, g: number) => {
    if (g !== gen.current) return null;
    setScopeLoading(true);
    try {
      const response = await getLoopSessionStatus(sid, userId);
      if (g !== gen.current) return null;
      applyStatus(sid, response);
      setScopeReady(true);
      setScopeError(false);
      return response;
    } catch {
      if (g === gen.current) setScopeError(true);
      return null;
    } finally {
      if (g === gen.current) setScopeLoading(false);
    }
  }, [userId, applyStatus]);

  const resume = useCallback(async (s: LoopOpenSession) => {
    const g = ++gen.current;
    clearSessionView();
    setStarting(true);
    setSessionId(s.session_id);
    sessionRef.current = s.session_id;
    dispatch({ type: "phase", phase: s.phase });
    setFeedbackPending(s.phase === "feedback");
    try {
      try {
        const r = await resumeSession(s.session_id);
        if (g !== gen.current) return;
        setMessages(toChat(r.messages));
      } catch (err) {
        if (g === gen.current) toast.error(humanizeError(err, "Couldn't load this session's messages."));
      }
      if (g !== gen.current) return;
      const latest = await loadLearningScope(s.session_id, g);
      if (g !== gen.current) return;
      // Another tab may have edited the goal since /sessions was read. Continue
      // from authoritative status, never a stale list's phase or an extra pose write.
      const phase = latest ? statusPhase(latest) : s.phase;
      if (latest?.pending_grade) return; // Recover the saved result, not a new pose.
      if (phase === "probe") await nextProbe(s.session_id, g);
      else if (phase === "plan") await loadPlan(s.session_id, g);
    } finally {
      if (g === gen.current) setStarting(false);
    }
  }, [clearSessionView, nextProbe, loadPlan, loadLearningScope, toast]);
  const resyncing = useRef(false);
  useEffect(() => {
    resyncRef.current = (sid: string) => {
      if (resyncing.current || sid !== sessionRef.current) return;
      resyncing.current = true;
      toast.info(MOVED_ELSEWHERE_COPY);
      const s = { session_id: sid, topic: "", started_at: "", phase: phaseRef.current };
      void resume(s).finally(() => { resyncing.current = false; });
    };
  }, [resume, toast]);

  const openReadOnly = useCallback(async (id: string) => {
    const g = ++gen.current;
    clearSessionView();
    setSessionId(null);
    sessionRef.current = null;
    try {
      const r = await resumeSession(id);
      if (g !== gen.current) return;
      setReadOnly({ id, topic: r.session?.topic ?? "", messages: toChat(r.messages) });
    } catch {
      // the same retry state as a failed /sessions — never a probe
      if (g === gen.current) setSessionsError(true);
    }
  }, [clearSessionView]);

  /** Wrap up the open session being left (A60's wrap-up), so sessions do not
   *  pile up open. True when a new session may start: closed now, or already
   *  closed elsewhere, and the screen is still on it. A close that cannot run
   *  now (409) shows why and starts nothing. */
  const wrapUpLeaving = useCallback(async (leaving: string): Promise<boolean> => {
    const g0 = gen.current;
    setStarting(true);
    try {
      await closeLoopSession(leaving, userId);
    } catch (err) {
      if (g0 !== gen.current) return false;
      setStarting(false);
      const { status, detail } = extractErrorDetail(err);
      if (sessionRefusal(status, detail) === "closed") {
        // already closed elsewhere, or gone (K26): nothing to wrap up
      } else if (status === 409 && detail) {
        setCloseNote(CLOSE_RETRY_COPY[detail] ?? detail);
        return false;
      } else {
        reportError(err, "Couldn't wrap up the current session.");
        return false;
      }
    }
    dropFromPicker(leaving);
    return g0 === gen.current;
  }, [userId, reportError, dropFromPicker]);

  /** Adopt a started session: its id, scope, opener and budget. False when the
   *  crisis-support card answered instead (no session was opened). Send to
   *  tutor's note matched: the card beside the session, unless the notetaker
   *  just showed it (`cardShown`). */
  const adoptStarted = useCallback((r: Awaited<ReturnType<typeof startLoopSession>>, cardShown: boolean): boolean => {
    const crisisSupport = crisisSupportIn(r);
    if (crisisSupport && !r.crisis_support_alongside) { setStartCrisis(crisisSupport); return false; } // no session was opened
    if (crisisSupport && !cardShown) interceptCrisis(r);
    setSessionId(r.session_id);
    sessionRef.current = r.session_id;
    adoptOpening(r.session_id);
    applyLearningScope(r);
    setScopeReady(true);
    if (r.initial_message) setMessages([asMsg("assistant", r.initial_message, groundedExtra(r))]);
    if (r.materials_unavailable) setMaterialsNote(true); // A128: the opener's retrieval failed
    if (r.budget?.level === "hard") {
      // A27: a capped student still gets the template opener and the probe
      dispatch({ type: "budget", level: "hard", resetAt: r.budget.reset_at, sessionCapped: r.budget.session_capped, pauseNovice: r.budget.pause_novice });
    }
    return true;
  }, [applyLearningScope, interceptCrisis, adoptOpening]);

  /** List a session the first /probe/next materialised, at the picker's front. */
  const listStarted = useCallback((sid: string, topic: string) => {
    setOpenSessions((prev) => {
      const list = prev ?? [];
      if (list.some((x) => x.session_id === sid)) return list;
      const row: LoopOpenSession = { session_id: sid, topic, started_at: new Date().toISOString(), phase: "probe" };
      return [row, ...list];
    });
  }, []);

  /** Start a session and its probe. `closeCurrent` (the "New session" button):
   *  the open session being left is closed first (A60's wrap-up), so sessions
   *  do not pile up open; a close that cannot run now (409) starts nothing.
   *  With none on screen (a read-only transcript), the course's listed open
   *  session is the one left (Z64: one open session per course). */
  const newSession = useCallback(async (
    { closeCurrent = false, topic, mode, goal, ask }: { closeCurrent?: boolean; topic?: string; mode?: string; goal?: LoopGoal; ask?: boolean } = {},
  ) => {
    if (!courseId || !userId || sessionTransitionBusy) return;
    lastStart.current = { topic, mode, goal, ask };
    // An explicit start wins over a boot that has not listed the sessions yet.
    bootKey.current = `${userId}:${courseId}`;
    const leaving = closeCurrent ? sessionToLeave(sessionRef.current, isOpenPhase(state.phase), openSessions) : null;
    if (leaving && !(await wrapUpLeaving(leaving))) return;
    const g = ++gen.current;
    clearSessionView();
    setSessionId(null);
    sessionRef.current = null;
    setStarting(true);
    const title = topic || course?.course_name || "";
    // G1: a start on Send to tutor's note title, unchanged, names the note
    const fromNoteId = deepLink.note && topic === deepLink.topic ? deepLink.note : null;
    const cardShown = !!fromNoteId && takeNoteCardShown(fromNoteId);
    try {
      // K05/K30: a session on chosen concepts starts on them (StartSessionBody.goal)
      const r = await startLoopSession(userId, courseId, title, mode, goal, fromNoteId, !!ask);
      if (g !== gen.current || !adoptStarted(r, cardShown)) return;
      setUngraded(!!ask); // "Just ask" (ungraded chat) skips the check-in: it teaches from the first message
      if (ask) dispatch({ type: "phase", phase: "teach" }); else await nextProbe(r.session_id, g);
      if (g !== gen.current) return;
      // the first /probe/next materialised the session row: list it
      listStarted(r.session_id, title);
    } catch (err) {
      if (g !== gen.current) return;
      // docs/safety/crisis-support.md: a refused start (a 429, a 500) can carry
      // the card (b2-data's note-matched screen, via ErrorCardMiddleware) —
      // the student never gets a refusal without it, unless Send to tutor
      // just showed it for this note.
      if (!cardShown) interceptCrisis({ crisis_support: crisisSupportInError(err) });
      if (goal && extractErrorDetail(err).status === 422) {
        // K05/K30: a concept the course no longer has — choose again, never a retry that fails again
        setStartGoal(goal);
        setGoalError(humanizeError(err, "Confirm 1–12 concepts from this course."));
        setView("goal");
        return;
      }
      setLoadError("start"); // never an empty probe: the start card offers a retry
      reportError(err, "Couldn't start a session.", { shownInline: true });
    } finally {
      if (g === gen.current) setStarting(false);
    }
  }, [courseId, userId, course, deepLink, state.phase, openSessions, sessionTransitionBusy, clearSessionView, nextProbe, reportError, wrapUpLeaving, adoptStarted, listStarted, interceptCrisis]);

  const loadSessions = useCallback(async () => {
    if (!courseId || !userId) return;
    const g = ++gen.current;
    const wanted = resumePending.current ? (pendingResume.current ?? deepLink.resume) : null;
    pendingResume.current = null;
    let listed: Awaited<ReturnType<typeof listLoopSessionsFor>>;
    try {
      listed = await listLoopSessionsFor(userId, courseId, wanted);
    } catch {
      // never falls through to a new session or a probe (spec §11.3)
      if (g === gen.current) setSessionsError(true);
      return;
    }
    if (g !== gen.current) return;
    resumePending.current = false;
    const list = listed.sessions;
    setSessionsError(false);
    setOpenSessions(list);
    setOpenComplete(listed.complete);
    const found = wanted ? listed.resume : null;
    if (found) {
      if (found.course_id !== courseId && courses?.some((c) => c.course_id === found.course_id)) {
        // an open loop session in another of the student's courses: switch to it
        bootKey.current = `${userId}:${found.course_id}`;
        setCourseId(found.course_id);
        let others: LoopOpenSession[] = [];
        try {
          const other = await listLoopSessionsFor(userId, found.course_id, null);
          others = other.sessions;
          setOpenComplete(other.complete);
        } catch {
          // the picker is a convenience; the named session still resumes
        }
        if (g !== gen.current) return;
        setOpenSessions(others.some((s) => s.session_id === found.session_id) ? others : [found, ...others]);
      } else if (!list.some((s) => s.session_id === found.session_id)) {
        setOpenSessions([...list, found]); // past the picker's limit: list it too
      }
      await resume(found);
    } else if (wanted) {
      await openReadOnly(wanted); // a legacy (or closed) session: read-only
    } else if (deepLink.topic && !topicStarted.current) {
      // a "learn this" link from the map starts on its concept (its goal, K05), once
      topicStarted.current = true;
      await newSession({ topic: deepLink.topic, mode: deepLink.mode, goal: linkGoal(deepLink, courseId) });
    } else {
      // wireframe T1: the Tutor home, never a probe the student did not ask
      // for. Open sessions wait in the sidebar: a reload or a course switch
      // lands here, not in the last session (owner, 2026-12-01)
      setView((v) => (v === "session" ? "home" : v));
    }
  }, [courseId, userId, courses, deepLink, openReadOnly, resume, newSession]);

  const loadCourses = useCallback(async () => {
    if (!userId) return;
    try {
      const r = await getCourses(userId);
      if (!mounted.current) return;
      const list = r.courses ?? [];
      setCourses(list);
      // ?course= picks the course when the student is enrolled in it
      setCourseId((prev) => prev ?? list.find((c) => c.course_id === deepLink.course)?.course_id ?? null); // else useTutorCourses picks
    } catch {
      if (mounted.current) setSessionsError(true);
    }
  }, [userId, deepLink]);

  // ── Boot: courses → sessions (once per user + course) ───────────────────
  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    if (!userId || !courseId || !courses) return;
    const key = `${userId}:${courseId}`;
    if (bootKey.current === key) return; // StrictMode re-runs must not start twice
    bootKey.current = key;
    void loadSessions();
  }, [userId, courseId, courses, loadSessions]);

  useEffect(() => {
    if (courses) void refreshGraph();
  }, [courses, refreshGraph]);

  const retryLearningScope = async () => {
    if (!sessionId) return;
    const g = gen.current;
    const latest = await loadLearningScope(sessionId, g);
    if (!latest || g !== gen.current) return;
    const phase = statusPhase(latest);
    if (phase === "probe") await nextProbe(sessionId, g);
    else if (phase === "plan") await loadPlan(sessionId, g);
  };

  const retrySessions = () => {
    setSessionsError(false);
    setOpenSessions(null);
    if (!courses) void loadCourses();
    else void loadSessions();
  };

  // ── Tutor shell: sidebar, home, course page, all sessions ────────────────
  // Every session the student has, across courses (the sidebar's recents, T2,
  // T3), a course page's material (read once, when one first opens) and the
  // reviews due — each read failure shown as one, with a retry (F11).
  const lists = useTutorLists({
    userId, sessionId, sessionClosed: state.phase === "close", studyVisible,
  });
  const sessionRows = useMemo(
    () => mergeSessions(lists.recent, openSessions, courseId, openComplete), [lists.recent, openSessions, courseId, openComplete],
  );
  /** Let go of the session on screen (its turns, its id). */
  const letGo = () => { ++gen.current; clearSessionView(); setSessionId(null); sessionRef.current = null; };
  // K31: rename and delete a recent; deleting the one on screen lets go of it and goes home.
  const edits = useSessionEdits({ userId, toast, lists, setOpenSessions,
    onDeleted: (id) => { if (id === sessionRef.current || id === readOnly?.id) { letGo(); setView("home"); } } });
  /** Show another course: its sessions load (and an open one resumes) behind the page. */
  const switchCourse = (v: string) => { if (v !== courseId) { letGo(); setOpenSessions(null); setCourseId(v); } };
  const { closeDrawer } = layout;
  const showHome = () => { setView("home"); closeDrawer(); };
  /** A course's page (a milestone link opens its course). */
  const showCourse = (id: string) => { switchCourse(id); setCourseView(id); setView("course"); closeDrawer(); };
  useMilestoneLink(deepLink, courses, showCourse);
  /** A listed session: an open one resumes; a wrapped-up one opens read-only (T14). */
  const openRow = (row: TutorSessionRow) => {
    setView("session");
    closeDrawer();
    if (row.id === sessionId && !readOnly) return;
    if (row.courseId && row.courseId !== courseId && courses?.some((c) => c.course_id === row.courseId)) {
      pendingResume.current = row.id;
      resumePending.current = true;
      switchCourse(row.courseId);
      return;
    }
    const listed = openSessions?.find((s) => s.session_id === row.id);
    if (listed) void resume(listed);
    else if (row.open) resumeUnlisted(row.id); // K29: past the open list's cap
    else void openReadOnly(row.id);
  };
  /** An open session the course's capped list left out: found by id, as a ?resume= link is. */
  const resumeUnlisted = (id: string) => {
    pendingResume.current = id;
    resumePending.current = true;
    void loadSessions();
  };
  /** T1's start: a new session (the open one on screen is wrapped up first),
   *  on the concepts of `goal` when one was chosen (K05, K30). */
  const startGuided = (opts: { topic?: string; goal?: LoopGoal; ask?: boolean; typed?: boolean } = {}) => {
    setView("session");
    // the session shows at once, as a conversation: what was typed is its first message (tutor/opening.ts)
    return opening.start(opts, () => newSession({ closeCurrent: true, topic: opts.topic, mode: deepLink.mode, goal: opts.goal, ask: opts.ask }));
  };
  const retryStart = () => newSession(lastStart.current);

  // ── Probe ──────────────────────────────────────────────────────────────
  /** After a graded answer: the probe's last answer already moved the session
   *  to `plan` (a /probe/next now would 409), otherwise the next item. */
  const advanceProbe = async (done: boolean, g: number) => {
    if (!sessionId || hypercorrectionHold) return;
    setFeedbackDwellMs(null);
    if (done) {
      setProbeItem(null);
      dispatch({ type: "phase", phase: "plan" });
      await loadPlan(sessionId, g);
    } else {
      await nextProbe(sessionId, g);
    }
  };

  const applyProbeAnswer = async (r: LoopProbeAnswerResult, g: number) => {
    applyLearningScope(r);
    if (r.graded) {
      setPendingGrade(null);
      void refreshGraph();
      setProbeCount((n) => n + 1);
      // no right or wrong during the check-in (Chat.dc.html): on to the next
      await advanceProbe(r.probe_done, g);
      return;
    }
    if (r.refused) {
      setProbeNote(PROBE_REFUSED_COPY);
      return;
    }
    setProbeNote(PROBE_UNAVAILABLE_COPY);
    if (sessionId) await nextProbe(sessionId, g);
  };

  /** A check-in answer: the card's pick, or (`typed`) a written one sent from the composer. */
  const submitProbe = async (idk: boolean, typed?: string) => {
    if (!sessionId || !probeItem || probeBusy || pendingGrade) return;
    focusAfter.current = "probe-answer"; // a new item, the answer or the plan takes focus first
    ++turnEpoch.current;
    const g = gen.current;
    // an idk states no confidence (spec §13 A127)
    const draft = typed === undefined ? probeDraft : { ...probeDraft, answer: typed };
    const a: LoopCheckAnswer = idk ? { idk: true } : draftAnswer(draft, probeItem.format);
    // once answered, the card stays in the log after the row it followed, then the answer's bubble
    const asked = { anchor: messages[messages.length - 1]?.id ?? null, item: probeItem, draft, number: probeCount + 1 };
    setProbeBusy(true);
    setProbeNote(null);
    try {
      const r = await answerLoopProbe(sessionId, userId, probeItem.question_hash, a);
      if (g !== gen.current) return;
      if (interceptCrisis(r)) { setProbeDraft(EMPTY_DRAFT); return; } // still posed, ungraded
      if (r.graded) {
        answeredProbes.add(asked);
        setMessages((prev) => [...prev, asMsg("user", answerLine(asked.item, draft, idk))]);
      }
      await applyProbeAnswer(r, g);
    } catch (err) {
      if (g === gen.current) {
        reportError(err, "Couldn't send that answer.");
        void reconcile(sessionId, g);
      }
    } finally {
      if (g === gen.current) setProbeBusy(false);
    }
  };

  const saveGoal = async (requested: LoopGoal | null) => {
    if (!sessionId || !courseId || goalBusy || !scopeReady || pendingGrade) return;
    if (state.phase !== "probe" && state.phase !== "plan") return;
    const ownIds = new Set(graph.nodes.filter((n) => n.course_id === courseId && !n.is_subject_root).map((n) => n.id));
    if (requested && (requested.text.length > LOOP_GOAL_TEXT_MAX || requested.target_node_ids.length < 1 || requested.target_node_ids.length > LOOP_GOAL_MAX_TARGETS ||
      requested.target_node_ids.some((id) => !ownIds.has(id)))) {
      setGoalError(`Confirm 1–${LOOP_GOAL_MAX_TARGETS} concepts from this course.`);
      return;
    }
    const sid = sessionId;
    const g = ++gen.current;
    setGoalBusy(true);
    setGoalError(null);
    try {
      const response = await setLoopGoal(sid, userId, requested);
      if (g !== gen.current) return;
      if (interceptCrisis(response)) return; // the goal was not stored
      applyLearningScope(response);
      setGoalProgress(response.goal_progress ?? null);
      setScopeReady(true);
      setGoalEditor(false);
      setProbeItem(null);
      setProbeDraft(EMPTY_DRAFT);
      setProbeCount(0);
      setNoCheckItems(null);
      setPlan(null);
      setPlanGoalVersion(undefined);
      setLoadError(null);
      dispatch({ type: "phase", phase: response.phase });
      if (response.phase === "probe") await nextProbe(sid, g);
      else if (response.phase === "plan") await loadPlan(sid, g);
      requestAnimationFrame(() => { if (g === gen.current) goalButton.current?.focus(); });
    } catch (error) {
      if (g !== gen.current) return;
      setGoalError(humanizeError(error, "Couldn't save your goal. Try again."));
      if (extractErrorDetail(error).status === 409) {
        try {
          const latest = await getLoopSessionStatus(sid, userId);
          if (g !== gen.current) return;
          applyStatus(sid, latest);
          if (!["probe", "plan"].includes(statusPhase(latest))) {
            setGoalEditor(false);
            toast.info(humanizeError(error, "This session's plan has started. Choose New session to set a different goal."));
          }
        } catch { /* keep the draft and error available for retry */ }
      }
    } finally {
      if (g === gen.current) setGoalBusy(false);
    }
  };

  /** Spec §13 A138: a guess the server just posed (plan approval, a turn that
   *  opened the next segment, a closed "why" prompt that held it back). The
   *  server saved its pose as an assistant row; the log mirrors it and hides
   *  it while the card shows it. */
  const showPrequestion = useCallback((pq: LoopPrequestion | null | undefined) => {
    if (!pq?.question_hash) return;
    setPrequestion(pq);
    if (pq.text) setMessages((prev) => [...prev, asMsg("assistant", pq.text)]);
  }, []);

  // ── Plan ───────────────────────────────────────────────────────────────
  const approvePlan = async () => {
    if (!sessionId || !plan || plan.length === 0 || planBusy) return;
    focusAfter.current = "teaching";
    const g = gen.current;
    setPlanBusy(true);
    try {
      const ids = plan.map((concept) => concept.node_id);
      const r = planGoalVersion === undefined
        ? await approveLoopPlan(sessionId, userId, ids)
        : await approveLoopPlan(sessionId, userId, ids, planGoalVersion);
      if (g === gen.current) {
        dispatch({ type: "phase", phase: r.phase });
        // the panel and the phase line follow the approved order from its first concept
        setApprovedPlan({ concepts: plan, cursor: 0 });
        setGoalProgress((current) => current?.status === "continue_available" ? null : current);
        // spec §13 A138: the first segment opens on its ungraded guess; with
        // none, the tutor starts teaching the plan's first concept at once
        showPrequestion(r.prequestion);
        if (!r.prequestion?.question_hash && plan[0]) send(`Teach me about ${plan[0].concept_name}.`);
      }
    } catch (err) {
      if (g !== gen.current) return;
      // A 409 (the plan changed) reloads it with its own inline error and retry.
      const stale = extractErrorDetail(err).status === 409;
      reportError(err, "Couldn't save the plan.", { shownInline: stale });
      if (g !== gen.current) return;
      if (stale) {
        setPlan(null);
        setLoadError("plan");
        await retryLearningScope();
      }
    } finally {
      if (g === gen.current) setPlanBusy(false);
    }
  };

  // ── Streamed turns (chat + explicit submissions) ─────────────────────────
  /** A check the server activated (a teach turn's done.check, or "Check me"):
   *  the pose, which the server also saved as an assistant row. The document
   *  is now in `check` (PKG-07 `_phase_for`), whatever the turn's own phase. */
  const applyActivated = useCallback((check: LoopCheckItem | null | undefined) => {
    if (!check?.prompt) return;
    invalidateHint();
    dispatch({ type: "check", item: check });
    dispatch({ type: "phase", phase: "check" });
    const pose = check.prompt;
    setMessages((prev) => [...prev, asMsg("assistant", pose)]);
    setAttempt(EMPTY_DRAFT);
    setHint(null);
    setCheckNote(null);
  }, [invalidateHint]);

  /** A served turn's `done` (the crisis card aside): the final reply, the
   *  grade, the phase, learner state, the next check, the teach prompts and
   *  the budget. */
  const applyServedTurn = useCallback((
    res: LoopTurnResult,
    { submission, streamed, hardSeen }: { submission: boolean; streamed: string; hardSeen: boolean },
  ) => {
    // done.reply is always the final, leak-stripped text (A46) — never the tokens
    const text = res.reply ?? streamed;
    if (text) setMessages((prev) => [...prev, asMsg("assistant", text, groundedExtra(res))]);
    // #761 (B4): a replay re-sends a reply the server already persisted —
    // {reply, graph_update, mastery_changes: [], replayed: true}, no phase,
    // check or learner state. Its turn's state changes already happened, so
    // an absent field here is not a "clear": nothing else is applied.
    if (res.replayed) return;
    if (res.approved_plan) setApprovedPlan(res.approved_plan); // K08: the server moved the plan's cursor
    if (submission && res.graded) {
      setVerdict(res.verdict ? { verdict: res.verdict, nodeId: res.learner_state?.[0]?.node_id ?? state.focusNodeId, credit: res.credit, reasons: res.credit_reasons, correctOption: res.correct_option ?? null } : null);
      setFeedbackDwellMs(dwellArm(res.feedback_dwell_ms));
      setPendingGrade(null);
      // graded — correct, not yet, idk, or a refusal the server graded as idk:
      // the item takes no more answers
      dispatch({ type: "check", item: null });
      setAttempt(EMPTY_DRAFT);
      setHint(null);
    }
    if (res.materials_unavailable) setMaterialsNote(true); // A128: the server sends it once per session
    if (res.phase) dispatch({ type: "phase", phase: res.phase });
    setFeedbackPending(false); // only a successful done means feedback was served
    setCheckNote(null);
    for (const learnerState of res.learner_state ?? []) {
      dispatch({ type: "learner_state", state: learnerState, graded: isGradedTurn(res) }); // W3.2
    }
    applyActivated(res.check);
    // spec §13 A138/A139: a served turn closes any open guess or "why" prompt
    // (the server superseded it) and may open new ones
    setSelfExplain(res.self_explain ?? null);
    setPrequestion(null);
    showPrequestion(res.prequestion);
    if (res.budget?.level === "hard") {
      dispatch({ type: "budget", level: "hard", resetAt: res.budget.reset_at, sessionCapped: res.budget.session_capped, pauseNovice: res.budget.pause_novice });
    } else if (!hardSeen) {
      dispatch({ type: "budget_clear" }); // a tutor turn got through
    }
  }, [applyActivated, showPrequestion, state.focusNodeId]);

  /** The check an answer was for is gone server-side (current is null): free
   *  the box, say why, and let the caller select another check. */
  const dropClosedCheck = useCallback((copy: string, then?: () => void) => {
    setPendingGrade(null);
    dispatch({ type: "check", item: null });
    setAttempt(EMPTY_DRAFT);
    setHint(null);
    toast.info(copy);
    then?.();
  }, [toast]);

  /** A turn that threw while this screen still owns it: what streamed stays,
   *  marked interrupted; a submission that may have been graded is re-read;
   *  then the error is routed (a pause, an already-graded resend, or a toast). */
  const failedTurn = useCallback((err: unknown, t: {
    submission: boolean; recover: boolean; sid: string | null; g: number; epoch: number;
    streamed: string; hardSeen: boolean; aborted: boolean; onPaused?: () => void; retryText?: string;
    onCheckClosed?: () => void;
  }) => {
    const { status, detail } = extractErrorDetail(err);
    const closed = sessionRefusal(status, detail) === "closed"; // reportError shows the close
    const checkClosed = checkClosedCopy(t.submission, status, detail);
    // ADR 0020: what streamed stays, marked interrupted; a chat message the tutor
    // never answered offers Retry (a pause gives it back through onPaused, a
    // close has nothing to retry), and after an error it is back in the composer.
    const retryText = t.hardSeen || loopPauseOf(err) || closed ? undefined : t.retryText;
    if (t.streamed || retryText) setMessages((prev) => [...prev, { ...asMsg("assistant", t.streamed), interrupted: true, retryText }]);
    if (retryText && !t.aborted) setChatDraft((d) => ({ text: retryText, key: d.key + 1 }));
    // The grade lands BEFORE the feedback stream starts: a submission that did
    // not settle (409 already graded, a mid-stream error, Stop) re-reads the
    // session so the answer box never sticks on a graded item.
    if (t.recover && t.sid && !closed && !checkClosed) void reconcile(t.sid, t.g, t.epoch);
    if (t.aborted) return;
    if (checkClosed) {
      dropClosedCheck(checkClosed, t.onCheckClosed);
      return;
    }
    // At the hard level the stream ends with no `done`: that is the pause, not an error.
    if (t.hardSeen) {
      t.onPaused?.();
      return;
    }
    if (t.submission && status === 409 && detail === ALREADY_GRADED_DETAIL) return;
    if (loopPauseOf(err)) t.onPaused?.(); // a pause: reportError shows the pause banner
    reportError(err, "The tutor couldn't answer. Try again.");
  }, [reconcile, reportError, dropClosedCheck]);

  const runTurn = useCallback(async (
    run: (h: StreamChatHandlers) => Promise<LoopTurnResult>,
    { submission = false, onPaused, retryText, onCheckClosed }: {
      submission?: boolean; onPaused?: () => void; retryText?: string; onCheckClosed?: () => void;
    } = {},
  ): Promise<LoopTurnResult | null> => {
    // A hint may still be in flight when the learner submits: its previous
    // phase/question must never overwrite the newer turn. A chat turn waits for
    // a hint instead (F7: the composer is held) and keeps an earned hint's grant
    // — the server raised the rung and charged it; the item is still posed.
    if (submission) invalidateHint();
    streamAbort.current?.abort();
    const controller = new AbortController();
    streamAbort.current = controller;
    const g = gen.current;
    const sid = sessionRef.current;
    const epoch = ++turnEpoch.current;
    const recoveringFeedback = feedbackPending;
    let feedbackStarted = false;
    let streamed = "";
    let hardSeen = false;
    setSelfExplainSaved(false);
    // Abort is cooperative: a queued event may arrive after Stop or a session
    // switch. Only the currently owned, live stream may change the learner UI.
    const ownsTurn = () => mounted.current && g === gen.current && streamAbort.current === controller;
    const acceptsEvents = () => ownsTurn() && !controller.signal.aborted;
    setStreamingText("");
    const handlers: StreamChatHandlers = {
      signal: controller.signal,
      onToken: (d) => {
        if (!acceptsEvents()) return;
        streamed += d;
        setStreamingText(streamed);
      },
      // A46: discard every token streamed so far; the current text follows
      onRetract: () => {
        if (!acceptsEvents()) return;
        streamed = "";
        setStreamingText("");
      },
      onPhase: (p) => {
        if (!acceptsEvents()) return;
        dispatch({ type: "phase", phase: p });
        setFeedbackPending(p === "feedback");
        if (p === "feedback") {
          setPendingGrade(null);
          feedbackStarted = true; // the server committed the grade before this stream
          dispatch({ type: "check", item: null });
          setAttempt(EMPTY_DRAFT);
          setHint(null);
        }
      },
      onCheck: (c) => { if (acceptsEvents()) dispatch({ type: "check", item: c }); },
      onLearnerState: (s) => { if (acceptsEvents()) dispatch({ type: "learner_state", state: s }); },
      onBudget: (b) => {
        if (!acceptsEvents()) return;
        if (b.level === "hard") hardSeen = true;
        dispatch({ type: "budget", level: b.level, resetAt: b.reset_at, sessionCapped: b.session_capped, pauseNovice: b.pause_novice });
      },
    };
    try {
      // K10: a result is the saved turn — Stop pressed after `done`, while its
      // reply was still typing out, keeps it (the loop streams resolve with it)
      const res = await run(handlers);
      if (!ownsTurn()) return null;
      // docs/safety/crisis-support.md: the card instead of a tutor turn — nothing
      // was graded or recorded, so phase, check item and learner state stay as
      // they were (an answered item stays posed)
      const crisisSupport = crisisSupportIn(res);
      if (crisisSupport) {
        setMessages((prev) => [...prev, { ...asMsg("assistant", res.reply ?? ""), crisisSupport }]);
        if (submission) setAttempt(EMPTY_DRAFT);
        setCheckNote(null);
        return res;
      }
      applyServedTurn(res, { submission, streamed, hardSeen });
      return res;
    } catch (err) {
      if (!ownsTurn()) return null;
      failedTurn(err, {
        submission, recover: submission || feedbackStarted || recoveringFeedback, sid, g, epoch,
        streamed, hardSeen, aborted: controller.signal.aborted, onPaused, retryText, onCheckClosed,
      });
      return null;
    } finally {
      if (streamAbort.current === controller) {
        streamAbort.current = null;
        setStreamingText(null);
      }
    }
  }, [invalidateHint, feedbackPending, applyServedTurn, failedTurn]);

  const send = (text: string) => {
    // A budget pause does not stop a message: the server screens it for a crisis
    // before any budget or rate limit, so a paused student in crisis still gets
    // the support card (docs/safety/crisis-support.md). Anything else the pause
    // answers with no reply, and the message goes back into the composer. While
    // a hint loads, nothing is sent: the hint the server already charged for
    // would be lost (F7).
    if (!sessionId || starting || scopeLoading || pendingGrade || hintBusy) return;
    focusAfter.current = "turn"; // a check the turn poses takes focus first
    const userMsg = asMsg("user", text);
    setMessages((prev) => [...prev, userMsg]);
    void runTurn((h) => streamLoopChat(sessionId, userId, text, h), {
      retryText: text,
      onPaused: () => {
        setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
        setChatDraft((d) => ({ text, key: d.key + 1 }));
      },
    });
  };

  const stop = () => streamAbort.current?.abort();
  /** ADR 0020 Retry: the failed pair leaves the log and the message is sent again
   *  (and leaves the composer, if it is still there unchanged, so it is not sent twice). */
  const retryTurn = (m: ChatMsg) => {
    const text = m.retryText;
    if (!text || streamingText !== null || !sessionId || starting || scopeLoading || pendingGrade || hintBusy) return;
    setMessages((prev) => dropInterruptedTurn(prev, m.id, text));
    if (composerRef.current?.value === text) setChatDraft((d) => ({ text: "", key: d.key + 1 }));
    send(text);
  };

  /** A check's answer: the card's pick, or (`typed`) a written answer sent from the composer. */
  const submitAttempt = async (idk: boolean, typed?: string) => {
    if (!sessionId || !item || attemptBusy || pendingGrade || hintBusy) return;
    focusAfter.current = "answered";
    const g = gen.current;
    const draft = typed === undefined ? attempt : { ...attempt, answer: typed };
    // an idk states no confidence (spec §13 A127)
    const a: LoopCheckAnswer = idk ? { idk: true } : draftAnswer(draft, item.format);
    setMessages((prev) => [...prev, asMsg("user", answerLine(item, draft, idk))]);
    // the card stays in the log under its pose, as the record, once graded
    answeredChecks.posed({ anchor: poseRow(messages, item.prompt), item, draft, ladder: hintLadder.view, concept: conceptAt(conceptNames, currentNodeId, null), idk });
    verdictSkill.snapshot(state.learnerState); // the skill change's "before"
    setAttemptBusy(true);
    let checkClosed = false;
    const res = await runTurn(
      (h) => streamLoopCheckAnswer(sessionId, userId, item.question_hash, a, h),
      { submission: true, onCheckClosed: () => { checkClosed = true; } },
    );
    if (g === gen.current) setAttemptBusy(false);
    // not graded (stopped, refused, failed): a written answer goes back into the composer
    if (!res && typed !== undefined && g === gen.current) setChatDraft((d) => ({ text: typed, key: d.key + 1 }));
    if (res?.graded) void refreshGraph();
    if (checkClosed && g === gen.current) void checkMe({ afterClosedCheck: true });
  };

  /** Spec §13 A138: the guess at the segment's ungraded prequestion — or, once a
   *  guess is saved (`explain`), the owed explanation — then, in the same
   *  stream, the explanation turn: the answer first (from code), then why.
   *  Nothing is graded. A stream that does not settle re-reads the session
   *  (the guess may be saved: the card then offers the explanation). */
  const submitPrequestion = async (guess: LoopPrequestionGuess | "explain") => {
    if (!sessionId || !prequestion || prequestionBusy || streamingText !== null || starting || scopeLoading) return;
    focusAfter.current = "turn"; // the explanation is a tutor turn: then the composer
    const g = gen.current;
    const pq = prequestion;
    const body: LoopPrequestionGuess = guess === "explain" ? { no_idea: false } : guess;
    if (guess !== "explain") setMessages((prev) => [...prev, asMsg("user", renderGuess(guess))]);
    setPrequestionBusy(true);
    await runTurn(
      (h) => streamLoopPrequestionAnswer(sessionId, userId, pq.question_hash, body, h),
      { submission: true },
    );
    if (g === gen.current) setPrequestionBusy(false);
  };

  /** Spec §13 A139: the reply to a "why" prompt (or Skip). Stored for diagnosis
   *  only — never graded. A prequestion the prompt was holding back (the next
   *  segment's, A138: one open prompt at a time) comes back with it. */
  const sendSelfExplain = async (reply: string | null) => {
    if (!sessionId || !selfExplain || selfExplainBusy) return;
    const g = gen.current;
    const prompt = selfExplain;
    // the card goes: lost focus returns to the card's answer, or Continue
    focusAfter.current = "answered";
    setSelfExplainBusy(true);
    try {
      const r = await postLoopSelfExplain(
        sessionId, userId, prompt.prompt_id, reply === null ? { skip: true } : { reply, skip: false },
      );
      if (g !== gen.current) return;
      if (interceptCrisis(r)) return; // the card instead: nothing was recorded, the prompt stays
      setSelfExplain(null);
      if (reply !== null) {
        setMessages((prev) => [...prev, asMsg("user", reply)]);
        setSelfExplainSaved(true);
      }
      if (r.recorded) showPrequestion(r.prequestion);
    } catch (err) {
      if (g !== gen.current) return;
      const { status, detail } = extractErrorDetail(err);
      if (status === 409 && detail === SELF_EXPLAIN_GONE_DETAIL) {
        setSelfExplain(null); // a later turn already closed it
        return;
      }
      reportError(err, "Couldn't save your explanation.");
    } finally {
      if (g === gen.current) setSelfExplainBusy(false);
    }
  };

  const recoverGrade = async () => {
    if (!sessionId || !pendingGrade || starting || scopeLoading || probeBusy || attemptBusy || streamingText !== null) return;
    const sid = sessionId;
    const saved = pendingGrade;
    const g = gen.current;
    focusAfter.current = saved.kind === "check" ? "answered" : "probe-answer";
    if (saved.kind === "check") {
      verdictSkill.snapshot(state.learnerState);
      setAttemptBusy(true);
      let checkClosed = false;
      const result = await runTurn(
        (handlers) => streamLoopCheckAnswer(sid, userId, saved.question_hash, { idk: false }, handlers),
        { submission: true, onCheckClosed: () => { checkClosed = true; } },
      );
      if (g !== gen.current) return;
      setAttemptBusy(false);
      if (result?.graded) void refreshGraph();
      if (checkClosed) void checkMe({ afterClosedCheck: true });
      return;
    }
    ++turnEpoch.current;
    setProbeBusy(true);
    setProbeNote(null);
    try {
      const result = await answerLoopProbe(sid, userId, saved.question_hash, { idk: false });
      if (g !== gen.current) return;
      await applyProbeAnswer(result, g);
    } catch (error) {
      if (g !== gen.current) return;
      reportError(error, "Couldn't finish checking the saved answer. Try again.");
      void reconcile(sid, g);
    } finally {
      if (g === gen.current) setProbeBusy(false);
    }
  };

  /** A written answer's composer, held while a hint loads, takes focus back after (if lost). */
  const holdComposerFocus = () => { focusAfter.current ??= "turn"; };
  const askHint = async () => {
    if (!sessionId || !item || hintBusy) return;
    const g = gen.current;
    const request = ++hintEpoch.current;
    const ownsHint = () => mounted.current && g === gen.current && request === hintEpoch.current;
    const qh = item.question_hash;
    holdComposerFocus();
    setHintBusy(true);
    setHint(null);
    try {
      // The draft is the student's work: record it as an attempt first so the
      // hint gate can see it (judged for the gate only; never stored or graded).
      const draft = (item.format === "mc_reason"
        ? [attempt.option, attempt.reason].filter(Boolean).join(" — ")
        : attempt.answer).trim();
      const grant = earnedHint.current;
      let rung = grant?.questionHash === qh ? grant.rung : undefined; // the ladder's step
      if (!grant || grant.sessionId !== sessionId || grant.questionHash !== qh) {
        let waitS: number | undefined; // K32: time alone kept the draft from counting
        if (draft && countedAttempt.current !== `${qh}:${draft}`) {
          const recorded = await postLoopAttempt(sessionId, userId, qh, draft);
          if (!ownsHint()) return;
          if (interceptCrisis(recorded)) { setAttempt(EMPTY_DRAFT); return; } // no hint, nothing counted
          if (recorded.counted) countedAttempt.current = `${qh}:${draft}`;
          waitS = recorded.wait_s;
        }
        const r = await requestLoopHint(sessionId, userId, qh);
        if (!ownsHint()) return;
        if (r.denied) {
          setHint({ denied: hintDenial(r.denied, r.lifts, waitS) });
          hintLadder.setWaitS(waitS ?? null);
          return;
        }
        if (typeof r.rung === "number") {
          rung = r.rung;
          // The gate already granted/recorded this rung. A failed text request
          // retries only /action, never grants another rung or repeats effort.
          earnedHint.current = { sessionId, questionHash: qh, rung: r.rung };
          setHintRetry(true);
        }
      }
      const t = await requestLoopHintTurn(sessionId, userId);
      if (!ownsHint()) return;
      earnedHint.current = null;
      setHintRetry(false);
      // In the card while the item is current; the log hides this row until then
      // (the server saved it as an assistant row, so a reload shows it there).
      setHint({ reply: t.reply });
      hintLadder.add(rung, t.reply);
      setMessages((prev) => [...prev, asMsg("assistant", t.reply, groundedExtra(t))]);
      // spec §13 A139: a worked example or a shown solution asks "why" — a
      // served hint turn closes an older prompt and may open a new one
      setSelfExplainSaved(false);
      setSelfExplain(t.self_explain ?? null);
      // K33: a hint turn is a served turn too — the once-per-session materials note, the focus concept
      if (t.materials_unavailable) setMaterialsNote(true);
      hintTurnEvents(t).forEach(dispatch);
    } catch (err) {
      if (ownsHint()) reportError(err, "Couldn't get a hint.");
    } finally {
      if (ownsHint()) setHintBusy(false);
    }
  };

  // Spec §13 A122: an item that opens on its worked example (a novice without
  // the prerequisite — the server's `worked_first`) asks for it at once, before
  // any attempt: the same /hint + hint turn as the button, once per posed item.
  // The server still decides — /hint grants H4 with no attempt only while the
  // example is owed — and the example is a leak-checked turn like any hint.
  const workedAsked = useRef<string | null>(null);
  useEffect(() => {
    if (!sessionId || !item?.worked_first || hintBusy || attemptBusy || feedbackPending || pendingGrade) return;
    const key = `${sessionId}:${item.question_hash}`;
    if (workedAsked.current === key) return;
    workedAsked.current = key;
    void askHint();
  });

  /** "Check me" (/check/next). `afterClosedCheck`: the server just closed the
   *  check an answer was for (CHECK_CLOSED_COPY), so a saved grade this render
   *  still shows is already gone and does not hold the next check back. */
  const checkMe = async ({ afterClosedCheck = false }: { afterClosedCheck?: boolean } = {}) => {
    if (!sessionId || checkBusy || feedbackPending || starting || scopeLoading || (pendingGrade && !afterClosedCheck)) return;
    focusAfter.current = "check-me"; // a posed check, or a new plan, takes focus first
    const g = gen.current;
    const epoch = ++turnEpoch.current;
    setCheckBusy(true);
    setCheckNote(null);
    try {
      const r = await nextLoopCheck(sessionId, userId);
      if (g !== gen.current || epoch !== turnEpoch.current) return;
      applyLearningScope(r);
      if (r.approved_plan) setApprovedPlan(r.approved_plan); // K08: activation moved past a concept
      if (r.pending_grade) {
        setPendingGrade(r.pending_grade);
        dispatch({ type: "check", item: null });
        dispatch({ type: "phase", phase: r.phase });
        return;
      }
      if (r.check && r.goal_progress === undefined) setGoalProgress(null);
      if (r.phase === "plan") {
        // A completed goal frontier may unlock a fresh prerequisite/target.
        // Drop the old plan before reading the new one; approval stays explicit.
        invalidateHint();
        dispatch({ type: "check", item: null });
        setPlan(null);
        setPlanGoalVersion(undefined);
        dispatch({ type: "phase", phase: "plan" });
        await loadPlan(sessionId, g);
        return;
      }
      dispatch({ type: "phase", phase: r.phase });
      if (r.check) {
        setSelfExplain(null); // spec §13 A139: the new check supersedes an open "why" prompt
        applyActivated(r.check);
      } else setCheckNote(checkMeNote(r, conceptNames)); // why nothing was posed
    } catch (err) {
      if (g !== gen.current || epoch !== turnEpoch.current) return;
      const failed = checkMeFailure(err);
      if (failed === "feedback") {
        dispatch({ type: "check", item: null });
        dispatch({ type: "phase", phase: "feedback" });
        setFeedbackPending(true);
        setCheckNote(FEEDBACK_PENDING_COPY);
        return;
      }
      if (failed) setCheckNote(failed.note); // #866 K35: this concept's check waits (the banner says why)
      reportError(err, "Couldn't get a check question.");
    } finally {
      if (g === gen.current) setCheckBusy(false);
    }
  };

  const doClose = async () => {
    if (!sessionId || closeBusy || pendingGrade || streamingText !== null) return;
    const g = gen.current;
    const sid = sessionId;
    setCloseBusy(true);
    setCloseNote(null);
    try {
      const r = await closeLoopSession(sid, userId);
      // closed whatever the screen shows now: never leave it in the picker
      dropFromPicker(sid);
      if (g !== gen.current) return;
      ++gen.current; // invalidate status snapshots requested before this close
      streamAbort.current?.abort();
      setCloseBusy(false);
      showClose(sid, r);
      setFeedbackPending(false);
      setPrequestion(null);
      setSelfExplain(null);
      dispatch({ type: "check", item: null });
      dispatch({ type: "phase", phase: "close" });
      void refreshGraph();
    } catch (err) {
      if (g !== gen.current) return;
      const { status, detail } = extractErrorDetail(err);
      if (status === 409 && detail && detail !== SESSION_CLOSED_DETAIL) {
        setCloseNote(CLOSE_RETRY_COPY[detail] ?? detail);
        return;
      }
      reportError(err, "Couldn't close the session.");
    } finally {
      if (g === gen.current) setCloseBusy(false);
    }
  };

  // ── Derived view data ──────────────────────────────────────────────────
  const conceptNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const n of graph.nodes) if (n.course_id === courseId) names.set(n.id, n.name);
    for (const c of [...(plan ?? []), ...(approvedPlan?.concepts ?? [])]) if (c.concept_name) names.set(c.node_id, c.concept_name);
    return names;
  }, [graph.nodes, plan, approvedPlan, courseId]);
  const railGraph = useMemo(() => {
    const nodes = graph.nodes.filter((n) => n.course_id === courseId);
    const ids = new Set(nodes.map((n) => n.id));
    return { nodes, edges: graph.edges.filter((e) => ids.has(e.source as string) && ids.has(e.target as string)) };
  }, [graph, courseId]);
  // The deep link's ?suggest= / ?topic= concept, until a turn names one (legacy parity).
  const linkedNodeId = useMemo(() => {
    const want = (deepLink.suggest || deepLink.topic).toLowerCase();
    return want ? railGraph.nodes.find((n) => n.name.toLowerCase() === want)?.id ?? null : null;
  }, [railGraph.nodes, deepLink]);
  const focusNodeId = state.focusNodeId ?? linkedNodeId;
  // K08: the concept the session is on — the plan cursor the server moves
  const currentNodeId = currentConcept(approvedPlan, focusNodeId);
  const mapNodeId = currentNodeId ?? focusNodeId;
  const treeHref = mapNodeId ? `/dashboard?node=${encodeURIComponent(mapNodeId)}` : "/dashboard";
  const teaching = TEACHING.includes(state.phase);
  const streaming = streamingText !== null;
  // The card shows the current pose and hint, so the log does not paint those
  // rows while the item is current (live and after a reload alike) — nothing
  // renders twice. They stay IN the log, visually hidden (spec §13 A135): the
  // log is a live region, so a screen reader hears the pose and the hint when
  // they arrive, and reads them in order later; un-hiding them after the grade
  // adds no node, so nothing is announced twice.
  const logMessages = useMemo(() => {
    // U2: the opener's row shows the approved plan, never steps already done;
    // during the check-in it is the greeting the answered questions follow
    const history = state.phase === "probe" ? messages : withPlanHistory(messages, panelPlanOf(state.phase, plan, approvedPlan));
    const inCard = new Set<string>();
    if (item?.prompt) inCard.add(item.prompt);
    if (item && hint && "reply" in hint) inCard.add(hint.reply);
    // spec §13 A138: the guess's pose, while its card shows it
    if (prequestion?.text) inCard.add(prequestion.text);
    const shown = inCard.size === 0 ? history
      : history.map((m) => (m.role === "assistant" && inCard.has(m.content) ? { ...m, visuallyHidden: true } : m));
    return withOpening(shown); // a start from a page: the typed line, the tutor's typing row
  }, [messages, state.phase, plan, approvedPlan, item, hint, prequestion, withOpening]);

  // spec §13 A135: apply `focusAfter` once the screen has settled — no reply
  // streaming, the target rendered and enabled. Only a lost focus (left on the
  // page itself when the control that started the action was disabled or
  // removed) moves: new content that took focus first — a posed check, the
  // plan's heading, a dialog — keeps it.
  useLayoutEffect(() => {
    const want = focusAfter.current;
    if (!want) return;
    if (modalOpen()) {
      focusAfter.current = null;
      return;
    }
    if (streaming) return;
    // Lost: on the page itself, or still on the control the action disabled
    // (or, after a written answer sent from it, the composer's own refocus).
    const active = document.activeElement;
    const lost = !active || active === document.body || active.matches(":disabled") || (want === "answered" && active === composerRef.current);
    const composer = composerRef.current;
    // a written answer's box is the composer (Chat.dc.html)
    const typed = item && item.format !== "mc_reason" ? composer : null;
    const answer = rootRef.current?.querySelector<HTMLElement>("[data-answer-start]") ?? typed;
    const target =
      // spec §13 A139: a "why" prompt that replaced the Continue row takes it first
      want === "answered" ? selfExplainRef.current ?? continueRef.current ?? answer ?? checkMeRef.current
        : want === "turn" ? composer
          // a posed written check: its box is the composer, once enabled (the
          // worked example a novice's check opens on holds it while it loads)
          : want === "check-me" ? typed ?? checkMeRef.current
            : want === "teaching" ? composer
              : answer;
    if (!target) {
      if (!lost) focusAfter.current = null; // the target is gone and focus is held elsewhere: settled
      return;
    }
    if (target.matches(":disabled") || target.getAttribute("aria-disabled") === "true") return;
    focusAfter.current = null;
    if (lost) target.focus();
  });
  // F3: never offered for the session that is already on the link's topic
  const onLinkTopic = (listedTopic ?? "").trim().toLowerCase() === deepLink.topic.toLowerCase();
  const topicOffer =
    allOf(!!deepLink.topic, !!sessionId, teaching, !starting, openSessions !== null, !onLinkTopic) ? deepLink.topic : null;

  // ── Render ─────────────────────────────────────────────────────────────
  const noCourses = courses !== null && courses.length === 0;
  const loadingSessions = allOf(
    !sessionsError, !noCourses, !readOnly, loadError !== "start",
    openSessions === null || (!sessionId && starting),
  );
  // No feedback survey mid-learning (lib/feedbackPacing.ts): an open session
  // holds the shell's prompts through every phase before the wrap-up (the
  // check-in probe, the plan, an open check card, a streaming tutor turn,
  // feedback), as does the boot that is about to resume or start one. The
  // wrap-up releases them: the natural break where a deferred prompt may open.
  useFeedbackHold(anyOf(
    loadingSessions, starting, streaming, !!item, !!pendingGrade,
    allOf(!!sessionId, !readOnly, state.phase !== "close"),
  ));

  // The screen's regions: plain render calls, not components, so React sees
  // the same element tree the inline JSX produced (nothing remounts).
  const inSession = view === "session";
  const sessionRow = opening.row(findRow(sessionRows, sessionId));
  const panelPlan = panelPlanOf(state.phase, plan, approvedPlan);
  const learner = state.focusNodeId ? state.learnerState[state.focusNodeId] : undefined;
  /** "2 of 4" beside the stepper's Learn step. */
  const learnProgress = learnProgressOf(state.phase, panelPlan, currentNodeId);
  // a start under way: the session it leaves lends the header nothing
  const topTitle = tutorTopTitle(view, course, opening.over(readOnly), sessionRow, opening.over(sessionId), { ungraded });
  const liveSession = allOf(inSession, !!opening.over(sessionId), !readOnly, !sessionsError, !noCourses);
  const showPanel = allOf(liveSession, !isMobile, layout.panelOpen);
  // a graded check's verdict files its card: it stays in the log as the record
  useTypedAnswerFocus([probeItem, item], composerRef);
  const settleAnswered = answeredChecks.settle;
  useEffect(() => {
    if (verdict) settleAnswered(verdict, verdictSkill.before, state.learnerState);
  }, [verdict, settleAnswered, verdictSkill.before, state.learnerState]);

  /** Skill per concept in today's plan (else the concept being taught): the
   *  session's latest estimate when it has one, else the graph's — with the
   *  loop on, the learner model's skill too (`lib/levels.ts::applySkill`). */
  const panelSkills = (): PanelConcept[] => {
    const ids = panelPlan && panelPlan.length > 0 ? panelPlan.map((c) => c.node_id) : mapNodeId ? [mapNodeId] : [];
    return ids.map((id) => {
      // measured only: the loop's estimate once this session observed the
      // concept, else the map's mastery. The plan's p_known for an untested
      // concept is the prior, not a measurement — it reads "Not started".
      const live = state.learnerState[id]?.p_known;
      const node = railGraph.nodes.find((n) => n.id === id);
      const mapScore = node && node.mastery_tier !== "unexplored" ? node.mastery_score : null;
      return { nodeId: id, name: conceptNames.get(id) ?? "Concept", score: live ?? mapScore };
    });
  };
  const dueHref = studyVisible ? dueLink(dueCourseIds) : null;
  const hasMap = railGraph.nodes.some((n) => !n.is_subject_root);
  const sessionArtsInput = (): Parameters<typeof useSessionArtifacts>[0] => ({
    courseId, starting: planStarting, closed: state.phase === "close", plan: panelPlan, hasMap,
    materials: lists.materials && lists.materials.filter((m) => m.course_id === courseId),
    currentNodeId: teaching ? currentNodeId : null, skills: panelSkills(), skillWords: graphUsesSkill(railGraph.nodes),
    close, checked: state.practiced, cursor: approvedPlan && state.phase !== "plan" ? approvedPlan.cursor : undefined,
  });
  const arts = useSessionArtifacts(sessionArtsInput());
  /** An artifact a card in the chat opens: in the pane, opened if it was hidden. */
  const openArtifact = (id: string) => { setPaneOpenId(id); layout.revealPanel(); };
  // An artifact opens only when the student opens it (owner, 2026-12-01: the
  // plan and the summary no longer open the pane on their own).
  const artifactCard = (id: string) => {
    const a = arts.artifacts.find((x) => x.id === id);
    return a ? <ArtifactCard a={a} open={showPanel && paneOpenId === id} onOpen={() => openArtifact(id)} /> : null;
  };

  // A phone has no sidebar or panel on screen: the map and New session sit here.
  const renderMobileActions = () => (
    <>
      {treeVisible && <Link data-testid="loop-tree-link" href={treeHref} className="btn btn--sm btn--ghost">Map</Link>}
      <button data-testid="loop-new-session" type="button" className="btn btn--sm" onClick={showHome}
        disabled={!courseId || sessionTransitionBusy}>+ New</button>
    </>
  );
  // The goal editor's opener: the plan's Set goal.
  const goalButtonDisabled = goalLocked([starting, probeBusy, planBusy, goalBusy, !scopeReady, !!pendingGrade]);
  const openGoalEditor = () => { setGoalEditor(true); setGoalError(null); };
  /** The session's header (Chat.dc.html `.x-head`, wf-session's steps): Back to
   *  the course, the title (a guided session says so), the course's name; the
   *  phase steps, Artifacts and Wrap up on the right. */
  const renderHeader = () => (
    <header data-testid="tutor-topbar" className={cn("flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-3 border-b border-b-border bg-bg pt-8 pb-5", TUTOR_GUTTER)}>
      <div className="min-w-0">
        {(!layout.sideOpen || isMobile) && <span className="mr-3"><ShowSessions onClick={layout.showSide} /></span>}
        {course && (
          <button type="button" data-testid="tutor-crumb-course" onClick={() => showCourse(course.course_id)}
            className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent px-0 pt-0 pb-1 font-sans text-md text-text-muted hover:text-text">
            <Icon name="chev-left" size={12} /> Back to {course.course_code || course.nickname || course.course_name}
          </button>
        )}
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="h-serif m-0 truncate text-4xl leading-[1.15] font-medium" title={topTitle}>{topTitle}</h1>
          {liveSession && !ungraded && <span className="chip shrink-0" data-testid="tutor-session-kind">Guided</span>}
        </div>
        {course && <div className="mt-1 text-md text-text-dim">{course.course_name}</div>}
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        {liveSession && !ungraded && <PhaseStepper phase={state.phase} learnProgress={learnProgress} />}
        {liveSession && !isMobile && (
          <button type="button" className="btn btn--sm" data-testid="tutor-panel-toggle" aria-pressed={showPanel}
            onClick={showPanel ? layout.hidePanel : () => { setPaneOpenId(null); layout.showPanel(); }}>
            Artifacts{arts.artifacts.length > 0 ? ` · ${arts.artifacts.length}` : ""}
          </button>
        )}
        {inSession && teaching && sessionId && (
          <button data-testid="loop-close-button" type="button" className="btn btn--sm" onClick={() => void doClose()}
            disabled={closeBusy || !!pendingGrade || streaming} title="Wrap up this session">
            {closeBusy ? "Wrapping up…" : "Wrap up"}
          </button>
        )}
        {isMobile && renderMobileActions()}
      </div>
    </header>
  );
  /** The plan's concepts under the header (Chat.dc.html `.x-toolbar`): done
   *  ones ticked, the current one filled. */
  const renderPlanPills = () => (
    <PlanPills concepts={liveSession && !ungraded && state.phase !== "probe" ? panelPlan ?? [] : []}
      cursor={approvedPlan && state.phase !== "plan" ? approvedPlan.cursor : -1}
      currentNodeId={teaching ? currentNodeId : null} checked={state.practiced} names={conceptNames} />
  );

  // docs/safety/crisis-support.md × spec §13 A128: while a crisis-support card is
  // on screen (the start card, the dialog, or the latest reply in the
  // conversation), the degraded-mode notes stand aside, so nothing operational
  // shows beside the card. They come back once the card is no longer the
  // latest thing on screen. (The budget pause stays: it is the real state.)
  const crisisOnScreen = anyOf(
    !!startCrisis && !sessionId,
    crisisDialogSupport !== null,
    messages[messages.length - 1]?.crisisSupport != null,
  );
  // a render call, not a component: React sees the tree the inline JSX produced
  const renderNotices = () => (
    <LoopNotices
      paused={paused}
      studyVisible={studyVisible}
      quizVisible={quizVisible}
      courseId={courseId}
      noCheckItems={noCheckItems}
      preparing={noCheckItems === "preparing" && !crisisOnScreen}
      materialsNote={materialsNote && !crisisOnScreen}
      practiceUnavailable={practiceUnavailable} goalProgress={goal ? goalProgress : null}
      names={conceptNames}
      exhaustedPracticeAttempt={exhaustedPracticeAttempt}
      libraryVisible={libraryVisible}
      canRefreshPractice={state.phase === "plan" || (teaching && !item && !feedbackPending)}
      refreshDisabled={sessionTransitionBusy || streaming || checkBusy}
      onRefreshPractice={() => {
        if (!sessionId) return;
        if (state.phase === "plan") void loadPlan(sessionId, gen.current);
        else void checkMe();
      }}
      topicOffer={topicOffer}
      topicStartDisabled={sessionTransitionBusy}
      onTopicStart={() => void newSession({ closeCurrent: true, topic: topicOffer ?? undefined, mode: deepLink.mode, goal: linkGoal(deepLink, courseId) })}
    />
  );
  const notices = renderNotices();

  /** Between checks: Continue (after feedback), Check me, and the check's
   *  status line. A render call, not a component. */
  const renderTeachActions = () => (
    <TeachActions
      feedback={state.phase === "feedback"}
      feedbackPending={feedbackPending}
      continueDisabled={anyOf(!!paused, streaming, starting, scopeLoading, hypercorrectionHold)}
      checkMeDisabled={anyOf(checkBusy, streaming, feedbackPending, starting, scopeLoading, hypercorrectionHold)} ungraded={ungraded}
      pendingNote={allOf(feedbackPending, !streaming, !checkNote)}
      streaming={streaming}
      checkNote={checkNote}
      continueRef={continueRef}
      checkMeRef={checkMeRef}
      onContinue={() => { setFeedbackDwellMs(null); send(CONTINUE_MESSAGE); }}
      onCheckMe={() => void checkMe()}
      onExplainAgain={state.phase === "teach" ? () => send(EXPLAIN_AGAIN_MESSAGE) : undefined}
    />
  );

  /** The open check (Chat.dc.html: in the log under the turn that posed it;
   *  a written answer is typed in the composer). */
  const renderCheckCard = () => item && (
    <ChatIndent>
      <CheckCard
        item={item}
        conceptName={conceptAt(conceptNames, currentNodeId, null)}
        draft={attempt}
        setDraft={setAttempt}
        busy={attemptBusy || streaming}
        hint={hint}
        hintBusy={hintBusy}
        hintRetry={hintRetry}
        ladder={hintLadder.view}
        answerInComposer
        onSubmit={() => void submitAttempt(false)}
        onIdk={() => void submitAttempt(true)}
        onHint={() => void askHint()}
        selfExplain={
          // spec §13 A139: the worked example's (or shown solution's) "why"
          // prompt, under the hint — the Hint button keeps focus here
          selfExplain ? (
            <SelfExplainCard
              key={selfExplain.prompt_id}
              prompt={selfExplain}
              nested
              busy={selfExplainBusy || attemptBusy || streaming} saving={selfExplainBusy} onDraft={setExplainDraft}
              onSend={(reply) => void sendSelfExplain(reply)}
              onSkip={() => void sendSelfExplain(null)}
            />
          ) : null
        }
      />
    </ChatIndent>
  );
  /** An answered check, kept in the log as the record. */
  const renderAnswered = (r: (typeof answeredChecks.list)[number]) => (
    <ChatIndent key={r.key}>
      <CheckCard item={r.item} conceptName={r.concept} draft={r.draft} setDraft={() => {}} busy={false} hint={null}
        hintBusy={false} hintRetry={false} ladder={r.ladder} onSubmit={() => {}} onIdk={() => {}} onHint={() => {}}
        answered={{ outcome: r.outcome, correctOption: r.verdict.correctOption ?? null, verdict: <VerdictSlot verdict={r.verdict} concept={r.concept} before={r.before} after={r.after}
          held={hypercorrectionHold && r === answeredChecks.list[answeredChecks.list.length - 1]} /> }} />
    </ChatIndent>
  );
  /** A check-in question already answered: the record, no right or wrong. */
  const renderProbeRecord = (r: AnsweredProbe) => (
    <ChatIndent key={r.key}>
      <ProbeCard item={r.item} number={r.number} draft={r.draft} setDraft={() => {}} busy={false} onSubmit={() => {}} onIdk={() => {}} answered animateIn={false} />
    </ChatIndent>
  );
  const checkAnchor = poseRow(messages, item?.prompt);
  const afterMessage = (m: ChatMsg): React.ReactNode => {
    const probes = answeredProbes.list.filter((r) => r.anchor === m.id);
    const kept = answeredChecks.list.filter((r) => r.anchor === m.id);
    const live = checkAnchor === m.id ? renderCheckCard() : null;
    return probes.length + kept.length > 0 || live ? <>{probes.map(renderProbeRecord)}{kept.map(renderAnswered)}{live}</> : null;
  };
  /** Kept cards whose row is not in the log (a reload): at the top of the tail. */
  const unanchored = () => (
    <>
      {answeredProbes.list.filter((r) => r.anchor === null).map(renderProbeRecord)}
      {answeredChecks.list.filter((r) => r.anchor === null).map(renderAnswered)}
    </>
  );

  /** The end of the log: the check-in, the plan, the open prompt, the actions
   *  between checks, or the wrap-up. */
  const renderTail = (): React.ReactNode => {
    if (state.phase === "probe") {
      return (
        <>{unanchored()}<ProbePanel
          item={probeItem}
          count={probeCount}
          draft={probeDraft}
          setDraft={setProbeDraft}
          note={probeNote}
          busy={probeBusy}
          loadFailed={loadError === "probe"}
          answerInComposer
          onSubmit={() => void submitProbe(false)}
          onIdk={() => void submitProbe(true)}
          onRetry={() => { if (sessionId) void nextProbe(sessionId, gen.current); }}
        /></>
      );
    }
    if (state.phase === "plan") {
      return (
        <PlanV2 diagnosis={diagnosis} names={conceptNames} plan={plan} starting={planStarting}
          busy={planBusy} loadFailed={loadError === "plan"} onApprove={() => void approvePlan()}
          onRetry={() => { if (sessionId) void loadPlan(sessionId, gen.current); }}
          goal={{ has: !!goal, disabled: goalButtonDisabled, open: openGoalEditor }} goalRef={goalButton} artifact={artifactCard("plan")} />
      );
    }
    if (state.phase === "close") {
      return <ClosePanel close={close} note={closeNote} names={conceptNames} onNew={showHome}
        rating={wrapUpAsk?.sessionId === sessionId ? wrapUpAsk : null} summary={artifactCard("summary")}
        back={course ? { label: `Back to ${course.course_code || course.nickname || course.course_name}`, onClick: () => showCourse(course.course_id) } : null} />;
    }
    return (
      <>
        {unanchored()}
        {item && !checkAnchor && renderCheckCard()}
        {!item && (prequestion ? (
          // spec §13 A138: the segment opens on its ungraded guess (one open prompt)
          <ChatIndent>
            <PrequestionCard
              key={prequestion.question_hash}
              prequestion={prequestion}
              busy={prequestionBusy || streaming || starting || scopeLoading}
              onGuess={(guess) => void submitPrequestion(guess)}
              onExplain={() => void submitPrequestion("explain")}
            />
          </ChatIndent>
        ) : selfExplain ? (
          // spec §13 A139: the feedback's "why" prompt stands in for Continue / Check me
          <ChatIndent>
            <SelfExplainCard
              key={selfExplain.prompt_id}
              prompt={selfExplain}
              inputRef={selfExplainRef}
              busy={selfExplainBusy || streaming || starting || scopeLoading} saving={selfExplainBusy} onDraft={setExplainDraft}
              onSend={(reply) => void sendSelfExplain(reply)}
              onSkip={() => void sendSelfExplain(null)}
            />
          </ChatIndent>
        ) : !streaming && renderTeachActions())}
        {/* Always in the DOM, so a close that must wait, or a saved explanation, is announced (spec §13 A135, A139). */}
        <div aria-live="polite">
          {closeNote && <div role="status" className="pl-11 text-sm text-text-muted">{closeNote}</div>}
          {selfExplainSaved && (
            <div role="status" data-testid="loop-self-explain-saved" className="pl-11 text-sm text-text-muted">{SELF_EXPLAIN_SAVED_COPY}</div>
          )}
        </div>
      </>
    );
  };

  /** What the composer is for right now (Chat.dc.html's placeholders): a
   *  written answer to the open check-in question or check is typed here. */
  type Composer = { placeholder: string; send: (text: string) => void; off: boolean; draft?: (text: string) => void; max?: number; describedBy?: string };
  const composerOf = (): Composer => {
    const probeTyped = !!probeItem && probeItem.format !== "mc_reason";
    const checkTyped = !!item && item.format !== "mc_reason";
    // a written answer: the composer is its box (the card has none), and what is
    // typed is the draft a Hint records as the attempt (K32)
    if (state.phase === "probe") {
      return {
        placeholder: probeTyped ? "Type your answer…" : "Or answer in your own words…", off: anyOf(!probeTyped, probeBusy),
        send: (t) => void submitProbe(false, t), draft: (t) => setProbeDraft((d) => ({ ...d, answer: t })), max: LOOP_ANSWER_MAX, describedBy: probeTyped ? OPEN_QUESTION_ID : undefined,
      };
    }
    if (checkTyped) {
      return {
        placeholder: "Type your answer…", off: anyOf(attemptBusy, hintBusy),
        send: (t) => void submitAttempt(false, t), draft: (t) => setAttempt((d) => ({ ...d, answer: t })), max: LOOP_ANSWER_MAX, describedBy: OPEN_QUESTION_ID,
      };
    }
    return {
      placeholder: checkOpen ? "Ask about the question…" : guessCardOpen ? PREQUESTION_COMPOSER_COPY : state.phase === "plan" ? "Say what to change, or start the plan…"
        : paused ? paused.aiLimit ? "AI features are paused until today's limit resets." : "Tutor chat is paused — check answers still count." : "Reply to Clov…",
      send,
      // spec §13 A138: the open guess card is the turn's one open prompt (A121);
      // F7: a loading hint holds it too; K06: so does an open check (a chat
      // would only re-pose it); Z60: so does an unsent self-explanation
      off: anyOf(guessCardOpen, hintBusy, checkOpen, explainDraft && !!selfExplain, state.phase === "close"),
    };
  };
  const composer = composerOf();
  /** The session's conversation: every phase is one chat (Chat.dc.html). */
  const renderChat = () => (
    <div data-testid="loop-messages" className={styles.fill}>
      <ChatPanel
        messages={logMessages}
        composerRef={composerRef}
        onSend={composer.send}
        onDraft={composer.draft}
        maxLength={composer.max}
        describedBy={composer.describedBy}
        afterMessage={afterMessage}
        tail={opening.pending ? null : renderTail()}
        streamingText={streamingText}
        onStop={stop}
        onRetry={retryTurn}
        disabled={anyOf(starting, scopeLoading, composer.off)}
        placeholder={composer.placeholder}
        note={anyOf(!!item, state.phase === "probe") ? null : CHAT_NOTE}
        attachHref={libraryVisible ? "/library" : undefined}
        // Z08: code serves class material verbatim here (a check pose, an H2
        // passage, a worked sibling, a reference): drawn inert, never a live link
        markdown="inert"
        draftSeed={chatDraft.text}
        draftSeedKey={chatDraft.key}
      />
    </div>
  );

  const renderBody = (): React.ReactNode => {
    if (sessionsError) {
      return (
        <CenteredCard testId="loop-sessions-error">
          <h2 className={`h-serif ${styles.cardTitle}`}>Couldn&apos;t load your sessions</h2>
          <p className={styles.cardText}>
            Nothing was started. Try again to pick up where you left off.
          </p>
          <button data-testid="loop-sessions-retry" className="btn btn--primary" onClick={retrySessions}>
            Retry
          </button>
        </CenteredCard>
      );
    } else if (noCourses) {
      return (
        <CenteredCard testId="loop-no-course">
          <h2 className={`h-serif ${styles.cardTitle}`}>Add a course to start learning</h2>
          <p className={`${styles.cardText} ${styles.flush}`}>
            {/* Z61: courses are added in the Dashboard's course manager */}
            The tutor works course by course — add one from your{" "}
            <Link data-testid="loop-no-course-link" href="/dashboard">dashboard</Link>.
          </p>
        </CenteredCard>
      );
    } else if (readOnly) {
      return <ReadOnlyTranscript topic={readOnly.topic} messages={readOnly.messages} startDisabled={sessionTransitionBusy}
        onStart={() => void newSession({ closeCurrent: true, mode: deepLink.mode })} />;
    } else if (startCrisis && !sessionId) {
      // "Back to studying" starts a session on the course itself: the deep-link
      // topic may be the very text the card answered.
      return (
        <CenteredCard testId="loop-start-crisis">
          <CrisisSupportCard support={startCrisis} onDismiss={() => void newSession({ mode: deepLink.mode })} />
        </CenteredCard>
      );
    } else if (loadError === "start" && !sessionId) {
      return (
        <CenteredCard testId="loop-start-error">
          <h2 className={`h-serif ${styles.cardTitle}`}>Couldn&apos;t start a session</h2>
          <p className={styles.cardText}>
            Nothing was started. Try again in a moment.
          </p>
          <button data-testid="loop-start-retry" className="btn btn--primary" disabled={starting} onClick={() => void retryStart()}>
            Try again
          </button>
        </CenteredCard>
      );
    } else if (loadingSessions && !sessionId) {
      return <div className={styles.loading}>{starting ? "Starting your session…" : "Loading…"}</div>;
    } else if (pendingGrade) {
      const busy = anyOf(probeBusy, attemptBusy, streaming, starting, scopeLoading);
      return (
        <CenteredCard testId="loop-pending-grade">
          <h2 className={`h-serif ${styles.cardTitle} ${styles.cardTitleLg}`}>Finish checking saved answer</h2>
          <p role="status" className={`${styles.cardText} ${styles.cardTextLoose}`}>
            Your answer was saved before checking finished. Continue with that saved result; you don&apos;t need to answer again.
          </p>
          <button type="button" data-testid="loop-recover-grade" className={`btn btn--primary ${styles.recoverBtn}`}
            disabled={busy} aria-busy={busy} onClick={() => void recoverGrade()}>
            {busy ? "Finishing check…" : "Finish checking saved answer"}
          </button>
        </CenteredCard>
      );
    } else if (goalEditor) {
      return <GoalEditor key={`${sessionId}:${courseId}`} goal={goal}
        nodes={railGraph.nodes.filter((node) => !node.is_subject_root)} busy={goalBusy} error={goalError}
        loadingNodes={graphLoading} nodesError={graphError} onRetryNodes={() => void refreshGraph()}
        onSave={(next) => void saveGoal(next)} onCancel={() => { setGoalEditor(false); requestAnimationFrame(() => goalButton.current?.focus()); }} />;
    }
    return renderChat();
  };

  const renderRail = () => (
    <RailSlot key="rail" arts={arts} courseId={courseId} courseLabel={course?.course_code || course?.course_name || ""} held={!!item || !!probeItem} plan={panelPlan} skillWords={graphUsesSkill(railGraph.nodes)}
      sessionId={readOnly ? null : sessionId} openId={paneOpenId} setOpenId={setPaneOpenId} onAsk={send} onHide={layout.hidePanel}
      map={hasMap ? (
        <SessionMap
          nodes={railGraph.nodes}
          edges={railGraph.edges}
          highlightId={mapNodeId ?? undefined}
          practicedNodeIds={state.practiced}
        />
      ) : undefined}
    />
  );

  const renderHome = () => (
    <HomeSlot onType={(text) => void startGuided({ topic: text, typed: true })}
      courses={listedCourses ?? []} onCourse={switchCourse} dueCount={lists.dueReviews} dueHref={dueHref}
      startWith={weakestConcept(railGraph.nodes)}
      busy={anyOf(!courseId, sessionTransitionBusy, openSessions === null)}
      onStartWith={(c) => void startGuided({ topic: c.name, goal: conceptGoal(c.id) })}
      courseId={courseId} nodes={railGraph.nodes} onStartGoal={(topic, goal) => void startGuided({ topic, goal })} onAsk={() => void startGuided({ ask: true })}
      onShowSide={layout.sideOpen && !isMobile ? null : layout.showSide}
    />
  );
  const renderCourse = (c: EnrolledCourse) => (
    <div className={tutorStyles.scroll}>
      <ChatCourse onType={(text) => void startGuided({ topic: text, typed: true })} busy={!courseId || sessionTransitionBusy}
        course={c} color={courseColor(c, (listedCourses ?? []).findIndex((x) => x.course_id === c.course_id))} dueCount={lists.dueReviews} dueHref={dueHref}
        sessions={sessionRows.filter((r) => r.courseId === c.course_id)}
        concepts={railGraph.nodes.filter((n) => !n.is_subject_root)}
        materials={lists.materials && lists.materials.filter((m) => m.course_id === c.course_id)}
        libraryHref={libraryVisible ? "/library" : null}
        onShowSide={layout.sideOpen ? null : layout.showSide}
        onRetrySessions={lists.retryRecent}
        onRetryMaterials={lists.retryMaterials} onRetryConcepts={graphError ? () => void refreshGraph() : null}
        onOpen={openRow}
        onLearn={(k) => void startGuided({ topic: k.name, goal: conceptGoal(k.id) })}
        onStartGoal={(topic, goal) => void startGuided({ topic, goal })}
      />
    </div>
  );
  const renderSession = () => (
    <>
      {liveSession && <LearnerStateHook learner={learner} />}
      {liveSession && state.phase !== "close" && scopeError && (
        <ScopeSummary error={scopeError} ready={scopeReady} goal={goal} names={conceptNames} onRetry={() => void retryLearningScope()} />
      )}
      {notices}
      <ChangeFade changeKey="session" className={styles.fill}>{opening.pending ? renderChat() : renderBody()}</ChangeFade>
    </>
  );
  /** K30: New session's goal editor after a refused start — saving starts the session on that goal. */
  const renderStartGoal = () => (
    <GoalEditor key={`start:${courseId}`} goal={startGoal} nodes={railGraph.nodes.filter((node) => !node.is_subject_root)}
      busy={starting} error={goalError} loadingNodes={graphLoading} nodesError={graphError} onRetryNodes={() => void refreshGraph()}
      onSave={(next) => void startGuided({ goal: next ?? undefined })} onCancel={showHome} />
  );
  /** The main column's page: New session, a course, the goal editor, else the session. */
  const renderPage = (): React.ReactNode => {
    const pageable = !sessionsError && !noCourses;
    if (view === "home" && pageable) return renderHome();
    if (view === "goal" && pageable) return renderStartGoal();
    if (view === "course" && course) return renderCourse(course);
    return renderSession();
  };
  // A phone: New session, a course and the goal editor keep a bar for the drawer.
  // In its own ChangeFade below: the session's bar arrives with its page, not ahead of it.
  const renderTop = () => inSession ? <>{renderHeader()}{renderPlanPills()}</> : isMobile ? (
    <header className="flex shrink-0 items-center gap-3 border-b border-b-border bg-bg px-4 py-3">
      <ShowSessions onClick={layout.showSide} />
      <div className="ml-auto flex items-center gap-2">{renderMobileActions()}</div>
    </header>
  ) : null;

  const goalLabel = () => (goal ? goal.text || goal.target_node_ids.map((id) => conceptNames.get(id) ?? "Selected concept").join(", ") : "");
  const renderSidebar = () => (
    <TutorSidebar
      courses={listedCourses}
      courseId={courseId}
      sessions={sessionRows}
      currentSessionId={inSession ? readOnly?.id ?? sessionId : null}
      currentCourseView={view === "course" ? courseView : null}
      query={sideQuery}
      setQuery={setSideQuery}
      newDisabled={!courseId || sessionTransitionBusy}
      showNew={!isMobile}
      onNew={showHome}
      onCourse={showCourse}
      onOpen={openRow} onRename={edits.rename} onDelete={edits.remove}
      onHide={layout.hideSide}
      onRetryRecent={lists.retryRecent} dueCount={lists.dueReviews} dueHref={dueHref}
    />
  );

  return (
    <FullHeightScreen className={`${styles.screen} fade-in`}>
      <DisclaimerModal />
      {crisisDialog}
      <div
        ref={rootRef}
        data-testid="loop-phase"
        data-phase={state.phase}
        data-session-id={sessionId ?? ""}
        data-view={view}
        // the session's goal as a state hook (docs/frontend-testids.md): the design shows no goal line
        data-goal={goalLabel()}
        className={tutorStyles.shell}
      >
        <SideSlide show={layout.sideOpen && !isMobile}>{renderSidebar()}</SideSlide>
        {/* A phone: the sidebar is a modal drawer over the whole app (F6). */}
        {layout.sideOpen && isMobile && <TutorDrawer label="Tutor sessions" onClose={layout.hideSide}>{renderSidebar()}</TutorDrawer>}
        <div className={tutorStyles.main}>
          <ChangeFade changeKey={inSession ? "session" : "page"} className="flex-none">{renderTop()}</ChangeFade>
          <div className={tutorStyles.body}>
            <ChangeFade changeKey={view} className={tutorStyles.center}>{renderPage()}</ChangeFade>
            <Presence show={showPanel}>{renderRail()}</Presence>
          </div>
        </div>
      </div>
    </FullHeightScreen>
  );
}

// ── Pieces ─────────────────────────────────────────────────────────────────
