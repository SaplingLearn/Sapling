"use client";
/**
 * Starting, resuming, listing and wrapping up a loop session — a graded
 * session, a chat, or a plan's session.
 *
 * Resume before probe: a reload of /learn never starts a probe while an open
 * loop session exists (§11.3), and a resume only READS. A new session wraps up
 * the open one it leaves (A60), so sessions do not pile up open, and a close
 * that cannot run now starts nothing.
 *
 * Two seams the screen fills, because what they do belongs to the page and not
 * to the session: `startFromLink` (a deep link's start — a chat, a plan page or
 * a session) and `sync.resyncRef` (K26: re-entering the session as the server
 * now has it, which is `resume`).
 */

import { useCallback, useEffect, useRef } from "react";
import {
  closeLoopSession, getLoopSessionStatus, listLoopSessionsFor, resumeSession, startLoopSession,
  type LoopOpenSession, type SessionKind,
} from "@/lib/api";
import { extractErrorDetail, humanizeError } from "@/lib/errorMessage";
import { crisisSupportIn, crisisSupportInError, takeNoteCardShown } from "@/lib/crisisSupport";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { useToast } from "@/components/ToastProvider";
import { SESSION_CLOSED_DETAIL, sessionRefusal } from "@/components/learn/sessionErrors";
import { leavingFor, type TutorSessionRow } from "@/components/learn/tutor/sessions";
import { runChatStart, type StartAsk } from "@/components/learn/tutor/chatStart";
import type { ShellStatus } from "@/components/learn/tutor/useSessionShell";
import { linkStart, type LinkStart } from "@/components/learn/tutor/startRoutes";
import type { ChatArtifactsTurn } from "@/components/learn/tutor/useChatArtifacts";
import type { DeepLink } from "@/components/learn/deepLink";
import { CLOSE_RETRY_COPY, MOVED_ELSEWHERE_COPY } from "./copy";
import { asMsg, groundedExtra, statusPhase, toChat } from "./messages";
import type { LoopUiState } from "./machine";
import type { LoopCore } from "./useLoopCore";
import type { LoopShell } from "./useLoopShell";
import type { LoopPicker } from "./useLoopPicker";
import type { LoopGraphState } from "./useLoopGraph";
import type { LoopSessionState } from "./useLoopSession";
import type { LoopGoalState } from "./useLoopGoal";
import { examResultsOf, type LoopProbeState } from "./useLoopProbe";
import type { LoopAttemptState } from "./useLoopAttempt";
import type { LoopPromptState } from "./useLoopPrompts";
import type { LoopChatState } from "./useLoopChat";
import type { LoopCloseState } from "./useLoopClose";
import type { LoopSync } from "./useLoopSync";
import type { LoopTurns } from "./useLoopTurns";

/** What `beginStart` settled before the start's own request runs. */
export interface StartedFrom {
  g: number;
  courseId: string;
  startKind: SessionKind;
  title: string;
  fromNoteId: string | null;
  cardShown: boolean;
}

export interface LoopSessionFlowInput {
  core: LoopCore;
  state: LoopUiState;
  toast: ReturnType<typeof useToast>;
  deepLink: DeepLink;
  /** True while a start or close must wait for the session to settle. */
  transitionBusy: boolean;
  /** docs/safety/crisis-support.md: the card shown in place of a tutor answer. */
  interceptCrisis: (payload: unknown) => boolean;
  sync: LoopSync;
  turns: LoopTurns;
  shell: LoopShell;
  picker: LoopPicker;
  graph: LoopGraphState;
  session: LoopSessionState;
  goal: LoopGoalState;
  /** A taken practice exam's results, read with the session's messages. */
  probe: Pick<LoopProbeState, "setExamResults">;
  attempt: LoopAttemptState;
  prompts: LoopPromptState;
  chat: LoopChatState;
  close: LoopCloseState;
  /** tutor/opening.ts: a start from a page, until its session is here. */
  opening: { adopt: (sid: string) => void };
  /** tutor/useSessionShell.ts: which kind of session is on screen, and the
   *  three ways a start moves it (begin → adopt, or `mark` for a plan's);
   *  `noteStatus` takes a new chat's "Check me" concepts. */
  shellKind: {
    kind: SessionKind;
    begin: (kind: SessionKind) => void;
    adopt: (sid: string) => void;
    noteStatus: (sid: string, st: ShellStatus) => void;
  };
  /** A resumed session's (and a transcript's) artifact cards are placed from
   *  its message times. */
  artifactTurn: ChatArtifactsTurn;
  /** The main column shows the session (and a phone's drawer closes). */
  enterSessionView: () => void;
  /** The deep link's start, which the screen fills in (it owns the pages a
   *  link can land on). Called once, from the first sessions read. */
  startFromLink: React.RefObject<(start: LinkStart) => Promise<unknown> | void>;
}

/** A session's messages (GET /resume), as read for a switch. */
type MessagesRead = ReturnType<typeof resumeSession>;

/** A session picked in another course, or past its course's open list: it is
 *  shown once that course's sessions list, and its messages are read meanwhile. */
type PendingPick = { id: string; row: TutorSessionRow; read: MessagesRead };

/** The session a sessions read is for (a pick, else the deep link's
 *  ?resume=, while one is still wanted) and, for a pick, the row it was picked
 *  from and its messages already asked for (a pick overtaken is dropped). */
function wantedOf(picked: PendingPick | null, pending: boolean, linked: string | null) {
  const wanted = pending ? (picked?.id ?? linked) : null;
  const ahead = picked && picked.id === wanted ? picked : { row: null, read: undefined };
  return { wanted, ahead };
}

export interface LoopSessionFlow {
  /** Resume `s`; `row` names it until its conversation is here; `read`: its messages, already asked for. */
  resume: (s: LoopOpenSession, row?: TutorSessionRow | null, read?: MessagesRead) => Promise<void>;
  openReadOnly: (id: string, row?: TutorSessionRow | null, read?: MessagesRead) => Promise<void>;
  /** A plan-less loop session on `topic`, and its check-in. */
  newSession: (request?: Omit<StartAsk, "first">) => Promise<void>;
  /** A chat's start: one stream opens the chat and answers its first message. */
  openChat: (said: string, mode?: string, files?: ChatMsg["attachments"]) => Promise<void>;
  loadSessions: () => Promise<void>;
  doClose: () => Promise<void>;
  /** The start card's "Try again" repeats the last start. */
  lastStart: React.RefObject<StartAsk>;
  retrySessions: () => void;
  /** Let go of the session on screen (its turns, its id). */
  letGo: () => void;
  /** Show another course: its sessions load (and an open one resumes) behind the page. */
  switchCourse: (courseId: string) => void;
  /** A listed session: an open one resumes; a wrapped-up one opens read-only (T14). */
  openRow: (row: TutorSessionRow) => void;
}

export function useLoopSessionFlow(input: LoopSessionFlowInput): LoopSessionFlow {
  const {
    core, state, toast, deepLink, transitionBusy, interceptCrisis, sync, turns, shell, picker,
    graph, session, goal, probe, attempt, prompts, chat, close, opening, shellKind, artifactTurn,
    enterSessionView, startFromLink,
  } = input;
  const { userId, gen, sessionRef, phaseRef, streamAbortRef, dispatch } = core;
  const { clearSessionView, loadLearningScope, loadPlan, nextProbe, reportError, resyncRef } = sync;
  const { noteStatus: noteShellStatus } = shellKind;
  const { setView } = shell;
  const {
    courses, courseId, setCourseId, course, openSessions, setOpenSessions, setOpenComplete,
    setSessionsError, dropFromPicker, listStarted, loadCourses,
  } = picker;
  const { sessionId, readOnly, setReadOnly, setStarting, setLoadError, setStartCrisis, arriving, setArriving, enter } = session;
  const { applyScope, setScopeReady } = goal;
  const { setExamResults } = probe;
  const { setFeedbackPending, pendingGrade } = attempt;
  const { setPrequestion, setSelfExplain } = prompts;
  const { setMessages, streaming } = chat;
  const { setBusy: setCloseBusy, setNote: setCloseNote, show: showClose } = close;
  const { refresh: refreshGraph } = graph;

  const bootKey = useRef<string | null>(null);
  const resumePending = useRef(true); // the deep link's ?resume= is honoured once
  const topicStarted = useRef(false); // the deep link's start runs once
  const lastStart = useRef<StartAsk>({});
  /** A session picked in another course: resumed once that course's sessions list. */
  const pendingResume = useRef<PendingPick | null>(null);

  // Its messages and its status are read together, neither waiting on the
  // other (the switch is one round trip, not two); the conversation shows
  // once its messages are here (`arriving` until then: the switch's skeleton).
  const resume = useCallback(async (s: LoopOpenSession, row: TutorSessionRow | null = null, read?: MessagesRead) => {
    const g = ++gen.current;
    clearSessionView();
    setStarting(true);
    enter(s.session_id);
    setArriving({ id: s.session_id, live: true, row });
    dispatch({ type: "phase", phase: s.phase });
    setFeedbackPending(s.phase === "feedback");
    try {
      const messages = (read ?? resumeSession(s.session_id)).then((r) => {
        if (g !== gen.current) return;
        setMessages(toChat(artifactTurn.restore(r.messages ?? [])));
        setExamResults(examResultsOf(s.session_id, r.session));
      }, (err: unknown) => {
        if (g === gen.current) toast.error(humanizeError(err, "Couldn't load this session's messages."));
      }).finally(() => { if (g === gen.current) setArriving(null); });
      const [, latest] = await Promise.all([messages, loadLearningScope(s.session_id, g)]);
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
  }, [
    clearSessionView, nextProbe, loadPlan, loadLearningScope, toast, gen, dispatch,
    enter, setStarting, setArriving, setFeedbackPending, setMessages, artifactTurn, setExamResults,
  ]);

  const resyncing = useRef(false);
  useEffect(() => {
    resyncRef.current = (sid: string) => {
      if (resyncing.current || sid !== sessionRef.current) return;
      resyncing.current = true;
      toast.info(MOVED_ELSEWHERE_COPY);
      const s = { session_id: sid, topic: "", started_at: "", phase: phaseRef.current };
      void resume(s).finally(() => { resyncing.current = false; });
    };
  }, [resume, toast, resyncRef, sessionRef, phaseRef]);

  const openReadOnly = useCallback(async (id: string, row: TutorSessionRow | null = null, read?: MessagesRead) => {
    const g = ++gen.current;
    clearSessionView();
    enter(null);
    setArriving({ id, live: false, row });
    try {
      const r = await (read ?? resumeSession(id));
      if (g !== gen.current) return;
      setReadOnly({ id, topic: r.session?.topic ?? "", messages: toChat(artifactTurn.restore(r.messages ?? [])) }); // its cards, placed again
      setExamResults(examResultsOf(id, r.session));
    } catch {
      // the same retry state as a failed /sessions — never a probe
      if (g === gen.current) setSessionsError(true);
    } finally {
      if (g === gen.current) setArriving(null);
    }
  }, [clearSessionView, gen, enter, setArriving, setReadOnly, setSessionsError, artifactTurn, setExamResults]);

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
  }, [userId, reportError, dropFromPicker, gen, setStarting, setCloseNote]);

  /** Adopt a started session: its id, scope, opener and budget. False when the
   *  crisis-support card answered instead (no session was opened). Send to
   *  tutor's note matched: the card beside the session, unless the notetaker
   *  just showed it (`cardShown`). */
  const adoptStarted = useCallback((r: Awaited<ReturnType<typeof startLoopSession>>, cardShown: boolean): boolean => {
    const crisisSupport = crisisSupportIn(r);
    if (crisisSupport && !r.crisis_support_alongside) { setStartCrisis(crisisSupport); return false; } // no session was opened
    if (crisisSupport && !cardShown) interceptCrisis(r);
    enter(r.session_id);
    opening.adopt(r.session_id);
    shellKind.adopt(r.session_id);
    applyScope(r);
    setScopeReady(true);
    if (r.initial_message) setMessages([asMsg("assistant", r.initial_message, groundedExtra(r))]);
    if (r.budget?.level === "hard") {
      // A27: a capped student still gets the template opener and the probe
      dispatch({ type: "budget", level: "hard", resetAt: r.budget.reset_at, sessionCapped: r.budget.session_capped, pauseNovice: r.budget.pause_novice });
    }
    return true;
  }, [
    applyScope, interceptCrisis, opening, shellKind, dispatch, enter, setStartCrisis,
    setScopeReady, setMessages,
  ]);

  /** What every start does first, a chat's and a session's: remember it for the
   *  start card's "Try again", leave the session on screen (`closeCurrent`, the
   *  "New session" button: the open session being left is closed first — A60's
   *  wrap-up — so sessions do not pile up open; a close that cannot run now
   *  (409) starts nothing; with none on screen, a read-only transcript, the
   *  course's listed open session is the one left, Z64; a chat wraps nothing
   *  up), and clear the screen for the new one. Null: nothing starts. */
  const beginStart = useCallback(async ({ closeCurrent = false, topic, mode, first }: StartAsk): Promise<StartedFrom | null> => {
    if (!courseId || !userId || transitionBusy) return null;
    lastStart.current = { topic, mode, first };
    // An explicit start wins over a boot that has not listed the sessions yet.
    bootKey.current = `${userId}:${courseId}`;
    const startKind: SessionKind = first === undefined ? "session" : "chat";
    const leaving = leavingFor(closeCurrent, startKind, { id: sessionRef.current, open: state.phase !== "close", kind: shellKind.kind }, openSessions);
    if (leaving && !(await wrapUpLeaving(leaving))) return null;
    const g = ++gen.current;
    clearSessionView(); enter(null);
    setStarting(true); shellKind.begin(startKind);
    // G1: a start on Send to tutor's note title, unchanged, names the note
    const fromNoteId = deepLink.note && topic === deepLink.topic ? deepLink.note : null;
    return { g, courseId, startKind, title: topic || course?.course_name || "", fromNoteId, cardShown: !!fromNoteId && takeNoteCardShown(fromNoteId) };
  }, [
    courseId, userId, course, deepLink, state.phase, shellKind, openSessions, transitionBusy,
    clearSessionView, wrapUpLeaving, gen, sessionRef, enter, setStarting,
  ]);

  /** A start that opened nothing: the card a refusal (a 429, a 500) can carry
   *  (b2-data's note-matched screen, via ErrorCardMiddleware; docs/safety/crisis-support.md)
   *  unless Send to tutor just showed it for this note, and the start card's retry. */
  const startFailed = useCallback((err: unknown, cardShown: boolean) => {
    if (!cardShown) interceptCrisis({ crisis_support: crisisSupportInError(err) });
    setLoadError("start"); // never an empty probe: the start card offers a retry
    reportError(err, "Couldn't start a session.", { shownInline: true });
  }, [interceptCrisis, reportError, setLoadError]);

  /** Open a plan-less loop session on `topic`, and its check-in. */
  const newSession = useCallback(async (opts: Omit<StartAsk, "first"> = {}) => {
    const s = await beginStart(opts);
    if (!s) return;
    try {
      const r = await startLoopSession(userId, s.courseId, s.title, opts.mode, undefined, s.fromNoteId);
      if (s.g !== gen.current || !adoptStarted(r, s.cardShown)) return;
      await nextProbe(r.session_id, s.g);
      // /probe/next materialised the session row: list it
      if (s.g === gen.current) listStarted(r.session_id, s.title, s.startKind);
    } catch (err) {
      if (s.g === gen.current) startFailed(err, s.cardShown);
    } finally {
      if (s.g === gen.current) setStarting(false);
    }
  }, [userId, beginStart, nextProbe, adoptStarted, startFailed, listStarted, gen, setStarting]);

  /** A chat's start: one stream opens the chat and answers its first message (tutor/chatStart.ts). */
  const openChat = useCallback(async (said: string, mode?: string, files?: ChatMsg["attachments"]) => {
    const s = await beginStart({ topic: said, mode, first: said });
    if (!s) return;
    await runChatStart({ userId, courseId: s.courseId, topic: s.title, message: said, mode, fromNoteId: s.fromNoteId, ...(files?.length ? { documentIds: files.map((f) => f.id) } : {}) }, s.cardShown, {
      runTurn: turns.runTurn, interceptCrisis, startFailed: (err) => startFailed(err, s.cardShown),
      onSession: (sid) => {
        if (s.g !== gen.current || !adoptStarted({ session_id: sid, initial_message: "" }, true)) return false;
        dispatch({ type: "phase", phase: "teach" }); // a chat teaches from its first message
        listStarted(sid, s.title, s.startKind); setStarting(false);
        // the concepts its "Check me" may offer (a resume reads them with its
        // status); unread, the chat offers none
        getLoopSessionStatus(sid, userId).then((st) => noteShellStatus(sid, st), () => {});
        return true;
      },
    });
    if (s.g === gen.current) setStarting(false);
  }, [
    userId, beginStart, adoptStarted, listStarted, turns, interceptCrisis, startFailed,
    gen, dispatch, setStarting, noteShellStatus,
  ]);

  const loadSessions = useCallback(async () => {
    if (!courseId || !userId) return;
    const g = ++gen.current;
    const { wanted, ahead } = wantedOf(pendingResume.current, resumePending.current, deepLink.resume);
    pendingResume.current = null;
    let listed: Awaited<ReturnType<typeof listLoopSessionsFor>>;
    try {
      listed = await listLoopSessionsFor(userId, courseId, wanted);
    } catch {
      // never falls through to a new session or a probe (spec §11.3)
      if (g === gen.current) { setSessionsError(true); setArriving(null); }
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
      await resume(found, ahead.row, ahead.read);
    } else if (wanted) {
      await openReadOnly(wanted, ahead.row, ahead.read); // a legacy (or closed) session: read-only
    } else if (linkStart(deepLink) && !topicStarted.current) {
      // a link from another surface starts what it names, once (tutor/startRoutes.ts)
      topicStarted.current = true;
      await startFromLink.current(linkStart(deepLink)!);
    } else {
      // wireframe T1: the Tutor home, never a probe the student did not ask
      // for. Open sessions wait in the sidebar: a reload or a course switch
      // lands here, not in the last session (owner, 2026-12-01)
      setView((v) => (v === "session" ? "home" : v));
    }
  }, [
    courseId, userId, courses, deepLink, openReadOnly, resume, gen, startFromLink,
    setSessionsError, setOpenSessions, setOpenComplete, setCourseId, setView, setArriving,
  ]);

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

  const doClose = async () => {
    if (!sessionId || close.busy || pendingGrade || streaming) return;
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
      streamAbortRef.current?.abort();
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

  const letGo = () => {
    ++gen.current;
    clearSessionView();
    enter(null);
  };
  const switchCourse = (v: string) => {
    if (v !== courseId) {
      letGo();
      setOpenSessions(null);
      setCourseId(v);
    }
  };
  /** Show `row` once its course's sessions list (`course`: another course's,
   *  switched to now), reading its messages meanwhile; its name and the
   *  switch's skeleton are on screen from the click. */
  const pickAfterList = (row: TutorSessionRow, course: string | null) => {
    const read = resumeSession(row.id);
    read.catch(() => {}); // the switch reports a failure; one overtaken is dropped
    pendingResume.current = { id: row.id, row, read };
    resumePending.current = true;
    if (course) switchCourse(course);
    else void loadSessions();
    setArriving({ id: row.id, live: row.open, row });
  };
  const openRow = (row: TutorSessionRow) => {
    enterSessionView();
    if ((row.id === sessionId && !readOnly) || row.id === arriving?.id) return;
    if (row.courseId && row.courseId !== courseId && courses?.some((c) => c.course_id === row.courseId)) {
      pickAfterList(row, row.courseId);
      return;
    }
    const listed = openSessions?.find((s) => s.session_id === row.id);
    if (listed) void resume(listed, row);
    else if (row.open) pickAfterList(row, null); // K29: past the open list's cap
    else void openReadOnly(row.id, row);
  };
  const retrySessions = () => {
    setSessionsError(false);
    setOpenSessions(null);
    if (!courses) void loadCourses();
    else void loadSessions();
  };

  return {
    resume, openReadOnly, newSession, openChat, loadSessions, doClose, lastStart,
    retrySessions, letGo, switchCourse, openRow,
  };
}
