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
import { VerdictSlot, useVerdictSkill } from "./verdict/VerdictCard";
import { useHintSteps } from "./question/HintLadder";
import { graphUsesSkill } from "@/lib/levels";
import React, { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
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
import type { EnrolledCourse } from "@/lib/api";
import { useFlag } from "@/context/FlagsContext";
import { useStudyNavShown } from "../useRetentionNav";
import { useFeedbackHold } from "@/lib/feedbackPacing";
import { initialLoopState, reduceLoopEvent } from "@/lib/learn/machine";
import { checkIsOpen } from "@/lib/learn/machine";
import { hasDeepLink, readDeepLink, useMilestoneLink } from "./deepLink";
import styles from "./LoopLearn.module.css";
import { GoalEditor, ScopeSummary } from "./LearningScope";
import { CrisisSupportCard, useCrisisSupport } from "../safety/CrisisSupportCard";
import { PrequestionCard } from "./PrequestionCard";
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
import { poseRow, useAnsweredChecks, useAnsweredProbes, useTypedAnswerFocus, type AnsweredProbe } from "./tutor/answered";
import { useTutorLists } from "./tutor/useTutorLists";
import { useSessionEdits } from "./tutor/useSessionEdits";
import { courseColor, mergeSessions, type TutorSessionRow } from "./tutor/sessions";
import tutorStyles from "./tutor/tutor.module.css";
import { CenteredCard } from "./CenteredCard";
import { ClosePanel } from "./ClosePanel";
import { TeachActions } from "./TeachActions";
import { withPlanHistory } from "./loopHistory";
import { modalOpen } from "./modalOpen";
import { ProbeCard, ProbePanel } from "./ProbePanel";
import { PlanV2, goalLocked } from "./plan/PlanV2";
import { CheckCard } from "./CheckCard";
import { LoopNotices } from "./LoopNotices";
import { ReadOnlyTranscript } from "./ReadOnlyTranscript";
import {
  conceptAt, conceptGoal, currentConcept, dueLink, findRow, linkGoal, panelPlanOf, learnProgressOf,
  tutorTopTitle, weakestConcept,
} from "./tutor/sessionView";
import { TUTOR_GUTTER } from "./tutor/gutter";
import { PlanPills } from "./tutor/PlanPills";

import { LearnerStateHook } from "./LearnerStateHook";
import {
  CHAT_NOTE, CONTINUE_MESSAGE, EXPLAIN_AGAIN_MESSAGE, SELF_EXPLAIN_SAVED_COPY, TEACHING,
} from "@/lib/learn/copy";
import { allOf, anyOf } from "@/lib/learn/predicates";
import { composerSpec } from "@/lib/learn/composer";
import { cardRows, crisisOnScreen, hideCardRows } from "@/lib/learn/chatLog";
import { conceptSkills, linkedNodeIdOf, loopConceptNames, railGraphOf, skillConceptIds } from "@/lib/learn/graphView";
import { focusBlocked, focusTargetFor, focusWasLost } from "@/lib/learn/focus";
import { canRefreshPractice, exhaustedPracticeAttempt, topicOfferOf } from "@/lib/learn/notices";
import type { Composer, LoopStartRequest, VerdictView } from "@/lib/learn/types";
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
  const listedTopic = picker.openSessions?.find((s) => s.session_id === session.sessionId)?.topic || null;
  const closeState = useLoopClose({
    sessionId: session.sessionId, listedTopic,
    courseName: picker.course?.course_name, readOnly: !!session.readOnly,
  });
  const answeredChecks = useAnsweredChecks<VerdictView>();
  const answeredProbes = useAnsweredProbes();
  const answered = useMemo(
    () => ({ clearChecks: answeredChecks.clear, clearProbes: answeredProbes.clear }),
    [answeredChecks.clear, answeredProbes.clear],
  );

  // ── The flows over those parts ───────────────────────────────────────────
  const parts = {
    core, state, toast, shell, picker, graph: graphState, degraded, session,
    goal: goalState, probe, plan: planState, attempt, prompts, chat, close: closeState,
  };
  const sync = useLoopSync({ ...parts, answered });
  const turns = useLoopTurns({ ...parts, focusNodeId: state.focusNodeId, sync });
  const { adopt: adoptOpening, log: withOpening, ...opening } = useOpening(session.sessionId);

  // A visible session id is not readiness: resume still reads its scope and
  // may pose a probe or materialise its plan. Let those operations settle before
  // wrapping up that session, rather than racing them against /close.
  const sessionTransitionBusy = anyOf(
    session.starting, goalState.scopeLoading, probe.busy, planState.loading, planState.busy,
    goalState.busy, closeState.busy, !!attempt.pendingGrade,
  );
  const flow = useLoopSessionFlow({
    ...parts, deepLink, transitionBusy: sessionTransitionBusy, interceptCrisis, sync,
    opening: { adopt: adoptOpening },
  });
  const answers = useLoopAnswers({ ...parts, interceptCrisis, sync, answeredProbes, send: turns.send });

  // ── Derived view data ──────────────────────────────────────────────────
  const graph = graphState.graph;
  const conceptNames = useMemo(
    () => loopConceptNames(graph.nodes, picker.courseId, planState.plan, planState.approved),
    [graph.nodes, planState.plan, planState.approved, picker.courseId],
  );
  const railGraph = useMemo(() => railGraphOf(graph, picker.courseId), [graph, picker.courseId]);
  // The deep link's ?suggest= / ?topic= concept, until a turn names one (legacy parity).
  const linkedNodeId = useMemo(
    () => linkedNodeIdOf(railGraph.nodes, deepLink.suggest, deepLink.topic), [railGraph.nodes, deepLink],
  );
  const focusNodeId = state.focusNodeId ?? linkedNodeId;
  // K08: the concept the session is on — the plan cursor the server moves
  const currentNodeId = currentConcept(planState.approved, focusNodeId);
  const item = state.item;
  const hintLadder = useHintSteps(item);
  const verdictSkill = useVerdictSkill();

  const checks = useLoopChecks({
    ...parts, interceptCrisis, sync, turns, conceptNames, currentNodeId,
    hintLadder, verdictSkill, answeredChecks, applyProbeAnswer: answers.applyProbeAnswer,
  });
  const prompting = useLoopPrompting({ ...parts, interceptCrisis, sync, turns });

  // Local names for the render below: the screen reads as one screen.
  const { view, courseView, ungraded, sideQuery, paneOpenId, setPaneOpenId } = shell;
  const { courses, courseId, listedCourses, course, openSessions, sessionsError } = picker;
  const { sessionId, readOnly, starting, loadError, startCrisis } = session;
  const { goal, progress: goalProgress, diagnosis, scopeReady, scopeError, practiceUnavailable } = goalState;
  const { plan, prereqs: planStarting, approved: approvedPlan } = planState;
  const { messages, streamingText, streaming } = chat;
  const { prequestion, selfExplain, guessCardOpen } = prompts;
  const { close, note: closeNote, wrapUpAsk } = closeState;
  const { pendingGrade, feedbackPending, hint, hintBusy, hypercorrectionHold, verdict } = attempt;
  const { send } = turns;
  const { newSession } = flow;
  const paused = state.budgetPause;
  const checkOpen = checkIsOpen(state);
  const exhaustedPractice = exhaustedPracticeAttempt(practiceUnavailable, goalProgress);
  const { composerRef, focusAfterRef } = core;
  const rootRef = useRef<HTMLDivElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const checkMeRef = useRef<HTMLButtonElement>(null);
  // spec §13 A139: the reply box of a "why" prompt that replaced the Continue row
  const selfExplainRef = useRef<HTMLTextAreaElement>(null);
  // The sidebar and the session panel: collapse when the conversation would
  // be too narrow, keep the student's own Show/Hide, return focus (U5, F6).
  const layout = useTutorLayout(rootRef, isMobile, allOf(view === "session", !!sessionId, !readOnly), sessionId);

  // The deep link is consumed at mount: drop it from the URL so a reload, or a
  // later session/course switch, never re-applies it (it was sticky).
  const urlCleaned = useRef(false);
  useEffect(() => {
    if (urlCleaned.current || !hasDeepLink(deepLink)) return;
    urlCleaned.current = true;
    router.replace(pathname || "/learn", { scroll: false });
  }, [deepLink, router, pathname]);

  // ── Tutor shell: sidebar, home, course page, all sessions ────────────────
  // Every session the student has, across courses (the sidebar's recents, T2,
  // T3), a course page's material (read once, when one first opens) and the
  // reviews due — each read failure shown as one, with a retry (F11).
  const lists = useTutorLists({
    userId, sessionId, sessionClosed: state.phase === "close", studyVisible,
  });
  const sessionRows = useMemo(
    () => mergeSessions(lists.recent, openSessions, courseId, picker.openComplete),
    [lists.recent, openSessions, courseId, picker.openComplete],
  );
  // K31: rename and delete a recent; deleting the one on screen lets go of it and goes home.
  const edits = useSessionEdits({ userId, toast, lists, setOpenSessions: picker.setOpenSessions,
    onDeleted: (id) => { if (id === core.sessionRef.current || id === readOnly?.id) { flow.letGo(); shell.setView("home"); } } });
  const { closeDrawer } = layout;
  const showHome = () => { shell.setView("home"); closeDrawer(); };
  /** Show another course: its sessions load (and an open one resumes) behind the page. */
  const switchCourse = (v: string) => flow.switchCourse(v);
  /** A course's page (a milestone link opens its course). */
  const showCourse = (id: string) => { switchCourse(id); shell.setCourseView(id); shell.setView("course"); closeDrawer(); };
  useMilestoneLink(deepLink, courses, showCourse);
  /** A listed session: an open one resumes; a wrapped-up one opens read-only (T14). */
  const openRow = (row: TutorSessionRow) => {
    shell.setView("session");
    closeDrawer();
    flow.openRow(row);
  };
  /** T1's start: a new session (the open one on screen is wrapped up first),
   *  on the concepts of `goal` when one was chosen (K05, K30). */
  const startGuided = (opts: { topic?: string; goal?: LoopStartRequest["goal"]; ask?: boolean; typed?: boolean } = {}) => {
    shell.setView("session");
    // the session shows at once, as a conversation: what was typed is its first message (tutor/opening.ts)
    return opening.start(opts, () => newSession({ closeCurrent: true, topic: opts.topic, mode: deepLink.mode, goal: opts.goal, ask: opts.ask }));
  };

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
    const shown = hideCardRows(history, cardRows(item, hint, prequestion));
    return withOpening(shown); // a start from a page: the typed line, the tutor's typing row
  }, [messages, state.phase, plan, approvedPlan, item, hint, prequestion, withOpening]);

  // spec §13 A135: apply `focusAfterRef` once the screen has settled — no reply
  // streaming, the target rendered and enabled. Only a lost focus (left on the
  // page itself when the control that started the action was disabled or
  // removed) moves: new content that took focus first — a posed check, the
  // plan's heading, a dialog — keeps it.
  useLayoutEffect(() => {
    const want = focusAfterRef.current;
    if (!want) return;
    if (modalOpen()) {
      focusAfterRef.current = null;
      return;
    }
    if (streaming) return;
    const composer = composerRef.current;
    const lost = focusWasLost(document.activeElement, want, composer);
    // a written answer's box is the composer (Chat.dc.html)
    const typed = item && item.format !== "mc_reason" ? composer : null;
    const answer = rootRef.current?.querySelector<HTMLElement>("[data-answer-start]") ?? typed;
    const target = focusTargetFor(want, {
      selfExplain: selfExplainRef.current, continueButton: continueRef.current,
      answer, checkMe: checkMeRef.current, composer, typed,
    });
    if (!target) {
      if (!lost) focusAfterRef.current = null; // the target is gone and focus is held elsewhere: settled
      return;
    }
    if (focusBlocked(target)) return;
    focusAfterRef.current = null;
    if (lost) target.focus();
  });
  const topicOffer = topicOfferOf(deepLink.topic, {
    sessionId, teaching: TEACHING.includes(state.phase), starting,
    sessionsListed: openSessions !== null, listedTopic,
  });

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
  const teaching = TEACHING.includes(state.phase);
  const mapNodeId = currentNodeId ?? focusNodeId;
  const treeHref = mapNodeId ? `/dashboard?node=${encodeURIComponent(mapNodeId)}` : "/dashboard";
  // a graded check's verdict files its card: it stays in the log as the record
  useTypedAnswerFocus([probe.item, item], composerRef);
  const settleAnswered = answeredChecks.settle;
  useEffect(() => {
    if (verdict) settleAnswered(verdict, verdictSkill.before, state.learnerState);
  }, [verdict, settleAnswered, verdictSkill.before, state.learnerState]);

  const panelSkills = (): PanelConcept[] =>
    conceptSkills(skillConceptIds(panelPlan, mapNodeId), state.learnerState, railGraph.nodes, conceptNames);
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
  const goalButtonDisabled = goalLocked([starting, probe.busy, planState.busy, goalState.busy, !scopeReady, !!pendingGrade]);
  const openGoalEditor = () => { goalState.setEditorOpen(true); goalState.setError(null); };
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
          <button data-testid="loop-close-button" type="button" className="btn btn--sm" onClick={() => void flow.doClose()}
            disabled={closeState.busy || !!pendingGrade || streaming} title="Wrap up this session">
            {closeState.busy ? "Wrapping up…" : "Wrap up"}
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

  const crisisShown = crisisOnScreen(!!startCrisis && !sessionId, crisisDialogSupport !== null, messages);
  // a render call, not a component: React sees the tree the inline JSX produced
  const renderNotices = () => (
    <LoopNotices
      paused={paused}
      studyVisible={studyVisible}
      quizVisible={quizVisible}
      courseId={courseId}
      noCheckItems={degraded.noCheckItems}
      preparing={degraded.noCheckItems === "preparing" && !crisisShown}
      materialsNote={degraded.materialsNote && !crisisShown}
      practiceUnavailable={practiceUnavailable} goalProgress={goal ? goalProgress : null}
      names={conceptNames}
      exhaustedPracticeAttempt={exhaustedPractice}
      libraryVisible={libraryVisible}
      canRefreshPractice={canRefreshPractice(state.phase, teaching, !!item, feedbackPending)}
      refreshDisabled={sessionTransitionBusy || streaming || attempt.checkBusy}
      onRefreshPractice={() => {
        if (!sessionId) return;
        if (state.phase === "plan") void sync.loadPlan(sessionId, core.gen.current);
        else void checks.checkMe();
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
      continueDisabled={anyOf(!!paused, streaming, starting, goalState.scopeLoading, hypercorrectionHold)}
      checkMeDisabled={anyOf(attempt.checkBusy, streaming, feedbackPending, starting, goalState.scopeLoading, hypercorrectionHold)} ungraded={ungraded}
      pendingNote={allOf(feedbackPending, !streaming, !attempt.note)}
      streaming={streaming}
      checkNote={attempt.note}
      continueRef={continueRef}
      checkMeRef={checkMeRef}
      onContinue={() => { attempt.setDwellMs(null); send(CONTINUE_MESSAGE); }}
      onCheckMe={() => void checks.checkMe()}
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
        draft={attempt.draft}
        setDraft={attempt.setDraft}
        busy={attempt.busy || streaming}
        hint={hint}
        hintBusy={hintBusy}
        hintRetry={attempt.hintRetry}
        ladder={hintLadder.view}
        answerInComposer
        onSubmit={() => void checks.submitAttempt(false)}
        onIdk={() => void checks.submitAttempt(true)}
        onHint={() => void checks.askHint()}
        selfExplain={
          // spec §13 A139: the worked example's (or shown solution's) "why"
          // prompt, under the hint — the Hint button keeps focus here
          selfExplain ? (
            <SelfExplainCard
              key={selfExplain.prompt_id}
              prompt={selfExplain}
              nested
              busy={prompts.explainBusy || attempt.busy || streaming} saving={prompts.explainBusy} onDraft={prompts.setExplainDraft}
              onSend={(reply) => void prompting.sendSelfExplain(reply)}
              onSkip={() => void prompting.sendSelfExplain(null)}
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
          item={probe.item}
          count={probe.count}
          draft={probe.draft}
          setDraft={probe.setDraft}
          note={probe.note}
          busy={probe.busy}
          loadFailed={loadError === "probe"}
          answerInComposer
          onSubmit={() => void answers.submitProbe(false)}
          onIdk={() => void answers.submitProbe(true)}
          onRetry={() => { if (sessionId) void sync.nextProbe(sessionId, core.gen.current); }}
        /></>
      );
    }
    if (state.phase === "plan") {
      return (
        <PlanV2 diagnosis={diagnosis} names={conceptNames} plan={plan} starting={planStarting}
          busy={planState.busy} loadFailed={loadError === "plan"} onApprove={() => void answers.approvePlan()}
          onRetry={() => { if (sessionId) void sync.loadPlan(sessionId, core.gen.current); }}
          goal={{ has: !!goal, disabled: goalButtonDisabled, open: openGoalEditor }} goalRef={goalState.buttonRef} artifact={artifactCard("plan")} />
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
              busy={prompts.guessBusy || streaming || starting || goalState.scopeLoading}
              onGuess={(guess) => void prompting.submitPrequestion(guess)}
              onExplain={() => void prompting.submitPrequestion("explain")}
            />
          </ChatIndent>
        ) : selfExplain ? (
          // spec §13 A139: the feedback's "why" prompt stands in for Continue / Check me
          <ChatIndent>
            <SelfExplainCard
              key={selfExplain.prompt_id}
              prompt={selfExplain}
              inputRef={selfExplainRef}
              busy={prompts.explainBusy || streaming || starting || goalState.scopeLoading} saving={prompts.explainBusy} onDraft={prompts.setExplainDraft}
              onSend={(reply) => void prompting.sendSelfExplain(reply)}
              onSkip={() => void prompting.sendSelfExplain(null)}
            />
          </ChatIndent>
        ) : !streaming && renderTeachActions())}
        {/* Always in the DOM, so a close that must wait, or a saved explanation, is announced (spec §13 A135, A139). */}
        <div aria-live="polite">
          {closeNote && <div role="status" className="pl-11 text-sm text-text-muted">{closeNote}</div>}
          {prompts.explainSaved && (
            <div role="status" data-testid="loop-self-explain-saved" className="pl-11 text-sm text-text-muted">{SELF_EXPLAIN_SAVED_COPY}</div>
          )}
        </div>
      </>
    );
  };

  const composerOf = (): Composer => {
    const spec = composerSpec({
      phase: state.phase,
      probeTyped: !!probe.item && probe.item.format !== "mc_reason", probeBusy: probe.busy,
      checkTyped: !!item && item.format !== "mc_reason", attemptBusy: attempt.busy, hintBusy,
      checkOpen, guessCardOpen, explainDraftHeld: prompts.explainDraft && !!selfExplain, paused,
    });
    if (spec.target === "probe") {
      return { ...spec, send: (t) => void answers.submitProbe(false, t), draft: (t) => probe.setDraft((d) => ({ ...d, answer: t })) };
    }
    if (spec.target === "check") {
      return { ...spec, send: (t) => void checks.submitAttempt(false, t), draft: (t) => attempt.setDraft((d) => ({ ...d, answer: t })) };
    }
    return { ...spec, send };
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
        onStop={turns.stop}
        onRetry={turns.retryTurn}
        disabled={anyOf(starting, goalState.scopeLoading, composer.off)}
        placeholder={composer.placeholder}
        note={anyOf(!!item, state.phase === "probe") ? null : CHAT_NOTE}
        attachHref={libraryVisible ? "/library" : undefined}
        // Z08: code serves class material verbatim here (a check pose, an H2
        // passage, a worked sibling, a reference): drawn inert, never a live link
        markdown="inert"
        draftSeed={chat.draft.text}
        draftSeedKey={chat.draft.key}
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
          <button data-testid="loop-sessions-retry" className="btn btn--primary" onClick={flow.retrySessions}>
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
          <button data-testid="loop-start-retry" className="btn btn--primary" disabled={starting} onClick={() => void flow.retryStart()}>
            Try again
          </button>
        </CenteredCard>
      );
    } else if (loadingSessions && !sessionId) {
      return <div className={styles.loading}>{starting ? "Starting your session…" : "Loading…"}</div>;
    } else if (pendingGrade) {
      const busy = anyOf(probe.busy, attempt.busy, streaming, starting, goalState.scopeLoading);
      return (
        <CenteredCard testId="loop-pending-grade">
          <h2 className={`h-serif ${styles.cardTitle} ${styles.cardTitleLg}`}>Finish checking saved answer</h2>
          <p role="status" className={`${styles.cardText} ${styles.cardTextLoose}`}>
            Your answer was saved before checking finished. Continue with that saved result; you don&apos;t need to answer again.
          </p>
          <button type="button" data-testid="loop-recover-grade" className={`btn btn--primary ${styles.recoverBtn}`}
            disabled={busy} aria-busy={busy} onClick={() => void checks.recoverGrade()}>
            {busy ? "Finishing check…" : "Finish checking saved answer"}
          </button>
        </CenteredCard>
      );
    } else if (goalState.editorOpen) {
      return <GoalEditor key={`${sessionId}:${courseId}`} goal={goal}
        nodes={railGraph.nodes.filter((node) => !node.is_subject_root)} busy={goalState.busy} error={goalState.error}
        loadingNodes={graphState.loading} nodesError={graphState.error} onRetryNodes={() => void graphState.refresh()}
        onSave={(next) => void answers.saveGoal(next)} onCancel={() => { goalState.setEditorOpen(false); requestAnimationFrame(() => goalState.buttonRef.current?.focus()); }} />;
    }
    return renderChat();
  };

  const renderRail = () => (
    <RailSlot key="rail" arts={arts} courseId={courseId} courseLabel={course?.course_code || course?.course_name || ""} held={!!item || !!probe.item} plan={panelPlan} skillWords={graphUsesSkill(railGraph.nodes)}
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
        onRetryMaterials={lists.retryMaterials} onRetryConcepts={graphState.error ? () => void graphState.refresh() : null}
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
        <ScopeSummary error={scopeError} ready={scopeReady} goal={goal} names={conceptNames} onRetry={() => void sync.retryLearningScope()} />
      )}
      {notices}
      <ChangeFade changeKey="session" className={styles.fill}>{opening.pending ? renderChat() : renderBody()}</ChangeFade>
    </>
  );
  /** K30: New session's goal editor after a refused start — saving starts the session on that goal. */
  const renderStartGoal = () => (
    <GoalEditor key={`start:${courseId}`} goal={goalState.startGoal} nodes={railGraph.nodes.filter((node) => !node.is_subject_root)}
      busy={starting} error={goalState.error} loadingNodes={graphState.loading} nodesError={graphState.error} onRetryNodes={() => void graphState.refresh()}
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
      setQuery={shell.setSideQuery}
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
