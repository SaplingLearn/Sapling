"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { addGraphNode, deleteGraphNode, getSessions, type Session } from "@/lib/api";
import { learnHrefForNode, type GraphNode } from "@/lib/data";
import { buildQuizHref } from "@/lib/quiz/source";
import { listAttempts } from "@/lib/quiz/api";
import type { AttemptSummary, SourceKind } from "@/lib/quiz/types";
import { fetchQuizV2History } from "@/lib/quizV2/api";
import { QUIZ_V2_HISTORY_LIMIT } from "@/lib/quizV2/history";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import { useConfirm } from "@/lib/useConfirm";
import { useToast } from "../../ToastProvider";
import { ATTEMPT_HISTORY_LIMIT, SESSION_HISTORY_LIMIT, recentQuizzesFor } from "./conceptModel";

/** Quiz history and tutor sessions for the concept cards, held by the page
 *  that shows them (not by a card, which remounts per concept): fetched
 *  LAZILY the first time a card opens (a student who only pans the graph
 *  never pays for it), once per user, and the quiz history refreshed when a
 *  quiz submit announces itself.
 *
 *  The quiz history is two reads, one per quiz: the older quiz's attempts
 *  (the Tutor's quizzes still make them) and quiz v2's finished sessions (the
 *  Quiz page's). Each settles on its own, so one failing leaves the other's
 *  rows on the card. */
export function useConceptHistory(userId: string | null | undefined) {
  // `null` = not fetched yet (the block says "Loading…", never the lie "No
  // quizzes yet"); the ref records which user the cached page belongs to.
  const [attempts, setAttempts] = React.useState<AttemptSummary[] | null>(null);
  const [quizSessions, setQuizSessions] = React.useState<QuizV2HistoryRow[] | null>(null);
  const [sessions, setSessions] = React.useState<Session[]>([]);
  const fetchedFor = React.useRef<string | null>(null);

  const loadAttempts = React.useCallback(async () => {
    if (!userId) return;
    try {
      const page = await listAttempts(userId, { limit: ATTEMPT_HISTORY_LIMIT });
      setAttempts(page.attempts || []);
    } catch (err) {
      // History is decoration on a card that already works; a failed read
      // must never blank it. Keep whatever we hold, and settle `null` to `[]`
      // so the block stops claiming it is still loading.
      console.error("concept attempt history load failed", err);
      setAttempts((prev) => prev ?? []);
    }
  }, [userId]);

  const loadQuizSessions = React.useCallback(async () => {
    if (!userId) return;
    try {
      const page = await fetchQuizV2History(userId, { limit: QUIZ_V2_HISTORY_LIMIT });
      setQuizSessions(page.sessions || []);
    } catch (err) {
      // As above: keep what we hold, and stop saying "Loading…".
      console.error("concept quiz v2 history load failed", err);
      setQuizSessions((prev) => prev ?? []);
    }
  }, [userId]);

  const ensure = React.useCallback(() => {
    if (!userId || fetchedFor.current === userId) return;
    fetchedFor.current = userId;
    setAttempts(null);
    setQuizSessions(null);
    loadAttempts();
    loadQuizSessions();
    getSessions(userId, SESSION_HISTORY_LIMIT)
      .then((res) => setSessions(res.sessions || []))
      .catch(() => setSessions([]));
  }, [userId, loadAttempts, loadQuizSessions]);

  // A quiz submit announces itself (`lib/quiz/useQuizSession.ts`), the one
  // moment the history goes stale on screen. Only refresh a page already
  // held; `ensure` owns the first fetch.
  React.useEffect(() => {
    const onGraphChanged = () => {
      if (!fetchedFor.current) return;
      loadAttempts();
      loadQuizSessions();
    };
    window.addEventListener("sapling:graph-changed", onGraphChanged);
    return () => window.removeEventListener("sapling:graph-changed", onGraphChanged);
  }, [loadAttempts, loadQuizSessions]);

  return { attempts, quizSessions, sessions, ensure };
}

export type ConceptHistory = ReturnType<typeof useConceptHistory>;

/**
 * Everything a concept card does besides drawing itself: its slice of the
 * page's history (`useConceptHistory`, asked for once a card opens, a
 * course's too, for its sessions), and Learn this, Quick quiz and Delete. A
 * quiz comes back to the host (`returnPath`), on the concept it was about.
 */
export function useConceptActions({
  userId, selected, setSelected, reload, source, returnPath, history, navigate,
}: {
  userId: string | null | undefined;
  selected: GraphNode | null;
  setSelected: (n: GraphNode | null) => void;
  /** Re-read the graph after a delete. */
  reload: () => Promise<unknown> | void;
  /** The quiz's `from`, which names the way back on its exits. */
  source: SourceKind;
  /** The host's path, focused on a concept (or not, for a course quiz). */
  returnPath: (conceptId?: string) => string;
  history: ConceptHistory;
  /** Where a study action goes instead of the router (the landing page's
   *  recording of the dashboard, which plays its own screens). */
  navigate?: (href: string) => void;
}) {
  const router = useRouter();
  const go = navigate ?? ((href: string) => router.push(href));
  const toast = useToast();
  const { attempts, quizSessions, sessions: allSessions, ensure } = history;

  React.useEffect(() => {
    if (selected) ensure();
  }, [selected, ensure]);

  const sessionsForSelected = React.useMemo(() => {
    if (!selected) return [];
    const name = selected.name.toLowerCase();
    return allSessions.filter((s) => (s.topic || "").toLowerCase() === name);
  }, [selected, allSessions]);
  // `null` until BOTH quiz reads have settled: a card that listed one quiz's
  // rows and then grew the other's would reorder under the student.
  const recentQuizzes = React.useMemo(
    () => (attempts === null || quizSessions === null ? null : recentQuizzesFor(attempts, quizSessions, selected)),
    [attempts, quizSessions, selected],
  );

  const onLearn = (n: GraphNode) => go(learnHrefForNode(n));

  // Quick quiz (#537 §6): a concept is addressed by ID (a name is only unique
  // within a course), and the link carries where it came from, so every quiz
  // exit comes back to this concept's open card. A course root has no single
  // topic, but the quiz home takes an abstract `course` and proposes within
  // it; the root carries that id (`subject_root__{course_id}` with `course_id`
  // set), unpicked from the id only as a fallback.
  const onQuiz = (n: GraphNode) => {
    if (n.is_subject_root) {
      const courseId = n.course_id || n.id.replace(/^subject_root__/, "");
      go(buildQuizHref({ course: courseId }, { kind: source, returnTo: returnPath() }));
      return;
    }
    go(buildQuizHref({ concept: n.id }, { kind: source, returnTo: returnPath(n.id), conceptId: n.id }));
  };

  const onOpenSession = (id: string) => go(`/learn?resume=${encodeURIComponent(id)}`);

  const del = useConfirm(async () => {
    if (!userId || !selected) return;
    try {
      await deleteGraphNode(userId, selected.id);
      toast.success(`Deleted "${selected.name}".`);
      setSelected(null);
      await reload();
    } catch (err: unknown) {
      toast.error(`Delete failed: ${String((err as Error)?.message || err)}`);
    }
  });

  return { recentQuizzes, sessionsForSelected, onLearn, onQuiz, onOpenSession, go, del };
}

/**
 * Manual add-concept (#330): create-or-merge server-side (the backend dedups
 * case/whitespace-insensitively), then reload so the canonical row and its
 * anchor edge render from DB truth. Only offered with a course picked: "all"
 * gives no course to attribute the new node to. The selected node anchors
 * the edge when it belongs to that course; otherwise the course root does,
 * server-side.
 */
export function useAddConcept({
  userId, courseId, selected, reload,
}: {
  userId: string | null | undefined;
  courseId: string | null;
  selected: GraphNode | null;
  reload: () => Promise<unknown> | void;
}) {
  const toast = useToast();
  const [adding, setAdding] = React.useState(false);
  const [name, setName] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const cancel = () => {
    setAdding(false);
    setName("");
  };
  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || !courseId || !userId || saving) return;
    setSaving(true);
    try {
      const res = await addGraphNode(userId, {
        concept_name: trimmed,
        course_id: courseId,
        anchor_node_id: selected && selected.course_id === courseId ? selected.id : undefined,
      });
      toast.success(res.already_existed ? `Merged into your existing “${trimmed}” node.` : `Added “${trimmed}”.`);
      cancel();
      await reload();
    } catch {
      toast.error("Couldn't add the concept.");
    } finally {
      setSaving(false);
    }
  };
  return { adding, name, saving, setName, open: () => setAdding(true), cancel, submit };
}
