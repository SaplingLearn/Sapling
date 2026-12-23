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
//
// This file is composition and layout. Every piece of state belongs to a hook
// in `@/lib/learn` named for what it owns (`useLoopGoal`, `useLoopProbe`,
// `useLoopPlan`, `useLoopAttempt`, `useLoopChat`, …), every read and
// submission to one of the flow hooks beside them (`useLoopSync`,
// `useLoopTurns`, `useLoopSessionFlow`, `useLoopAnswers`, `useLoopChecks`,
// `useLoopPrompting`), and the pure derivations to the plain modules there.
import { useVerdictSkill } from "./verdict/VerdictCard";
import { useHintSteps } from "./question/HintLadder";
import { graphUsesSkill } from "@/lib/levels";
import React, { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { FullHeightScreen } from "../FullHeightScreen";
import { DisclaimerModal } from "../DisclaimerModal";
import { ChatIndent, type ChatMsg } from "../chat/ChatPanel";
import { focusInLog } from "../chat/followBottom";
import { useToast } from "../ToastProvider";
import { useUser } from "@/context/UserContext";
import { useIsMobile } from "@/lib/useIsMobile";
import type { EnrolledCourse } from "@/lib/api";
import { useFlag } from "@/context/FlagsContext";
import { useFeedbackHold } from "@/lib/feedbackPacing";
import { checkIsOpen, initialLoopState, reduceLoopEvent } from "@/lib/learn/machine";
import { hasDeepLink, readDeepLink, useCourseLink, useMilestoneLink, useNewPlanLink } from "./deepLink";
import { tutorHomeHref, tutorSessionHref } from "@/lib/returnTarget";
import styles from "./LoopLearn.module.css";
import { GoalEditor, ScopeSummary } from "./LearningScope";
import { CrisisSupportCard, useCrisisSupport } from "../safety/CrisisSupportCard";
import { ProbeCard } from "./ProbePanel";
import { TutorSidebar } from "./tutor/TutorSidebar";
import { RailSlot, useSessionArtifacts } from "./chat/ChatSlots";
import { SessionMap } from "./tutor/SessionMap";
import { TutorDrawer } from "./tutor/TutorDrawer";
import { ChangeFade, Presence, SessionFade, SideSlide, SidebarSwitch, useOpening } from "./tutor/ChangeFade";
import { useTutorLayout } from "./tutor/useTutorLayout";
import { poseRow, shownInChecks, useAnsweredChecks, useAnsweredProbes, useTypedAnswerFocus, type AnsweredProbe } from "./tutor/answered";
import { checkRecords } from "./tutor/checkRecords";
import { useTutorLists } from "./tutor/useTutorLists";
import { useSessionEdits } from "./tutor/useSessionEdits";
import { isPlanView, usePlanPages } from "./tutor/planPages";
import { mergeSessions, sidebarChats } from "./tutor/sessions";
import { useSessionPlan } from "./tutor/useSessionPlan";
import { useSessionShell } from "./tutor/useSessionShell";
import { chatTargetOf, checkMeConcept } from "./tutor/quickCheck";
import { linkStart, type LinkStart } from "./tutor/startRoutes";
import { planBarOf, planShellOf } from "./tutor/planSession";
import { usePlanSwitch } from "./tutor/usePlanSwitch";
import { SessionTopBar } from "./tutor/SessionTopBar";
import { NoCourseCard, PendingGradeCard, SessionsErrorCard, StartErrorCard } from "./tutor/ShellCards";
import { ChatMenu, ChatTail, ExamResults, answerBoxOf, examFor, inChatContextOf, paneIdOf, useAnyRunOpen, useChatArtifacts, useComposerClaim, useTurnActivity } from "./tutor/ChatParts";
import { courseLabelOf } from "./tutor/sidebarModel";
import tutorStyles from "./tutor/tutor.module.css";
import { CenteredCard } from "./CenteredCard";
import { CheckHintButton } from "./CheckCard";
import { goalLocked } from "./plan/PlanV2";
import { modalOpen } from "./modalOpen";
import { goalNotice, goalPrereqLine, noteSpecsOf, useSessionNotes } from "./tutor/sessionNotes";
import { SidebarReopen } from "./tutor/SidebarReopen";
import { ReadOnlyBar, ReadOnlyTranscript } from "./ReadOnlyTranscript";
import { askFrom, conceptAt, findRow, liveSessionId, onScreenId, panelPlanOf, rowOf, shownLog, shownSessionId, switchLoading, tutorTopTitle } from "./tutor/sessionView";
import { TranscriptSkeleton } from "./tutor/ConversationSkeleton";
import { TutorPageSkeleton } from "./tutor/TutorShellSkeleton";

import { LearnerStateHook } from "./LearnerStateHook";
import { LoopCheckCard } from "./LoopCheckCard";
import { LoopConversation } from "./LoopConversation";
import { LoopCourse, LoopHome } from "./LoopPages";
import { LoopPlanSidebar, LoopPlanTranscript, wrappedUpBar } from "./LoopSidebars";
import { LoopTail } from "./LoopTail";
import { CONTINUE_MESSAGE, EXPLAIN_AGAIN_MESSAGE, TEACHING } from "@/lib/learn/copy";
import { allOf, anyOf } from "@/lib/learn/predicates";
import { attachSourceOf, composerInput, composerSpec } from "@/lib/learn/composer";
import { cardRows, crisisOnScreen, hideCardRows, logHistory } from "@/lib/learn/chatLog";
import { conceptSkills, hasMapNodes, linkedNodeIdOf, loopConceptNames, railGraphOf, skillConceptIds, treeHrefOf } from "@/lib/learn/graphView";
import { focusBlocked, focusTargetFor, focusWasLost } from "@/lib/learn/focus";
import { canRefreshPractice, exhaustedPracticeAttempt, topicOfferOf } from "@/lib/learn/notices";
import { focusLearner, focusOf, listedTopicOf, sessionArtsInput } from "@/lib/learn/panels";
import type { VerdictView } from "@/lib/learn/types";
import { useLoopCore } from "@/lib/learn/useLoopCore";
import { useLoopShell } from "@/lib/learn/useLoopShell";
import { useLoopPicker } from "@/lib/learn/useLoopPicker";
import { useLoopGraph } from "@/lib/learn/useLoopGraph";
import { useLoopDegraded } from "@/lib/learn/useLoopDegraded";
import { useLoopSession } from "@/lib/learn/useLoopSession";
import { useLoopGoal } from "@/lib/learn/useLoopGoal";
import { useLoopProbe } from "@/lib/learn/useLoopProbe";
import { useLoopPlan } from "@/lib/learn/useLoopPlan";
import { useLoopAttempt } from "@/lib/learn/useLoopAttempt";
import { useLoopChat } from "@/lib/learn/useLoopChat";
import { useLoopPrompts } from "@/lib/learn/useLoopPrompts";
import { useLoopClose } from "@/lib/learn/useLoopClose";
import { useLoopSync } from "@/lib/learn/useLoopSync";
import { useLoopTurns } from "@/lib/learn/useLoopTurns";
import { useLoopSessionFlow } from "@/lib/learn/useLoopSessionFlow";
import { useLoopAnswers } from "@/lib/learn/useLoopAnswers";
import { useLoopChecks } from "@/lib/learn/useLoopChecks";
import { useLoopPrompting } from "@/lib/learn/useLoopPrompting";
import { useToolArrival } from "@/lib/toolArrival";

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
  const core = useLoopCore(userId, dispatch, state.phase);
  const rootRef = useRef<HTMLDivElement>(null);
  const arrival = useToolArrival("fade-in");
  // A deep link's start: a chat, a plan page or a session — the pages this
  // screen owns, so the session flow calls it rather than knowing them.
  const startFromLink = useRef<(start: LinkStart) => Promise<unknown> | void>(() => {});
  const continueRef = useRef<HTMLButtonElement>(null);
  const checkMeRef = useRef<HTMLButtonElement>(null);
  // spec §13 A139: the reply box of a "why" prompt that replaced the Continue row
  const selfExplainRef = useRef<HTMLTextAreaElement>(null);

  // A link to a page a `hide_*` flag hides would only land on the dashboard
  // (NavFeatureGate): with Quiz or the Library hidden, those links are not shown.
  const libraryVisible = useFlag("hide_library") !== "on";
  // The map is the dashboard's graph (the Tree page and hide_tree are gone, #950).
  const treeVisible = true;
  const quizVisible = useFlag("hide_quiz") !== "on";
  // tutor: this screen is Tutor; hide_tutor would not render LoopLearn

  // ── The screen's parts: each owns its own state (lib/learn/use*) ─────────
  const shell = useLoopShell();
  const picker = useLoopPicker(userId, deepLink.course);
  const graphState = useLoopGraph(userId, picker.courses);
  const degraded = useLoopDegraded();
  const session = useLoopSession(core);
  const goalState = useLoopGoal();
  const probe = useLoopProbe();
  const planState = useLoopPlan();
  const attempt = useLoopAttempt();
  const chat = useLoopChat();
  const prompts = useLoopPrompts(chat.push);
  // artifacts the student asks for; the activity trail; a chat quiz's typed answer; a quiz still being answered
  const chatArts = useChatArtifacts(), trail = useTurnActivity(), claim = useComposerClaim(), runOpen = useAnyRunOpen();
  const answeredChecks = useAnsweredChecks<VerdictView>();
  const answeredProbes = useAnsweredProbes();
  const answered = useMemo(
    () => ({ clearChecks: answeredChecks.clear, clearProbes: answeredProbes.clear }),
    [answeredChecks.clear, answeredProbes.clear],
  );
  const { sessionId, readOnly, starting, loadError, startCrisis, arriving } = session;
  const { courseId, courses, listedCourses, course, openSessions } = picker;
  const { view } = shell;
  const graph = graphState.graph;
  const paused = state.budgetPause;
  const item = state.item;
  const sessionClosed = state.phase === "close";

  // Every session the student has, across courses (the sidebar's chats, a
  // course page), a course page's material, and every plan (the sidebar's
  // Plans, the session's plan) — each read failure shown as one (F11).
  const lists = useTutorLists({ userId, sessionId, sessionClosed });
  const sessionRows = useMemo(
    () => mergeSessions(lists.recent, openSessions, courseId, picker.openComplete), [lists.recent, openSessions, courseId, picker.openComplete],
  );
  const { adopt: adoptOpening, log: withOpening, ...opening } = useOpening(sessionId);
  // Stable, so the session flow's callbacks keep the identity they had when
  // `adoptStarted` was a callback of this component.
  const openingAdopt = useMemo(() => ({ adopt: adoptOpening }), [adoptOpening]);
  // The live session, or the one a switch is resuming (its row from the click on: the bar never falls back meanwhile)
  const liveId = liveSessionId(sessionId, arriving);
  const liveRow = rowOf(sessionRows, liveId, arriving);
  // a finished plan session's transcript is that plan's too (its sidebar stays)
  const plansRead = useSessionPlan(userId, shownSessionId(sessionId, readOnly), graph.nodes, { live: liveId, kind: liveRow?.kind, closed: sessionClosed });
  const sessionPlan = plansRead.context;
  // A plan session, a chat or an older loop session (tutor/useSessionShell.ts)
  const shellKind = useSessionShell(liveId, liveRow, { pending: opening.pending, planned: !!sessionPlan, userId });
  const { kind, mark: markShell } = shellKind;
  // The sidebar and the session panel: collapse when the conversation would
  // be too narrow, keep the student's own Show/Hide, return focus (U5, F6).
  const shownId = shownSessionId(sessionId, readOnly);
  const layout = useTutorLayout(rootRef, isMobile, allOf(view === "session", !!shownId), shownId, !!plansRead.plan);
  const { closeDrawer } = layout;
  const listedTopic = listedTopicOf(openSessions, sessionId);
  const closeState = useLoopClose({ sessionId, listedTopic, courseName: course?.course_name, readOnly: !!readOnly });

  // ── The flows over those parts ───────────────────────────────────────────
  // Each flow is handed exactly the parts its own input interface declares (an
  // object literal, so TypeScript refuses an extra one): the seam stays narrow
  // without late binding, which would risk a stale closure across a turn.
  const sync = useLoopSync({
    core, state, toast, picker, degraded, session, goal: goalState, probe, plan: planState,
    attempt, prompts, chat, close: closeState, noteShellStatus: shellKind.noteStatus, answered,
  });
  const turns = useLoopTurns({
    core, toast, focusNodeId: state.focusNodeId, sync, chat, attempt, plan: planState, prompts,
    session, goal: goalState, artifactTurn: chatArts.turn, trailTurn: trail.turn,
  });

  // A visible session id is not readiness: resume still reads its scope and
  // may pose a probe or materialise its plan. Let those operations settle before
  // wrapping up that session, rather than racing them against /close.
  const sessionTransitionBusy = anyOf(
    starting, goalState.scopeLoading, probe.busy, planState.loading, planState.busy,
    goalState.busy, closeState.busy, !!attempt.pendingGrade,
  );

  // ── Derived view data ──────────────────────────────────────────────────
  const conceptNames = useMemo(
    () => loopConceptNames(graph.nodes, courseId, planState.plan, planState.approved),
    [graph.nodes, planState.plan, planState.approved, courseId],
  );
  const railGraph = useMemo(() => railGraphOf(graph, courseId), [graph, courseId]);
  // The deep link's ?suggest= / ?topic= concept, until a turn names one (legacy parity).
  const linkedNodeId = useMemo(
    () => linkedNodeIdOf(railGraph.nodes, deepLink.suggest, deepLink.topic), [railGraph.nodes, deepLink],
  );
  // K08: the concept the session is on — the plan cursor the server moves
  const { currentNodeId, mapNodeId } = focusOf(state, linkedNodeId, planState.approved);
  const teaching = TEACHING.includes(state.phase);
  /** The concept a chat is about: its quick checks' (tutor/quickCheck.ts). Read
   *  off the log as shown: a chat's first message is the start's typed line
   *  (tutor/opening.ts), which `messages` does not hold until a reload. */
  const chatTarget = chatTargetOf(kind, shellKind.statusFocus, withOpening(chat.messages), railGraph.nodes);
  const streaming = chat.streaming;
  const checkOpen = checkIsOpen(state);
  const hintLadder = useHintSteps(item);
  const verdictSkill = useVerdictSkill();

  const flow = useLoopSessionFlow({
    core, state, toast, deepLink, transitionBusy: sessionTransitionBusy, interceptCrisis, sync, turns,
    shell, picker, graph: graphState, session, goal: goalState, probe, attempt, prompts, chat, close: closeState,
    opening: openingAdopt, shellKind, artifactTurn: chatArts.turn, startFromLink,
    enterSessionView: () => { shell.setView("session"); closeDrawer(); },
  });
  const answers = useLoopAnswers({
    core, state, toast, interceptCrisis, sync, picker, graph: graphState, degraded, session,
    goal: goalState, probe, plan: planState, attempt, prompts, chat, answeredProbes, send: turns.send,
  });
  const checks = useLoopChecks({
    core, state, interceptCrisis, sync, turns, graph: graphState, session, goal: goalState, probe,
    plan: planState, attempt, prompts, chat, conceptNames, currentNodeId, chatTarget, chatCheckSpent: shellKind.spent,
    hintLadder, verdictSkill, answeredChecks, applyProbeAnswer: answers.applyProbeAnswer,
  });
  const prompting = useLoopPrompting({
    core, interceptCrisis, sync, turns, session, goal: goalState, prompts, chat,
  });

  // The deep link is consumed at mount: drop it from the URL so a reload, or a
  // later session/course switch, never re-applies it (it was sticky).
  const urlCleaned = useRef(false);
  useEffect(() => {
    if (urlCleaned.current || !hasDeepLink(deepLink)) return;
    urlCleaned.current = true;
    router.replace(pathname || "/learn", { scroll: false });
  }, [deepLink, router, pathname]);

  // ── Tutor shell: sidebar, home, course page, plan pages ───────────────────
  const { letGo, openRow, switchCourse } = flow;
  // K31: rename and delete a recent; deleting the one on screen lets go of it and goes home.
  const edits = useSessionEdits({ userId, toast, lists, setOpenSessions: picker.setOpenSessions,
    onDeleted: (id) => { if ([core.sessionRef.current, readOnly?.id, arriving?.id].includes(id)) { letGo(); shell.setView("home"); } } });
  const showHome = () => { shell.setView("home"); closeDrawer(); };
  /** A course's page (a milestone link opens its course). */
  const showCourse = (id: string) => { switchCourse(id); shell.setCourseView(id); shell.setView("course"); closeDrawer(); };
  const plans = usePlanPages({ userId, courses: listedCourses, courseId, nodes: graph.nodes, edges: graph.edges, setView: shell.setView, closeDrawer, showCourse,
    openSession: (id) => { markShell(id, "plan"); openRow({ id, topic: "", courseId: null, startedAt: "", open: true, kind: "plan" }); } });
  /** A chat (Tutor hierarchy): what was typed is its first message, shown at once (`openChat`). */
  const startChat = (text: string, files?: ChatMsg["attachments"], imageIds: readonly string[] = []) => {
    const said = text.trim();
    if (!said) return;
    shell.setView("session");
    closeDrawer();
    void opening.start(said, () => flow.openChat(said, deepLink.mode, files, imageIds), files, imageIds);
  };
  /** A plan-less loop session on `topic` (a `?topic=` link): the open one of its kind is wrapped up first. */
  const startSession = (topic: string, closeCurrent = false) => flow.newSession({ closeCurrent, topic, mode: deepLink.mode });
  // the calendar's Prepare: New plan with that exam picked
  useMilestoneLink(deepLink, courses, (c, target) => plans.showNewPlan(c, { target }));
  useCourseLink(deepLink, courses, showCourse);
  // the Study hub's Ask Clov: New plan for a course, nothing picked
  useNewPlanLink(deepLink, courses, (c) => plans.showNewPlan(c));
  useEffect(() => {
    startFromLink.current = (link) => (link.to === "chat" ? startChat(link.text)
      : link.to === "plan" ? plans.showNewPlan(courseId, link.pick) : startSession(link.topic));
  });
  const retryStart = () => (flow.lastStart.current.first ? startChat(flow.lastStart.current.first) : flow.newSession(flow.lastStart.current));

  // ── The log ────────────────────────────────────────────────────────────
  // The check's turn shows its pose and its hints, live and once answered (the
  // record), so the log does not paint those rows — nothing renders twice.
  // They stay IN the log, visually hidden (spec §13 A135): the log is a live
  // region, so a screen reader hears the pose and the hint when they arrive.
  // the open check's hints, as one string: a stable memo key (the ladder's view is rebuilt per render)
  const ladderReplies = item ? hintLadder.view.steps.map((s) => s.reply).join("\u0000") : "";
  const messages = chat.messages;
  const examOnScreen = examFor(probe.exam, sessionId);
  // a taken practice exam's results: under the session's greeting, in its log or its transcript
  const examResults = examFor(probe.examResults, shownId);
  const examTaken = examResults !== null;
  const logMessages = useMemo(() => {
    const history = logHistory(messages, state.phase, examTaken, planState.plan, planState.approved);
    const { ids, texts: inCard } = shownInChecks(answeredChecks.list);
    cardRows(item, attempt.hint, prompts.prequestion, ladderReplies, inCard);
    return withOpening(hideCardRows(history, ids, inCard)); // a start from a page: the typed line, the tutor's typing row
  }, [messages, state.phase, planState.plan, planState.approved, item, attempt.hint, ladderReplies, answeredChecks.list, prompts.prequestion, withOpening, examTaken]);

  // spec §13 A135: apply `focusAfter` once the screen has settled — no reply
  // streaming, the target rendered and enabled. Only a lost focus (left on the
  // page itself when the control that started the action was disabled or
  // removed) moves: new content that took focus first — a posed check, the
  // plan's heading, a dialog — keeps it.
  const { focusAfterRef, composerRef } = core;
  useLayoutEffect(() => {
    const want = focusAfterRef.current;
    if (!want) return;
    if (modalOpen()) {
      focusAfterRef.current = null;
      return;
    }
    if (streaming) return;
    const composer = composerRef.current;
    // a written answer's box is the composer (Chat.dc.html)
    const typed = item && item.format !== "mc_reason" ? composer : null;
    const lost = focusWasLost(document.activeElement, want, composer);
    const target = focusTargetFor(want, {
      selfExplain: selfExplainRef.current, continueButton: continueRef.current,
      answer: rootRef.current?.querySelector<HTMLElement>("[data-answer-start]") ?? typed,
      checkMe: checkMeRef.current, composer, typed,
    });
    if (!target) {
      if (!lost) focusAfterRef.current = null; // the target is gone and focus is held elsewhere: settled
      return;
    }
    if (focusBlocked(target)) return;
    focusAfterRef.current = null;
    if (lost) focusInLog(target);
  });

  // ── Render ─────────────────────────────────────────────────────────────
  const noCourses = courses !== null && courses.length === 0;
  const loadingSessions = allOf(
    !picker.sessionsError, !noCourses, !readOnly, loadError !== "start",
    openSessions === null || (!sessionId && starting),
  );
  // No feedback survey mid-learning (lib/feedbackPacing.ts): an open session
  // holds the shell's prompts through every phase before the wrap-up (the
  // check-in probe, the plan, an open check card, a streaming tutor turn,
  // feedback), as does the boot that is about to resume or start one. The
  // wrap-up releases them: the natural break where a deferred prompt may open.
  useFeedbackHold(anyOf(
    loadingSessions, starting, streaming, !!item, !!attempt.pendingGrade,
    allOf(!!sessionId, !readOnly, state.phase !== "close"),
  ));

  const inSession = view === "session";
  // The boot's wait for a plain /learn, which lands on the home (the sessions
  // not listed yet, nothing starting, no session to resume, no link to start):
  // no session bar over it, as the home has none.
  const bootHome = allOf(inSession, openSessions === null, !starting, !sessionId, !deepLink.resume, !linkStart(deepLink));
  const barShown = allOf(inSession, !bootHome);
  // the session on screen, or the one a switch is bringing: named from the click
  const sessionRow = opening.row(rowOf(sessionRows, onScreenId(sessionId, null, arriving), arriving));
  const panelPlan = panelPlanOf(state.phase, planState.plan, planState.approved);
  const learner = focusLearner(state);
  // a start under way: the session it leaves lends the header nothing
  const topTitle = tutorTopTitle(view, course, opening.over(readOnly), sessionRow, arriving);
  const liveSession = allOf(inSession, !!opening.over(liveId), !readOnly, !picker.sessionsError, !noCourses);
  // any session's artifacts, a chat's and a wrapped-up one's (read-only) included
  const artsShown = allOf(anyOf(liveSession, allOf(inSession, !!readOnly)), !isMobile), showPanel = allOf(artsShown, layout.panelOpen);
  // A plan session's sidebar (board 13) stands in for the Tutor sidebar (desktop
  // only); a chat on a concept in today's plan says so (board 6). Its rows switch sessions (tutor/usePlanSwitch.ts).
  const sw = usePlanSwitch({ shown: shownSessionId(sessionId, readOnly), inSession, failed: picker.sessionsError, openRow, letGo, startSession: plans.startSession, reportError: sync.reportError });
  const { plan: planOnScreen, side: planSide, sessionIndex: planSessionN, live: planLive, line: planLine } = planShellOf({
    kind, live: liveSession, transcript: allOf(inSession, !!readOnly), isMobile, plan: plansRead.plan, context: sessionPlan, plans: plansRead.plans, courseId, chatTarget, switching: sw.switching,
  });
  // a graded check's verdict files its card: it stays in the log as the record
  useTypedAnswerFocus([probe.item, item], composerRef);
  const settleAnswered = answeredChecks.settle;
  const verdict = attempt.verdict;
  useEffect(() => {
    if (verdict) settleAnswered(verdict, verdictSkill.before, state.learnerState);
  }, [verdict, settleAnswered, verdictSkill.before, state.learnerState]);

  const hasMap = hasMapNodes(railGraph.nodes);
  /** The student's files for one course, once the Library read is in (F11). */
  const courseMaterials = (id: string | null) => lists.materials && lists.materials.filter((m) => m.course_id === id);
  const skillWords = graphUsesSkill(railGraph.nodes);
  const arts = useSessionArtifacts(sessionArtsInput({
    courseId, prereqs: planState.prereqs, closed: sessionClosed, plan: panelPlan, hasMap,
    materials: courseMaterials(courseId), currentNodeId, teaching, skillWords,
    skills: conceptSkills(skillConceptIds(panelPlan, mapNodeId), state.learnerState, railGraph.nodes, conceptNames),
    close: closeState.close, checked: state.practiced,
    approved: planState.approved, planning: state.phase === "plan", made: chatArts.rows,
  }));
  /** An artifact a card in the chat opens: in the pane, opened if it was hidden. */
  const openArtifact = (id: string) => { shell.setPaneOpenId(id); layout.revealPanel(); };
  // An artifact opens only when the student opens it (owner, 2026-12-01: the
  // plan and the summary no longer open the pane on their own).
  // a full shelf's "Open artifacts": the list, where one is opened and deleted
  const openArtifactList = artsShown ? () => { shell.setPaneOpenId(null); layout.revealPanel(); } : undefined;
  const turnArts = chatArts.view({ ...shownLog(sessionId, readOnly, logMessages), rows: arts.made, artifacts: arts.artifacts, openId: showPanel ? shell.paneOpenId : null, onOpen: openArtifact, onOpenList: openArtifactList, onPick: turns.send, streaming, inChat: inChatContextOf(userId, sessionId, readOnly) });
  const artifactCard = turnArts.card;

  // A phone has no sidebar or panel on screen: the map and New session sit here.
  const renderMobileActions = () => (
    <>
      {treeVisible && <Link data-testid="loop-tree-link" href={treeHrefOf(mapNodeId)} className="btn btn--sm btn--ghost">Map</Link>}
      <button data-testid="loop-new-session" type="button" className="btn btn--sm" onClick={showHome}
        disabled={!courseId || sessionTransitionBusy}>+ New</button>
    </>
  );
  /** The session's one bar (boards 3, 11): its breadcrumb (the course, a plan,
   *  the title), Artifacts (any session's, a chat's too) and Wrap up, or a chat's ⋯ menu. */
  const renderTopBar = () => (
    <SessionTopBar kind={planOnScreen ? "plan" : kind} {...planBarOf(planOnScreen, planSessionN, planSide, topTitle)}
      back={course ? { label: courseLabelOf(course), onClick: () => showCourse(course.course_id) } : null}
      lead={renderReopen("bar")}
      artifacts={artsShown ? { count: arts.artifacts.length, open: showPanel, onToggle: showPanel ? layout.hidePanel : () => { shell.setPaneOpenId(null); layout.showPanel(); } } : undefined}
      wrapUp={allOf(inSession, teaching, !!sessionId, kind !== "chat")
        ? { label: closeState.busy ? "Wrapping up…" : "Wrap up", disabled: anyOf(closeState.busy, !!attempt.pendingGrade, streaming), onClick: () => void flow.doClose() } : undefined}
      menu={<>
        {kind === "chat" && liveSession && sessionRow && (
          <ChatMenu title={topTitle} onRename={(t) => void edits.rename(sessionRow, t)} onDelete={() => void edits.remove(sessionRow)} />
        )}
        {isMobile && renderMobileActions()}
      </>} />
  );

  // What the session says about itself, as tutor turns in the log (tutor/sessionNotes.tsx).
  const notes = useSessionNotes(sessionId, noteSpecsOf({
    paused, practiceUnavailable: goalState.practiceUnavailable, names: conceptNames, courseId, quizVisible,
    topicOffer: topicOfferOf(deepLink.topic, { sessionId, teaching, starting, sessionsListed: openSessions !== null, listedTopic }),
    exhausted: exhaustedPracticeAttempt(goalState.practiceUnavailable, goalState.progress),
    goal: goalNotice(goalState.goal ? goalState.progress : null, kind),
    noCheckItems: degraded.noCheckItems,
    // docs/safety/crisis-support.md × spec §13 A128: while a crisis-support card
    // is on screen (the start card, the dialog, or the latest reply in the
    // conversation), the degraded-mode notes stand aside, so nothing operational
    // shows beside the card. (The budget pause stays: it is the real state.)
    crisisOnScreen: crisisOnScreen(!!startCrisis && !sessionId, crisisDialogSupport !== null, messages),
  }), logMessages, {
    canRefresh: canRefreshPractice(state.phase, teaching, !!item, attempt.feedbackPending),
    refreshDisabled: sessionTransitionBusy || streaming || attempt.checkBusy,
    onRefresh: () => { if (sessionId) void (state.phase === "plan" ? sync.loadPlan(sessionId, core.gen.current) : checks.checkMe()); },
    topicDisabled: sessionTransitionBusy,
    onTopic: () => void startSession(deepLink.topic, true),
  }, sessionClosed);

  /** The open check: a tutor turn where it was posed (a written answer is
   *  typed in the composer), then its open "why" prompt. */
  const renderCheckCard = () => item && (
    <LoopCheckCard
      item={item}
      conceptName={kind === "chat" ? chatTarget?.name ?? "" : conceptAt(conceptNames, currentNodeId, null)}
      draft={attempt.draft} setDraft={attempt.setDraft}
      busy={attempt.busy || streaming}
      hint={attempt.hint} hintBusy={attempt.hintBusy} hintRetry={attempt.hintRetry} ladder={hintLadder.view}
      inlineActions={kind === "session"}
      onSubmit={() => void checks.submitAttempt(false)}
      onIdk={() => void checks.submitAttempt(true)}
      onHint={() => void checks.askHint()}
      selfExplain={prompts.selfExplain} explainBusy={prompts.explainBusy}
      onExplainDraft={prompts.setExplainDraft}
      onExplainSend={(reply) => void prompting.sendSelfExplain(reply)}
      onExplainSkip={() => void prompting.sendSelfExplain(null)}
    />
  );
  // answered checks: each one's record where it was posed, its verdict under its feedback
  const records = checkRecords(answeredChecks.list, logMessages, { chat: kind === "chat", holdLast: attempt.hypercorrectionHold });
  /** A check-in question already answered: the record, no right or wrong. */
  const renderProbeRecord = (r: AnsweredProbe) => (
    <ChatIndent key={r.key}>
      <ProbeCard item={r.item} number={r.number} draft={r.draft} setDraft={() => {}} busy={false} onSubmit={() => {}} onIdk={() => {}} answered animateIn={false} />
    </ChatIndent>
  );
  const checkAnchor = poseRow(messages, item?.prompt);
  /** A taken practice exam's results, under the session's greeting (the log's first row). */
  const examCard = (m: ChatMsg, log: readonly ChatMsg[]) => examResults && m.id === log[0]?.id ? (
    <ExamResults results={examResults.results} names={conceptNames} back={tutorSessionHref(examResults.sid)} />
  ) : null;
  const afterMessage = (m: ChatMsg): React.ReactNode => {
    const probes = answeredProbes.list.filter((r) => r.anchor === m.id);
    const kept = answeredChecks.list.filter((r) => r.anchor === m.id);
    const live = checkAnchor === m.id ? renderCheckCard() : null;
    const said = notes.after(m.id), made = turnArts.after(m), exam = examCard(m, logMessages);
    return probes.length + kept.length > 0 || live || said || made || exam ? <>{exam}{probes.map(renderProbeRecord)}{kept.map(records.answered)}{said}{made}{live}</> : null;
  };
  /** Kept cards whose row is not in the log (a reload): at the top of the tail. */
  const unanchored = () => (
    <>
      {answeredProbes.list.filter((r) => r.anchor === null).map(renderProbeRecord)}
      {answeredChecks.list.filter((r) => r.anchor === null).map(records.answered)}
      {notes.unanchored()}
    </>
  );
  /** A chat's log ends with its own artifacts and, when its concept is in today's plan, the line to it (board 6). */
  const renderChatTail = () => kind === "chat" && (
    <ChatTail artifacts={turnArts.loose} sessionId={sessionId} openId={showPanel ? shell.paneOpenId : null} onOpen={openArtifact}
      concept={planLine && chatTarget ? chatTarget.name : null} practiceDisabled={sessionTransitionBusy}
      onPractice={() => { if (planLine) void plans.startSession(planLine.plan.id, planLine.session.index).catch((err) => sync.reportError(err, "Couldn't start the plan's session.")); }} />
  );
  // The goal editor's opener: the plan's Set goal.
  const goalButtonDisabled = goalLocked([starting, probe.busy, planState.busy, goalState.busy, !goalState.scopeReady, !!attempt.pendingGrade]);
  const renderTail = () => (
    <LoopTail
      phase={state.phase} names={conceptNames}
      unanchored={unanchored()} checkCard={item && !checkAnchor ? renderCheckCard() : null}
      artsTail={<>{turnArts.tail()}{renderChatTail()}</>}
      itemOpen={!!item} runOpen={runOpen} busy={anyOf(streaming, starting, goalState.scopeLoading)}
      exam={{ on: examOnScreen, userId, courseId, onDone: sync.examDone }}
      probe={{
        item: probe.item, count: probe.count, draft: probe.draft, setDraft: probe.setDraft, note: probe.note,
        busy: probe.busy, loadFailed: loadError === "probe",
        onSubmit: () => void answers.submitProbe(false), onIdk: () => void answers.submitProbe(true),
        onRetry: () => { if (sessionId) void sync.nextProbe(sessionId, core.gen.current); },
      }}
      plan={{
        diagnosis: goalState.diagnosis, concepts: planState.plan, starting: planState.prereqs,
        busy: planState.busy, loadFailed: loadError === "plan", onApprove: () => void answers.approvePlan(),
        onRetry: () => { if (sessionId) void sync.loadPlan(sessionId, core.gen.current); },
        goal: { has: !!goalState.goal, disabled: goalButtonDisabled, open: openGoalEditor },
        goalRef: goalState.buttonRef, artifact: artifactCard("plan"),
      }}
      close={{
        close: closeState.close, note: closeState.note,
        rating: closeState.wrapUpAsk?.sessionId === sessionId ? closeState.wrapUpAsk : null,
        summary: artifactCard("summary"), goalLine: goalPrereqLine(goalState.progress, conceptNames),
      }}
      teach={{
        concept: kind === "chat" ? checkMeConcept(chatTarget, shellKind.checkable) : undefined,
        feedback: state.phase === "feedback", feedbackPending: attempt.feedbackPending, streaming,
        checkNote: attempt.note,
        continueDisabled: anyOf(!!paused, streaming, starting, goalState.scopeLoading, attempt.hypercorrectionHold),
        checkMeDisabled: anyOf(attempt.checkBusy, streaming, attempt.feedbackPending, starting, goalState.scopeLoading, attempt.hypercorrectionHold),
        continueRef, checkMeRef,
        onContinue: () => { attempt.setDwellMs(null); turns.send(CONTINUE_MESSAGE); },
        onCheckMe: () => void checks.checkMe(),
        onExplainAgain: state.phase === "teach" ? () => turns.send(EXPLAIN_AGAIN_MESSAGE) : undefined,
      }}
      prompts={{
        prequestion: prompts.prequestion, guessBusy: prompts.guessBusy,
        onGuess: (guess) => void prompting.submitPrequestion(guess),
        onExplain: () => void prompting.submitPrequestion("explain"),
        selfExplain: prompts.selfExplain, explainBusy: prompts.explainBusy, explainSaved: prompts.explainSaved,
        explainRef: selfExplainRef, onExplainDraft: prompts.setExplainDraft,
        onExplainSend: (reply) => void prompting.sendSelfExplain(reply),
        onExplainSkip: () => void prompting.sendSelfExplain(null),
      }}
    />
  );

  /** What the composer is for right now (Chat.dc.html's placeholders): a
   *  written answer to the open check-in question or check is typed here. */
  const composer = composerSpec(composerInput({
    phase: state.phase, kind, claim, probeItem: probe.item, probeBusy: probe.busy, item,
    attemptBusy: attempt.busy, hintBusy: attempt.hintBusy, checkOpen,
    guessCardOpen: prompts.guessCardOpen, explainDraft: prompts.explainDraft,
    selfExplainOpen: !!prompts.selfExplain, paused,
  }));
  const onComposerSend = (t: string, files?: ChatMsg["attachments"], imageIds: readonly string[] = []) => {
    if (composer.target === "claim") claim?.send(t);
    else if (composer.target === "probe") void answers.submitProbe(false, t);
    else if (composer.target === "check") void checks.submitAttempt(false, t);
    else turns.send(t, files, imageIds);
  };
  const onComposerDraft = composer.target === "claim" ? claim?.draft
    : composer.target === "probe" ? (t: string) => probe.setDraft((d) => ({ ...d, answer: t }))
      : composer.target === "check" ? (t: string) => attempt.setDraft((d) => ({ ...d, answer: t })) : undefined;
  /** The session's conversation: every phase is one chat (Chat.dc.html). */
  const renderChat = (loading = false) => (
    <LoopConversation
      loading={loading}
      messages={logMessages} sessionKey={opening.key ?? sessionId ?? ""} composerRef={composerRef} composer={composer}
      onSend={onComposerSend} onDraft={onComposerDraft}
      afterMessage={afterMessage} turnFoot={records.turnFoot} head={notes.first()}
      tail={opening.pending ? null : renderTail()}
      streamingText={chat.streamingText} streamingActivity={trail.live}
      onOpenActivity={(it) => openArtifact(paneIdOf(it, arts.made))}
      onStop={turns.stop} onRetry={turns.retryTurn}
      disabled={anyOf(starting, goalState.scopeLoading)}
      // A quiz question's own answer row, else a written check's: the composer,
      // with the check's Hint (and a chat's Skip).
      answer={claim?.answer ?? answerBoxOf(kind, item, {
        skip: { disabled: anyOf(attempt.skipBusy, attempt.busy, streaming), onSkip: () => void checks.skipQuickCheck() },
        hint: <CheckHintButton ladder={hintLadder.view} busy={attempt.busy || streaming} hintBusy={attempt.hintBusy} hintRetry={attempt.hintRetry}
          onHint={() => void checks.askHint()} inComposer />,
      })}
      attach={composer.target === "chat" ? attachSourceOf(lists.materials, courseId, listedCourses, libraryVisible, sessionId ? tutorSessionHref(sessionId) : tutorHomeHref(courseId)) : undefined}
      // Screenshots ride a chat message, like the Library files beside them
      // (chat/Screenshots.tsx); the other composer targets are answer boxes.
      screenshotUser={composer.target === "chat" ? userId : undefined}
      draftSeed={chat.draft.text} draftSeedKey={chat.draft.key}
      // wrapped up: the read-only bar a reopened session shows, with the way on
      footer={sessionClosed ? <ReadOnlyBar {...wrappedUpBar({ plan: planOnScreen, sessionIndex: planSessionN, busy: sessionTransitionBusy,
        onStartPlan: (n) => { if (planOnScreen) sw.start(planOnScreen, n); }, onCourse: showCourse, onNew: showHome })} /> : undefined}
    />
  );

  const openGoalEditor = () => { goalState.setEditorOpen(true); goalState.setError(null); };
  const renderBody = (): React.ReactNode => {
    if (picker.sessionsError) {
      return <SessionsErrorCard onRetry={flow.retrySessions} />;
    } else if (noCourses) {
      return <NoCourseCard />;
    } else if (readOnly) {
      // its exam's results under its greeting, as in the live log
      const cards = { ...turnArts, after: (m: ChatMsg) => <>{examCard(m, readOnly.messages)}{turnArts.after(m)}</> };
      return planOnScreen && planSessionN ? (
        <LoopPlanTranscript topic={readOnly.topic} messages={readOnly.messages} plan={planOnScreen} sessionIndex={planSessionN}
          busy={sessionTransitionBusy} cards={cards} onStart={(n) => sw.start(planOnScreen, n)} onCourse={showCourse} />
      ) : (
        <ReadOnlyTranscript topic={readOnly.topic} messages={readOnly.messages} startDisabled={sessionTransitionBusy} cards={cards}
          onStart={() => void flow.newSession({ closeCurrent: true, mode: deepLink.mode })} />
      );
    } else if (startCrisis && !sessionId) {
      // "Back to studying" starts a session on the course itself: the deep-link
      // topic may be the very text the card answered.
      return (
        <CenteredCard testId="loop-start-crisis">
          <CrisisSupportCard support={startCrisis} onDismiss={() => void flow.newSession({ mode: deepLink.mode })} />
        </CenteredCard>
      );
    } else if (loadError === "start" && !sessionId) {
      return <StartErrorCard starting={starting} onRetry={() => void retryStart()} paused={paused} />;
    } else if (loadingSessions && !sessionId) {
      // The page area as blocks inside the shell; a start already in flight
      // still says so in words.
      return <TutorPageSkeleton caption={starting ? "Starting your session…" : undefined} />;
    } else if (attempt.pendingGrade) {
      return <PendingGradeCard busy={anyOf(probe.busy, attempt.busy, streaming, starting, goalState.scopeLoading)} onRecover={() => void checks.recoverGrade()} />;
    } else if (goalState.editorOpen) {
      return <GoalEditor key={`${sessionId}:${courseId}`} goal={goalState.goal}
        nodes={railGraph.nodes.filter((node) => !node.is_subject_root)} busy={goalState.busy} error={goalState.error}
        loadingNodes={graphState.loading} nodesError={graphState.error} onRetryNodes={() => void graphState.refresh()}
        onSave={(next) => void answers.saveGoal(next)} onCancel={() => { goalState.setEditorOpen(false); requestAnimationFrame(() => goalState.buttonRef.current?.focus()); }} />;
    }
    return renderChat();
  };

  // A chat's pane opens from its cards: hiding it hands focus back to the card that opened it (else Artifacts).
  const hidePane = () => (kind === "chat" ? layout.hidePanelTo(`artifact-card-${shell.paneOpenId ?? ""}`, "tutor-panel-toggle") : layout.hidePanel());
  const renderRail = () => (
    <RailSlot key="rail" arts={arts} sessionPlan={sessionPlan} courseId={courseId} skillWords={skillWords}
      sessionId={shownId} openId={shell.paneOpenId} setOpenId={shell.setPaneOpenId} onAsk={askFrom(readOnly, turns.send)} onHide={hidePane}
      map={hasMap ? (
        <SessionMap
          nodes={railGraph.nodes}
          edges={railGraph.edges}
          highlightId={mapNodeId ?? undefined}
          practicedNodeIds={state.practiced}
          keepIds={sessionPlan?.plan.sessions?.find((s) => s.index === sessionPlan.session.index)?.concept_ids}
        />
      ) : undefined}
    />
  );

  const renderCourse = (c: EnrolledCourse) => (
    <LoopCourse course={c} onType={startChat} screenshotUser={userId} busy={!courseId || sessionTransitionBusy}
      sessions={sessionRows.filter((r) => r.courseId === c.course_id)}
      nodes={railGraph.nodes} edges={railGraph.edges} conceptsLoading={graphState.loading}
      materials={courseMaterials(c.course_id)}
      libraryHref={libraryVisible ? "/library" : null}
      onRetrySessions={lists.retryRecent} onRetryMaterials={lists.retryMaterials}
      onRetryConcepts={graphState.error ? () => void graphState.refresh() : null}
      onOpen={openRow} plans={plans} />
  );
  /** The conversation, or while a switch brings another session its skeleton:
   *  the live log's (the composer waits under it) or a transcript's. */
  const renderSwitch = () => {
    const loading = switchLoading(arriving, sw.switching);
    if (loading === "transcript") return <TranscriptSkeleton />;
    return loading || opening.pending ? renderChat(!!loading) : renderBody();
  };
  const renderSession = () => (
    <>
      {liveSession && <LearnerStateHook learner={learner} />}
      {liveSession && state.phase !== "close" && goalState.scopeError && (
        <ScopeSummary error={goalState.scopeError} ready={goalState.scopeReady} goal={goalState.goal} names={conceptNames} onRetry={() => void sync.retryLearningScope()} />
      )}
      <SessionFade sessionId={onScreenId(sessionId, readOnly, arriving)} switching={!!sw.switching} className={styles.fill}>{renderSwitch()}</SessionFade>
    </>
  );
  /** The main column's page: New chat, a course, a plan page, else the session. */
  const renderPage = (): React.ReactNode => {
    const pageable = !picker.sessionsError && !noCourses;
    if (view === "home" && pageable) {
      return <LoopHome onType={startChat} screenshotUser={userId} attach={attachSourceOf(lists.materials, courseId, listedCourses, libraryVisible, tutorHomeHref(courseId))}
        courses={listedCourses ?? []} onCourse={switchCourse}
        busy={anyOf(!courseId, sessionTransitionBusy, openSessions === null)}
        courseId={courseId} nodes={railGraph.nodes} plans={plans} />;
    }
    if (view === "course" && course) return renderCourse(course);
    if (isPlanView(view) && pageable) return plans.render(view);
    return renderSession();
  };
  // A phone: New chat, a course and a plan page keep a bar for the drawer.
  // In its own ChangeFade below: the session's bar arrives with its page, not ahead of it.
  const renderTop = () => barShown ? renderTopBar() : isMobile ? (
    <header className="flex shrink-0 items-center gap-3 border-b border-b-border bg-bg px-4 py-3">
      {renderReopen("bar")}
      <div className="ml-auto flex items-center gap-2">{renderMobileActions()}</div>
    </header>
  ) : null;

  const goalLabel = () => (goalState.goal ? goalState.goal.text || goalState.goal.target_node_ids.map((id) => conceptNames.get(id) ?? "Selected concept").join(", ") : "");
  const renderSidebar = () => (
    <TutorSidebar
      courses={listedCourses} courseId={view === "course" ? shell.courseView : null}
      plans={plansRead.plans} chats={sidebarChats(sessionRows, listedCourses)}
      currentChatId={inSession ? onScreenId(sessionId, readOnly, arriving) : null}
      query={shell.sideQuery} setQuery={shell.setSideQuery}
      newDisabled={!courseId || sessionTransitionBusy} showNew={!isMobile}
      onNewPlan={() => plans.showNewPlan()} onNewChat={showHome}
      onCourse={showCourse} onPlan={(id) => { const p = plansRead.plans?.find((x) => x.id === id); if (p) void plans.openPlan(p).catch((err) => sync.reportError(err, "Couldn't start the plan's session.")); }}
      onPlans={plans.showPlans}
      onChat={(id) => { const row = findRow(sessionRows, id); if (row) openRow(row); }}
      onAllChats={() => { if (courseId) showCourse(courseId); }}
      onRename={(row, title) => void edits.rename(row, title)} onDelete={(row) => void edits.remove(row)}
      onHide={layout.hideSide}
      onRetryChats={lists.retryRecent}
    />
  );
  const renderSide = () => <SidebarSwitch pane={planOnScreen && planSide ? "plan" : "tutor"}>{planOnScreen && planSide ? (
    <LoopPlanSidebar plan={planOnScreen} folded={layout.folded} live={planLive}
      today={{
        plan: panelPlan, cursor: planState.approved && state.phase !== "plan" ? planState.approved.cursor : undefined,
        currentNodeId: teaching ? currentNodeId : null, checked: state.practiced, checking: checkOpen,
        planned: planOnScreen.sessions.find((x) => x.index === planSessionN)?.concept_ids ?? [], nameOf: (id) => conceptNames.get(id) ?? "",
      }}
      nameOf={(id) => conceptNames.get(id) ?? ""} nodes={railGraph.nodes} sessionIndex={planSessionN}
      startDisabled={sessionTransitionBusy} onBack={showHome}
      onOpenDone={(x) => sw.openDone(planOnScreen, x)} onStart={(n) => sw.start(planOnScreen, n)} />
  ) : renderSidebar()}</SidebarSwitch>;
  /** The one Show sidebar while the Tutor sidebar is hidden (never beside a plan's):
   *  a session's bar leads with it, a phone's page bar holds it, else the
   *  main column's top corner. `at`: the call site asking. */
  const renderReopen = (at: "bar" | "corner") => {
    const shown = allOf(!planSide, anyOf(isMobile, !layout.sideOpen));
    return shown && (barShown || isMobile ? "bar" : "corner") === at ? <SidebarReopen onClick={layout.showSide} inBar={at === "bar"} /> : null;
  };

  return (
    // `fade-in` on a first paint; handed off from the Study hub, the tutor
    // carries on the arrival its skeleton began (lib/toolArrival.ts).
    <FullHeightScreen className={`${styles.screen} ${arrival.className}`} style={arrival.style}>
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
        <SideSlide show={anyOf(planSide, allOf(layout.sideOpen, !isMobile))}>{renderSide()}</SideSlide>
        {/* A phone: the sidebar is a modal drawer over the whole app (F6). */}
        {layout.sideOpen && isMobile && <TutorDrawer label="Sidebar" onClose={layout.hideSide}>{renderSidebar()}</TutorDrawer>}
        <div className={`${tutorStyles.main} relative`}>
          {renderReopen("corner")}
          <ChangeFade changeKey={barShown ? "session" : "page"} className="flex-none">{renderTop()}</ChangeFade>
          <div className={tutorStyles.body}>
            <ChangeFade changeKey={view} className={tutorStyles.center}>{renderPage()}</ChangeFade>
            <Presence show={showPanel}>{renderRail()}</Presence>
          </div>
        </div>
      </div>
    </FullHeightScreen>
  );
}
