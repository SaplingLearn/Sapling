"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { TopBar } from "../TopBar";
import { Icon } from "../Icon";
import { CustomSelect } from "../CustomSelect";
import { ChatPanel, tutorStepLabel, type ChatMsg } from "../chat/ChatPanel";
import { FullHeightScreen } from "../FullHeightScreen";
import { SessionSummary } from "../chat/SessionSummary";
import { SharedContextToggle, useSharedContext } from "../chat/SharedContextToggle";
import { ModelToggle, useModelPref, type ModelPref } from "../chat/ModelToggle";
import { SearchField, Toggle } from "@/components/ui";
import { DisclaimerModal } from "../DisclaimerModal";
import { useCrisisSupport } from "../safety/CrisisSupportCard";
import { crisisSupportIn, crisisSupportInError, takeNoteCardShown, type WithCrisisSupport } from "@/lib/crisisSupport";
import { AIDisclaimerChip } from "../chat/AIDisclaimerChip";
import { KnowledgeGraph } from "../graph/KnowledgeGraph";
import { useToast } from "../ToastProvider";
import { useConfirm } from "@/lib/useConfirm";
import { useIsMobile } from "@/lib/useIsMobile";
import { useActiveSemester, courseInTerm } from "@/lib/useActiveSemester";
import { useUser } from "@/context/UserContext";
import { LoopLearn } from "../learn/LoopLearn";
import { useLoopStatus } from "../learn/useLoopStatus";
import { readResumeParam } from "../learn/resumeParam";
import {
  startSession,
  startSessionStream,
  sendChat,
  streamChat,
  getSessions,
  resumeSession,
  deleteSession,
  renameSession,
  endSession,
  switchMode,
  learnAction,
  getCourses,
  getGraph,
  addGraphNode,
  deleteGraphNode,
  describeConcept,
  shouldFallBackToJson,
  newTurnId,
  type Session,
  type SessionSummaryData,
  type EnrolledCourse,
  type ChatResult,
  type GraphDelta,
} from "@/lib/api";
import { dropOptimisticConcept, reconcileNodes, retargetEdges } from "@/lib/graphOptimistic";
import { humanizeError, isNotFound, readableError } from "@/lib/errorMessage";
import { forgetEndedSession, noteLearningSession, rememberEndedSession, useFeedbackHold } from "@/lib/feedbackPacing";
import type { GraphNode as ApiNode, GraphEdge as ApiEdge } from "@/lib/types";
import { apiToGraphNode, type GraphNode, type GraphEdge } from "@/lib/data";
import { focusCardDescription, focusCardTitle, sessionSubtitle } from "./learn/view";
import { resumedTranscript, type MarkdownProfile } from "./learn/resumedTranscript";
import { answeredByTheLoop, isSessionEndedError, pauseCopyOr, removeInterruptedTurn } from "./learn/turns";
import { useMotionPresets } from "@/lib/motion";
import styles from "./Learn.module.css";

function apiToGraphEdge(e: ApiEdge): GraphEdge {
  return {
    source: e.source as string,
    target: e.target as string,
    strength: e.strength,
    relationship_type: e.relationship_type,
  };
}

type Mode = "socratic" | "expository" | "teachback";

const MODES: { id: Mode; name: string; tip: string }[] = [
  { id: "socratic", name: "Socratic", tip: "Asks guiding questions" },
  { id: "expository", name: "Expository", tip: "Explains directly" },
  { id: "teachback", name: "Teach-back", tip: "You teach, AI listens" },
];

const VALID_MODES: Mode[] = ["socratic", "expository", "teachback"];
const RAIL_OPEN_KEY = "sapling_learn_rail_open";
const RAIL_WIDTH = 400;
// The knowledge graph's drawing height inside the rail (px; a canvas size).
const RAIL_GRAPH_HEIGHT = 280;
// How long a session row's Delete stays armed for its confirming second click.
const DELETE_CONFIRM_MS = 3000;
// A second click on the same map node within this window switches to it.
const DOUBLE_CLICK_MS = 350;
// The longest session name a rename accepts.
const SESSION_NAME_MAX = 120;
// How many concepts the rail's "In this branch" and "Elsewhere" lists show,
// and how many the topic picker lists before its search narrows them.
const BRANCH_ITEM_LIMIT = 6;
const ELSEWHERE_ITEM_LIMIT = 4;
const TOPIC_PICKER_LIMIT = 80;

// Mastery-tier vocabulary for the knowledge-map rail. Each tier's class sets
// --tier-color from the shared --state-* tokens (same palette as
// Tree/Dashboard; Learn.module.css); labels follow the map's student-facing
// wording. Note: the graph itself colors nodes by course, not tier — these
// swatches document the branch list + focus badge.
const TIER_META: Record<GraphNode["mastery_tier"], { label: string; tone: string }> = {
  mastered: { label: "Mastered", tone: styles.tierMastered },
  learning: { label: "In progress", tone: styles.tierLearning },
  struggling: { label: "Needs work", tone: styles.tierStruggling },
  unexplored: { label: "Not started", tone: styles.tierUnexplored },
};
const TIER_ORDER: GraphNode["mastery_tier"][] = ["mastered", "learning", "struggling", "unexplored"];

// Joins the class names that apply; a falsy entry is skipped.
function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

// False on first render; true once `value` has changed since. Lets an element
// animate a change (a new focus, a new tier) without animating the page's
// first paint. The derived-state-during-render pattern React documents.
function useHasChanged<T>(value: T): boolean {
  const [first] = useState(value);
  const [changed, setChanged] = useState(false);
  if (!changed && !Object.is(first, value)) setChanged(true);
  return changed;
}

// The display name of a tutor mode ("Socratic"); an unknown id shows as-is.
function modeLabel(mode: Mode): string {
  return MODES.find(m => m.id === mode)?.name ?? mode;
}

function normalizeMode(input: string | null): Mode {
  if (!input) return "socratic";
  return (VALID_MODES as string[]).includes(input) ? (input as Mode) : "socratic";
}

// Mirrors backend/learning/bkt.py::tier_for (learning/params.py BKT_PROFICIENT /
// BAND_NOVICE_MAX / TIER_UNEXPLORED_MAX, PKG-14b) so a streamed delta classifies
// mastery the same way a full graph refetch would. Pinned by
// backend/tests/test_mastery_tier_unification.py.
function tierForScore(score: number): GraphNode["mastery_tier"] {
  if (score >= 0.95) return "mastered";
  if (score >= 0.3) return "learning";
  if (score >= 0.1) return "struggling";
  return "unexplored";
}

const normalizeConceptName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

// Shared, defensive identity extraction for a single raw graph_update node
// entry: matched by `id`/`node_id` when present (future-proofing against a
// payload shape change), otherwise by normalized concept name. Used by both
// `mergeGraphDelta` and `deltaPlaceholderEdges` so their notions of "is this
// concept already known" can't drift apart.
function rawNodeIdentity(raw: Record<string, unknown>): { id?: string; name?: string } {
  const id = typeof raw.id === "string" ? raw.id : typeof raw.node_id === "string" ? raw.node_id : undefined;
  const name = typeof raw.concept_name === "string" ? raw.concept_name : typeof raw.name === "string" ? raw.name : undefined;
  return { id, name };
}

// Upsert a streamed `graph_update` event into `graphNodes` so the knowledge-map
// rail's "In this branch" / "Elsewhere in course" panels recompute through
// their existing useMemo — no refetch, no extra HTTP round-trip (#74).
//
// NOTE on the real payload shape: `delta.nodes` is NOT the flat
// {id, name, course_id, mastery_score, mastery_tier}[] the streaming-design
// spec sketches. It's a dict keyed by which graph tool wrote
// (backend/agents/tools/graph.py via services/chat_stream.py
// merge_graph_updates): `new_nodes` entries are {concept_name,
// initial_mastery} (PKG-14b: the tutor's mastery-write tool is gone, so no
// other key is produced). They carry no `id` and no absolute post-update
// score. `delta.mastery_changes` ({concept, before, after}) IS authoritative
// for an existing node's new score, so it drives merges for updates; `nodes` entries are read defensively via
// `rawNodeIdentity` — and any fields we don't recognize are ignored rather
// than crashing.
//
// Pure function of its arguments only — no component state is read. It does
// NOT compute placeholder edges; see `deltaPlaceholderEdges` below, which
// `applyGraphDelta` runs as a second, independent, idempotent update instead
// of threading a value out of this one. Exported for Learn.graph.test.ts.
export function mergeGraphDelta(
  prev: GraphNode[],
  delta: GraphDelta,
  fallbackCourseId: string,
): GraphNode[] {
  const rawNodes = Object.values(delta.nodes ?? {}).flat() as Array<Record<string, unknown>>;
  const rawMasteryChanges = delta.mastery_changes ?? [];
  if (!rawNodes.length && !rawMasteryChanges.length) return prev;

  const byId = new Map(prev.map(n => [n.id, n] as const));
  const byName = new Map(prev.map(n => [normalizeConceptName(n.name), n] as const));

  const upsert = (existing: GraphNode | undefined, name: string, patch: Partial<GraphNode>) => {
    if (existing) {
      const merged: GraphNode = { ...existing, ...patch };
      byId.set(existing.id, merged);
      byName.set(normalizeConceptName(existing.name), merged);
      return;
    }
    // Unknown concept: insert a placeholder so it's visible immediately; a
    // later full graph refetch (session end / next visit) reconciles the
    // real id. The raw payload carries no course_id, so anchor it to the
    // session's active course when there is one. Mirrors `addConcept`
    // (~:892): resolve color + subject from the course's subject-root node
    // instead of a hardcoded `var(--…)` (a CSS custom property can't be
    // shaded per node — see `shadeFor` in lib/graph/nodeStyle.ts). The
    // root-anchoring edge is added separately by `deltaPlaceholderEdges`,
    // not here.
    const id = `stream-${normalizeConceptName(name)}`;
    const already = byId.get(id);
    const courseId = (typeof patch.course_id === "string" ? patch.course_id : undefined) ?? fallbackCourseId;
    const root = prev.find(n => n.is_subject_root && n.course_id === courseId);
    const placeholder: GraphNode = already
      ? { ...already, ...patch }
      : {
          id,
          name,
          subject: root?.subject ?? "",
          color: root?.color ?? "var(--c-sage)",
          mastery_tier: "unexplored",
          mastery_score: 0,
          course_id: courseId,
          ...patch,
        };
    byId.set(id, placeholder);
    byName.set(normalizeConceptName(name), placeholder);
  };

  for (const raw of rawNodes) {
    const { id, name } = rawNodeIdentity(raw);
    if (!id && !name) continue;
    const existing = id ? byId.get(id) : byName.get(normalizeConceptName(name as string));
    const patch: Partial<GraphNode> = {};
    const score = typeof raw.mastery_score === "number"
      ? raw.mastery_score
      : (!existing && typeof raw.initial_mastery === "number") ? raw.initial_mastery : undefined;
    if (score !== undefined) {
      patch.mastery_score = score;
      patch.mastery_tier = tierForScore(score);
    }
    if (typeof raw.mastery_tier === "string") patch.mastery_tier = raw.mastery_tier as GraphNode["mastery_tier"];
    if (typeof raw.course_id === "string") patch.course_id = raw.course_id;
    upsert(existing, name ?? (id as string), patch);
  }

  for (const mc of rawMasteryChanges) {
    const existing = byName.get(normalizeConceptName(mc.concept));
    if (!existing) continue; // bare mastery_changes entries carry no id/course to synthesize a new node from
    upsert(existing, mc.concept, { mastery_score: mc.after, mastery_tier: tierForScore(mc.after) });
  }

  return Array.from(byId.values());
}

function edgeKey(e: GraphEdge): string {
  return `${e.source}\u0000${e.target}`;
}

// The root→placeholder edges a streamed `graph_update` implies, computed
// against `nodes` — the caller's current `graphNodes` snapshot — rather than
// against `mergeGraphDelta`'s `prev`: the two run as independent updates
// (see `applyGraphDelta`), so this can't reach into the other's in-flight
// result, and doesn't need to. A concept only gets a synthetic edge when it
// has no existing id/name match in `nodes`, mirroring `mergeGraphDelta`'s
// "unknown concept" branch; an already-known concept is updated in place by
// `mergeGraphDelta` and never gets a new edge here. Pure and side-effect
// free. Exported for Learn.graph.test.ts.
export function deltaPlaceholderEdges(
  nodes: GraphNode[],
  delta: GraphDelta,
  fallbackCourseId: string,
): GraphEdge[] {
  const rawNodes = Object.values(delta.nodes ?? {}).flat() as Array<Record<string, unknown>>;
  if (!rawNodes.length) return [];

  const byId = new Map(nodes.map(n => [n.id, n] as const));
  const byName = new Map(nodes.map(n => [normalizeConceptName(n.name), n] as const));
  const edges: GraphEdge[] = [];

  for (const raw of rawNodes) {
    const { id, name } = rawNodeIdentity(raw);
    if (!id && !name) continue;
    const existing = id ? byId.get(id) : byName.get(normalizeConceptName(name as string));
    if (existing) continue;

    const courseId = (typeof raw.course_id === "string" ? raw.course_id : undefined) ?? fallbackCourseId;
    const root = nodes.find(n => n.is_subject_root && n.course_id === courseId);
    if (!root) continue;

    const label = (name ?? id) as string;
    edges.push({ source: root.id, target: `stream-${normalizeConceptName(label)}`, strength: 0.4 });
  }
  return edges;
}

// Idempotent edge append: dedupes `additions` against `prev` AND against
// each other by source+target, so calling this twice with identical inputs —
// React 18 Strict Mode's dev double-invocation of a setState updater, or the
// same `graph_update` replayed — leaves `prev` unchanged the second time.
// Never mutates `prev`. Exported for Learn.graph.test.ts.
export function mergeGraphEdges(prev: GraphEdge[], additions: GraphEdge[]): GraphEdge[] {
  if (!additions.length) return prev;
  const seen = new Set(prev.map(edgeKey));
  const next: GraphEdge[] = [];
  for (const e of additions) {
    const key = edgeKey(e);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(e);
  }
  return next.length ? [...prev, ...next] : prev;
}

// Course resolution for a rail-focused node: prefer the node's own course,
// fall back to the course picker's selection, else null. Used both for the
// rail's focus card (`cardCourseId` in LearnInner) and, via that same value,
// for the streamed-placeholder course fallback in `applyGraphDelta` — so a
// streamed node lands in the same course bucket a manually-added one would
// (Finding B). Exported for Learn.graph.test.ts.
export function resolveCardCourseId(
  topicNode: GraphNode | undefined,
  selectedCourseId: string,
): string | null {
  return topicNode?.course_id || selectedCourseId || null;
}

// The actual call-site assembly `applyGraphDelta` (LearnInner, below) runs on
// every streamed `graph_update`. Extracted to a standalone, exported function
// — rather than left inline in the `useCallback` body — specifically so
// Learn.applyGraphDelta.test.ts can invoke the REAL assembly with fake
// `setGraphNodes`/`setGraphEdges` and prove the shape below is what actually
// runs, instead of testing a hand-written mirror of it (fix pass 2's gap).
//
// `edges` MUST be computed before either setter is called: it is a plain,
// eager read of `graphNodesSnapshot` (the caller's current `graphNodes`), not
// a value threaded out of the `setGraphNodes` updater. That distinction is
// the entire fix — see the big comment on `applyGraphDelta` for why reading
// a value out of a functional updater immediately after calling it is
// unsound (React never runs it synchronously at the call site).
// `setGraphNodes`/`setGraphEdges` are typed to only the functional-updater
// overload because that's the only form this call site ever uses.
export function applyGraphDeltaAssembly(
  delta: GraphDelta,
  courseId: string,
  graphNodesSnapshot: GraphNode[],
  setGraphNodes: (updater: (prev: GraphNode[]) => GraphNode[]) => void,
  setGraphEdges: (updater: (prev: GraphEdge[]) => GraphEdge[]) => void,
): void {
  const edges = deltaPlaceholderEdges(graphNodesSnapshot, delta, courseId);
  setGraphNodes(prev => mergeGraphDelta(prev, delta, courseId));
  setGraphEdges(prev => mergeGraphEdges(prev, edges));
}

// #164: ?resume=<id> (and the legacy ?session=<id>). Moved to
// components/learn/resumeParam.ts so LoopLearn reads the same deep link
// without importing this screen (PKG-13); re-exported for its callers.
export { readResumeParam };

// The ADR 0020 Retry's bubble surgery, the ended-session 409 (#761/#762) and
// an answer only the learning loop gives (#866 K49): ./learn/turns.ts.

export function Learn() {
  const { userId, userReady } = useUser();
  // Learning loop (PKG-13; post-launch PKG-14b, spec §11.2): one GET decides the
  // tree — the loop status probe is the only input (never learning_loop_beta; the
  // server gate decides, spec §7). null → the loading fallback; true → the loop;
  // false (the kill switch: {active: false} / the gate's 404) → legacy; any other
  // failure → a retry state, NEVER the legacy tree (the backend delegates the
  // legacy calls to the loop, so failing open would give a hybrid).
  // #866 K49: the legacy tree asks for `recheck` when an answer can only be the loop's.
  const { status: loop, retry, recheck } = useLoopStatus(userId, userReady);
  if (loop === null) return <div className={styles.statusMessage}>Loading…</div>;
  if (loop === "error") {
    return (
      <div data-testid="loop-status-error" role="alert" className={cx(styles.statusMessage, "fade-in")}>
        <p className={styles.statusMessageText}>Couldn&apos;t reach the tutor. Try again.</p>
        <button type="button" className="btn btn--primary" data-testid="loop-status-retry" onClick={retry}>
          Try again
        </button>
      </div>
    );
  }
  if (loop) {
    return (
      <Suspense fallback={<div className={styles.statusMessage}>Loading…</div>}>
        <LoopLearn />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<div className={styles.statusMessage}>Loading…</div>}>
      <LearnInner onLoopAnswer={recheck} />
    </Suspense>
  );
}

type LearnConcept = { id: string; name: string; course_id: string | null; course_code: string | null; term: string | null; terms: string[] | null };
type SearchParams = ReturnType<typeof useSearchParams>;
type Router = ReturnType<typeof useRouter>;
type Toast = ReturnType<typeof useToast>;

function LearnInner({ onLoopAnswer }: { onLoopAnswer: () => void }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { userId, userReady } = useUser();
  const [activeSemester, , semesterHydrated] = useActiveSemester();
  const toast = useToast();
  const isMobile = useIsMobile();

  const [sharedCtx, setSharedCtx] = useSharedContext();
  const [modelPref, setModelPref] = useModelPref();

  const prefs = useLearnPrefs(searchParams);
  const { mode, setMode, topic, topicDraft, setTopicDraft, selectedCourseId, setSelectedCourseId } = prefs;
  const data = useLearnData({ searchParams, userId, userReady, semesterHydrated, activeSemester, toast, topic, selectedCourseId });
  const { recentSessions, courses, concepts, graphNodes, graphEdges, setFocusedNodeId, lastNodeClickRef, activeFocusId, topicNode, cardCourseId } = data;
  const [mobileTab, setMobileTab] = useState<"chat" | "graph">("chat");
  useModeUrlSync(router, searchParams, mode);
  const rail = useRailCollapse(isMobile);
  const session = useTutorSession({
    router, searchParams, userId, userReady, toast, prefs, sharedCtx, modelPref,
    applyGraphDelta: data.applyGraphDelta, setFocusedNodeId, onLoopAnswer,
  });
  const { sessionId, starting, summary, beginSession, handleResume } = session;

  // Scope the course picker to the active semester (falls back to all
  // courses when no semester is selected). The suggest/highlight logic that
  // sat next to this pre-revamp now lives up top with the rail-focus state.
  const scopedCourses = useMemo(
    () => (activeSemester ? courses.filter(c => courseInTerm(c, activeSemester)) : courses),
    [courses, activeSemester],
  );

  // Jump the chat to `name`: resume an existing session on that concept if one
  // exists, otherwise start a fresh one. Both paths clear the map focus so the
  // rail follows the now-active session.
  const switchToConcept = (name: string) => {
    const existing = recentSessions.find(
      s => s.topic.trim().toLowerCase() === name.trim().toLowerCase(),
    );
    if (existing) {
      setFocusedNodeId(null);
      handleResume(existing);
    } else {
      beginSession(name);
    }
  };

  // Single click focuses a concept in the rail (chat untouched); a second click
  // on the same node within 350ms switches the session to it.
  const handleNodeClick = (n: GraphNode) => {
    if (n.is_subject_root) return;
    const now = Date.now();
    const last = lastNodeClickRef.current;
    lastNodeClickRef.current = { id: n.id, t: now };
    if (last && last.id === n.id && now - last.t < DOUBLE_CLICK_MS) {
      switchToConcept(n.name);
    } else {
      setFocusedNodeId(n.id);
    }
  };

  const model = useRailModel({ userId, graphNodes, graphEdges, topicNode, cardCourseId, courses, topic, recentSessions });
  const editing = useConceptEditing({
    userId, toast, graphNodes, graphEdges,
    setGraphNodes: data.setGraphNodes, setGraphEdges: data.setGraphEdges, setFocusedNodeId,
    cardCourseId, cardCourse: model.cardCourse, focusConcept: model.focusConcept,
  });

  // ────────── Entry screen (no active session) ──────────
  // Deep-link resume in flight (#164): a quiet loading state instead of
  // flashing the "Start a session" picker the deep link is about to leave.
  if (session.resuming && !sessionId) {
    return (
      <FullHeightScreen>
        <DisclaimerModal />
        <div data-testid="tutor-resume-loading" className={styles.statusMessage}>
          Loading…
        </div>
      </FullHeightScreen>
    );
  }

  if (!sessionId && !starting) {
    return (
      <FullHeightScreen className="fade-in">
        <DisclaimerModal />
        {session.crisisDialog}
        <TopBar
          title="Start a session"
          subtitle="Pick a topic. Sapling will adapt to your chosen mode."
          actions={<AIDisclaimerChip />}
        />
        <div className={cx(styles.entryGrid, isMobile && styles.entryGridStacked)}>
          <EntryStartCard
            selectedCourseId={selectedCourseId}
            setSelectedCourseId={setSelectedCourseId}
            scopedCourses={scopedCourses}
            topicDraft={topicDraft}
            setTopicDraft={setTopicDraft}
            onStart={session.handleStart}
            concepts={concepts}
            courses={courses}
            activeSemester={activeSemester}
            mode={mode}
            setMode={setMode}
            sharedCtx={sharedCtx}
            setSharedCtx={setSharedCtx}
            userId={userId}
          />
          <RecentSessionsCard
            recentSessions={recentSessions}
            onResume={handleResume}
            onDelete={data.handleDeleteSession}
            onRename={data.handleRenameSession}
          />
        </div>
      </FullHeightScreen>
    );
  }

  // ────────── Active session ──────────
  return (
    <FullHeightScreen>
      <DisclaimerModal />
      {session.crisisDialog}

      {isMobile && (
        <div className={styles.mobileTabs}>
          {(["chat", "graph"] as const).map(t => (
            <button
              key={t}
              onClick={() => setMobileTab(t)}
              aria-pressed={mobileTab === t}
              className={styles.mobileTab}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {/* Arriving from the picker or a resume's loading state: the short fade
          the entry screen uses (the class lands on a reused element, so the
          animation starts on the switch, not on every render). */}
      <div className={cx(styles.sessionBody, "fade-in")}>
        {(!isMobile || mobileTab === "chat") && (
          <ChatColumn
            session={session}
            topic={topic}
            mode={mode}
            courseCode={model.cardCourse?.course_code}
            sharedCtx={sharedCtx}
            setSharedCtx={setSharedCtx}
            modelPref={modelPref}
            setModelPref={setModelPref}
          />
        )}

        {(!isMobile || mobileTab === "graph") && (
          <KnowledgeMapRail
            isMobile={isMobile}
            railW={rail.railW}
            railDragging={rail.railDragging}
            topic={topic}
            model={model}
            editing={editing}
            activeFocusId={activeFocusId}
            cardCourseId={cardCourseId}
            onNodeClick={handleNodeClick}
            onFocus={setFocusedNodeId}
            onSwitch={switchToConcept}
          />
        )}

        {!isMobile && <RailToggleTab rail={rail} />}
      </div>

      {summary && (
        <SessionSummary
          summary={summary}
          onClose={session.closeSummary}
        />
      )}
    </FullHeightScreen>
  );
}

// The entry screen's route-seeded choices: ?topic=, ?mode=, ?course=, and
// ?note= (Send to tutor's note, whose title is the seeded topic).
function useLearnPrefs(searchParams: SearchParams) {
  const initialTopic = searchParams.get("topic") ?? "";
  const initialMode = normalizeMode(searchParams.get("mode"));
  const initialCourseId = searchParams.get("course") ?? "";

  const [mode, setMode] = useState<Mode>(initialMode);
  const [topic, setTopic] = useState<string>(initialTopic);
  const [topicDraft, setTopicDraft] = useState<string>(initialTopic);
  const [selectedCourseId, setSelectedCourseId] = useState<string | "">(initialCourseId);
  // docs/safety/crisis-support.md: a start on the note's title UNCHANGED names
  // the note, so the backend screens it as stored material (the card beside
  // the session); any other topic is what the student typed.
  const [fromNote] = useState<{ id: string; topic: string } | null>(() => {
    const id = searchParams.get("note");
    return id && initialTopic.trim() ? { id, topic: initialTopic.trim() } : null;
  });
  return { mode, setMode, topic, setTopic, topicDraft, setTopicDraft, selectedCourseId, setSelectedCourseId, fromNote };
}

type LearnPrefs = ReturnType<typeof useLearnPrefs>;

// Recent sessions, enrolled courses and the knowledge graph — with the rail's
// focus state, which the streamed graph_update handler's course resolution
// depends on.
function useLearnData({ searchParams, userId, userReady, semesterHydrated, activeSemester, toast, topic, selectedCourseId }: {
  searchParams: SearchParams;
  userId: string;
  userReady: boolean;
  semesterHydrated: boolean;
  activeSemester: string;
  toast: Toast;
  topic: string;
  selectedCourseId: string;
}) {
  const [recentSessions, setRecentSessions] = useState<Session[]>([]);
  const [courses, setCourses] = useState<EnrolledCourse[]>([]);
  const [concepts, setConcepts] = useState<LearnConcept[]>([]);
  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>([]);

  // The rail's focused node — independent of the active session's topic, so
  // clicking around the map explores without touching the chat. Null means
  // the focus follows the current session topic. `lastNodeClickRef` powers
  // the double-click-to-switch shortcut. Declared here — ahead of the rest
  // of the rail state below — because `applyGraphDelta`'s course resolution
  // needs `cardCourseId`, which is derived from it.
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const lastNodeClickRef = useRef<{ id: string; t: number } | null>(null);

  const suggestParam = searchParams.get("suggest");
  const highlightId = useMemo(() => {
    // Pre-revamp Learn honored ?suggest=<concept> from the Dashboard
    // "Learn next" suggestion; restore that here, falling back to the
    // current topic if no suggestion is active.
    const suggestMatch = suggestParam
      ? graphNodes.find(n => n.name.toLowerCase() === suggestParam.trim().toLowerCase())
      : null;
    if (suggestMatch) return suggestMatch.id;
    return graphNodes.find(n => n.name.toLowerCase() === topic.trim().toLowerCase())?.id;
  }, [suggestParam, graphNodes, topic]);

  // The rail focus: an explicitly-clicked node when present, otherwise the
  // node for the active session topic. Drives the graph highlight, focus
  // card, "In this branch", and "Elsewhere".
  const activeFocusId = focusedNodeId ?? highlightId;
  const topicNode = useMemo(
    () => graphNodes.find(n => n.id === activeFocusId),
    [graphNodes, activeFocusId],
  );

  // Course resolution shared by the rail's focus card, `addConcept` (~:892
  // below), and the streamed-placeholder fallback right below: prefer the
  // focused concept's own course, fall back to the course picker. Extracted
  // to a top-level function (rather than an inline expression) so it's
  // directly testable — see Learn.graph.test.ts.
  const cardCourseId = resolveCardCourseId(topicNode, selectedCourseId);

  // Streamed graph_update handler (#74) — see mergeGraphDelta above for why
  // the match key falls back to concept name. The course fallback is
  // `cardCourseId`, the same resolution `addConcept` uses for a manually-
  // added node, so a streamed placeholder lands in the same course bucket;
  // when nothing resolves at all it falls back to `selectedCourseId`, same
  // as before.
  //
  // The actual assembly lives in `applyGraphDeltaAssembly` (top-level,
  // exported, above) — nodes and edges are two independent, idempotent
  // functional updates there, NOT one updater's result threaded into the
  // other. `setGraphNodes`'s updater runs against the true, always-current
  // `prev`. `setGraphEdges`'s updater applies edges computed eagerly against
  // the render-scope `graphNodes` snapshot passed in here — safe because
  // subject-root nodes never change mid-stream, and any staleness in the "is
  // this concept already known" check only produces a redundant candidate,
  // which `mergeGraphEdges` dedupes by source+target rather than an
  // incorrect edge. Both updaters are pure functions of their arguments, so
  // calling either twice with the same input — React 18 Strict Mode's dev
  // double-invocation, or the same delta arriving twice — produces the same
  // result. No timing assumption, nothing smuggled out.
  const applyGraphDelta = useCallback(
    (delta: GraphDelta) => {
      const courseId = cardCourseId ?? selectedCourseId;
      applyGraphDeltaAssembly(delta, courseId, graphNodes, setGraphNodes, setGraphEdges);
    },
    [cardCourseId, selectedCourseId, graphNodes],
  );

  // Tracks each session's last server-confirmed topic so back-to-back rename failures revert to the right value.
  const confirmedTopicsRef = useRef<Map<string, string>>(new Map());

  // Initial data load. Waits for the active-semester read from localStorage
  // before fetching, so returning users fetch scoped once instead of
  // unscoped-then-scoped; re-runs when the active semester changes.
  useEffect(() => {
    if (!userReady || !userId || !semesterHydrated) return;
    let cancelled = false;
    (async () => {
      try {
        const [sRes, cRes, gRes] = await Promise.all([
          getSessions(userId, 10).catch(() => ({ sessions: [] })),
          getCourses(userId).catch(() => ({ courses: [] })),
          getGraph(userId, activeSemester || undefined).catch(() => ({ nodes: [] as any[], edges: [] as any[], stats: {} })),
        ]);
        if (cancelled) return;
        const filteredSessions = (sRes.sessions ?? []).filter(s => s.message_count > 0);
        setRecentSessions(filteredSessions);
        confirmedTopicsRef.current = new Map(
          filteredSessions.map(s => [s.id, s.topic] as const),
        );
        setCourses(cRes.courses ?? []);
        const nodes = (gRes.nodes ?? []) as Array<{ id: string; concept_name?: string; name?: string; course_id?: string | null; is_subject_root?: boolean }>;
        const courseById = new Map((cRes.courses ?? []).map(c => [c.course_id, c]));
        setConcepts(
          nodes
            .filter(n => !n.is_subject_root)
            .map(n => ({
              id: n.id,
              name: n.concept_name || n.name || "Concept",
              course_id: n.course_id ?? null,
              course_code: n.course_id ? (courseById.get(n.course_id)?.course_code ?? null) : null,
              term: n.course_id ? (courseById.get(n.course_id)?.term ?? null) : null,
              terms: n.course_id ? (courseById.get(n.course_id)?.terms ?? null) : null,
            })),
        );
        const apiNodes = (gRes.nodes ?? []) as ApiNode[];
        const apiEdges = (gRes.edges ?? []) as ApiEdge[];
        setGraphNodes(apiNodes.map(n => apiToGraphNode(n, cRes.courses ?? [])));
        setGraphEdges(apiEdges.map(apiToGraphEdge));
      } catch (err) {
        console.error("learn bootstrap failed", err);
      }
    })();
    return () => { cancelled = true; };
  }, [userReady, userId, semesterHydrated, activeSemester]);

  const handleDeleteSession = async (s: Session) => {
    if (!userId) return;
    try {
      await deleteSession(s.id, userId);
      setRecentSessions(prev => prev.filter(p => p.id !== s.id));
      toast.success("Session deleted.");
    } catch (err) {
      toast.error(readableError(err, "Delete failed."));
    }
  };

  const handleRenameSession = useCallback(async (s: Session, newTopic: string) => {
    if (!userId) return;
    const trimmed = newTopic.trim();
    if (!trimmed || trimmed.length > SESSION_NAME_MAX || trimmed === s.topic) return;
    setRecentSessions(prev => prev.map(p => (p.id === s.id ? { ...p, topic: trimmed } : p)));
    try {
      await renameSession(s.id, userId, trimmed);
      confirmedTopicsRef.current.set(s.id, trimmed);
    } catch (err) {
      // Server is authoritative — resync from it instead of guessing a revert
      // target, which is otherwise racy when multiple renames overlap.
      const res = await getSessions(userId, 10).catch(() => null);
      if (res) {
        const filtered = (res.sessions ?? []).filter(x => x.message_count > 0);
        setRecentSessions(filtered);
        confirmedTopicsRef.current = new Map(filtered.map(x => [x.id, x.topic] as const));
      }
      toast.error(readableError(err, "Rename failed."));
    }
  }, [userId, toast]);

  return {
    recentSessions, courses, concepts, graphNodes, setGraphNodes, graphEdges, setGraphEdges,
    setFocusedNodeId, lastNodeClickRef, activeFocusId, topicNode, cardCourseId, applyGraphDelta,
    handleDeleteSession, handleRenameSession,
  };
}

// Sync URL params when mode changes (preserve other params). Compared
// against the mode this effect last WROTE, not the `searchParams` snapshot:
// `router.replace` lands after the render that reads the params, so a
// mode-switch rollback (`handleModeSwitch`) that ran before the forward
// write caught up used to see the old mode in the snapshot, skip, and leave
// the URL on the mode that just failed (#762).
function useModeUrlSync(router: Router, searchParams: SearchParams, mode: Mode) {
  const syncedModeRef = useRef<string | null>(searchParams.get("mode"));
  useEffect(() => {
    if (syncedModeRef.current === mode) return;
    syncedModeRef.current = mode;
    const params = new URLSearchParams(searchParams.toString());
    params.set("mode", mode);
    router.replace(`/learn?${params.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
}

// Collapsible knowledge-map rail (desktop only). `dragWidth` is non-null
// only mid-drag, when it drives the live width and the CSS transition is off.
function useRailCollapse(isMobile: boolean) {
  const [railOpen, setRailOpen] = useState(true);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const railDragRef = useRef<{ startX: number; startWidth: number; width: number; moved: boolean; pointerId: number } | null>(null);
  const [railHydrated, setRailHydrated] = useState(false);

  // Restore the rail's open/closed state on mount, then persist changes. The
  // `railHydrated` state flips true only after the stored value is applied, and
  // the persist effect is gated on it (and re-runs when it flips), so the
  // initial value can't be written back before hydration completes.
  useEffect(() => {
    try {
      const v = localStorage.getItem(RAIL_OPEN_KEY);
      // Moved verbatim out of LearnInner, where the React Compiler lint
      // bailed out before reaching it; the post-mount read is deliberate
      // (a lazy initializer would mismatch the server render).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v != null) setRailOpen(v === "1");
    } catch {}
    setRailHydrated(true);
  }, []);
  useEffect(() => {
    if (!railHydrated) return;
    try {
      localStorage.setItem(RAIL_OPEN_KEY, railOpen ? "1" : "0");
    } catch {}
  }, [railOpen, railHydrated]);

  // Edge-tab pointer handling: grab-drag moves the rail width live; a sub-4px
  // press is treated as a click (toggle). On release we snap open/closed at the
  // halfway point. The tab lives on the rail's left edge, so dragging right
  // (toward the screen edge) collapses it.
  const onRailTabPointerDown = (e: React.PointerEvent) => {
    if (isMobile) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const startWidth = railOpen ? RAIL_WIDTH : 0;
    railDragRef.current = { startX: e.clientX, startWidth, width: startWidth, moved: false, pointerId: e.pointerId };
    setDragWidth(startWidth);
  };
  const onRailTabPointerMove = (e: React.PointerEvent) => {
    const d = railDragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.startX;
    if (Math.abs(dx) > 4) d.moved = true;
    const next = Math.max(0, Math.min(RAIL_WIDTH, d.startWidth - dx));
    d.width = next;
    setDragWidth(next);
  };
  // Shared drag terminator. A cancellation (or an event from a stray pointer
  // that isn't the one that started the drag) clears state without toggling or
  // snapping the rail.
  const endRailDrag = (e: React.PointerEvent, cancelled: boolean) => {
    const d = railDragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    railDragRef.current = null;
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch {}
    setDragWidth(null);
    if (cancelled) return;
    if (!d.moved) { setRailOpen(o => !o); return; }
    setRailOpen(d.width >= RAIL_WIDTH / 2);
  };
  const onRailTabPointerUp = (e: React.PointerEvent) => endRailDrag(e, false);
  const onRailTabPointerCancel = (e: React.PointerEvent) => endRailDrag(e, true);
  const onRailTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setRailOpen(o => !o);
    }
  };

  const railDragging = dragWidth != null;
  const railW = railDragging ? (dragWidth as number) : railOpen ? RAIL_WIDTH : 0;
  return {
    railOpen, railDragging, railW,
    onRailTabPointerDown, onRailTabPointerMove, onRailTabPointerUp, onRailTabPointerCancel, onRailTabKeyDown,
  };
}

type RailCollapse = ReturnType<typeof useRailCollapse>;

// The tutor session on screen and every async path that changes it or talks
// to it: start, resume, send, retry, hint/confused/skip, mode switch, end.
/** Feedback pacing (lib/feedbackPacing.ts) for the legacy tutor: the session
 *  on screen counts against prompts, and none opens while a call runs or the
 *  session is live. */
function useLearnFeedbackPacing({ sessionId, busy, live }: { sessionId: string | null; busy: boolean; live: boolean }) {
  useEffect(() => { if (sessionId) noteLearningSession(sessionId); }, [sessionId]);
  useFeedbackHold(busy || live);
}

// docs/safety/crisis-support.md: what a session start does with the card its
// answer may carry. The card INSTEAD of a greeting (no session was opened)
// always shows and stops the start (`blockedByCard`); the card BESIDE one
// (`crisis_support_alongside`) shows over the session, and a refusal's card
// beside the error (`showErrorCard`). Except right after Send to tutor showed
// this note's card and the student closed it (`takeNoteCardShown`, spent by
// this start): the same card beside the session does not pop up again.
function startCards(intercept: (response: unknown) => boolean, fromNoteId: string | undefined) {
  const cardJustShown = fromNoteId !== undefined && takeNoteCardShown(fromNoteId);
  return {
    blockedByCard(res: WithCrisisSupport): boolean {
      if (res.crisis_support_alongside && cardJustShown) return false;
      return intercept(res) && !res.crisis_support_alongside;
    },
    showErrorCard(err: unknown): void {
      if (!cardJustShown) intercept({ crisis_support: crisisSupportInError(err) });
    },
  };
}

function useTutorSession({ router, searchParams, userId, userReady, toast, prefs, sharedCtx, modelPref, applyGraphDelta, setFocusedNodeId, onLoopAnswer }: {
  router: Router;
  searchParams: SearchParams;
  userId: string;
  userReady: boolean;
  toast: Toast;
  prefs: LearnPrefs;
  sharedCtx: boolean;
  modelPref: ModelPref;
  applyGraphDelta: (delta: GraphDelta) => void;
  setFocusedNodeId: (id: string | null) => void;
  onLoopAnswer: () => void;
}) {
  const { mode, setMode, topic, setTopic, topicDraft, setTopicDraft, selectedCourseId, setSelectedCourseId, fromNote } = prefs;
  const loopSignal = useCallback((err: unknown) => { if (answeredByTheLoop(err)) onLoopAnswer(); }, [onLoopAnswer]); // #866 K49
  // docs/safety/crisis-support.md: a session start the crisis screen answered
  // (no session was opened) shows the card as a dialog over the picker; on a
  // note's title the card shows over the session that did start.
  const crisis = useCrisisSupport();

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  // A resume (#164 deep link, or any other — #762) in flight — renders a
  // loading state instead of flashing the session picker. Lazily
  // initialized from the URL so the VERY FIRST paint already shows the
  // loading branch: starting at false and flipping in the (post-paint)
  // consume effect would paint the picker for a frame — the exact flash
  // this state exists to avoid (PR #461 review).
  const [resuming, setResuming] = useState<boolean>(() => !!readResumeParam(searchParams));
  // Mirror of `sessionId` readable from async closures: `send`'s error paths
  // must know whether the user has switched sessions while the turn was in
  // flight (appending an interrupted bubble then would inject it into the
  // OTHER session's transcript — the #356 item-7 "stale bubble").
  const sessionIdRef = useRef<string | null>(null);
  useEffect(() => { sessionIdRef.current = sessionId; }, [sessionId]);
  // Assistant text arriving token-by-token for the in-flight turn; null =
  // not streaming, '' = stream open but no token yet, non-empty = live text.
  // Passed straight through to ChatPanel's `streamingText` prop.
  const [streamingText, setStreamingText] = useState<string | null>(null);
  // What the tutor is doing before its first word ("Searching your course
  // materials…"), from the stream's tool-call `progress` events. On a model
  // that sends its post-tool reply in one burst (Sonnet 5.5, ADR 0030) this
  // is the only feedback for several seconds. ChatPanel's `streamingStatus`.
  const [streamingStatus, setStreamingStatus] = useState<string | null>(null);
  const streamAbort = useRef<AbortController | null>(null);
  // The in-flight hint/confused/skip request. It shares the streamed turn's
  // "waiting for a reply" encoding (`streamingText === ""`), but a plain JSON
  // call can't be stopped — so while it runs ChatPanel gets no `onStop`.
  const [actionPending, setActionPending] = useState(false);
  // The server answered 409 to a turn: this session is over (backend E1).
  // Cleared by `enterSession`, so it never follows the student elsewhere.
  const [sessionEnded, setSessionEnded] = useState(false);
  // "inert" only while a resumed learning-loop session is on screen (Z08,
  // learn/resumedTranscript.ts); `enterSession` puts it back to "rich".
  const [transcriptMarkdown, setTranscriptMarkdown] = useState<MarkdownProfile>("rich");
  // Latest mode switch issued; an older one's failure must not roll back a
  // newer one.
  const modeSwitchSeqRef = useRef(0);

  // Session epoch (#762). Every path that changes which session is on screen
  // — start, resume, back-to-picker, summary close — goes through
  // `enterSession`, which bumps this and aborts the live stream. Every async
  // path (start, resume, send, action, mode switch) captures the epoch it
  // began under and drops its result if the epoch moved on, so a late reply
  // can only ever land in the session that asked for it. `sessionIdRef` is
  // written here synchronously too: its post-render mirror effect (above) is
  // too late for a turn that settles in the same tick.
  const sessionEpochRef = useRef(0);
  // turn_id of each interrupted bubble, keyed by the bubble's id, so Retry
  // re-sends the SAME turn (#761). ChatMsg itself carries only `retryText`.
  const retryTurnIdsRef = useRef<Map<string, string>>(new Map());
  const enterSession = (id: string | null): number => {
    const epoch = ++sessionEpochRef.current;
    streamAbort.current?.abort();
    streamAbort.current = null;
    sessionIdRef.current = id;
    setSessionId(id);
    setSending(false);
    setStarting(false);
    setResuming(false);
    setActionPending(false);
    setSessionEnded(false);
    setTranscriptMarkdown("rich");
    setStreamingText(null);
    setStreamingStatus(null);
    return epoch;
  };
  // Adopt the id a start/resume produced, WITHOUT a new epoch — it is the
  // session that epoch was opened for.
  const adoptSession = (id: string) => {
    sessionIdRef.current = id;
    setSessionId(id);
  };
  // The feedback context belongs to the last session the student ENDED; once
  // they move into another one it would attribute feedback to the wrong one.
  const clearLastSessionContext = forgetEndedSession;

  const [summary, setSummary] = useState<SessionSummaryData | null>(null);
  // Feedback pacing (lib/feedbackPacing.ts), as in LoopLearn: a prompt counts
  // against the session on screen, and no survey opens while a session is live
  // or a tutor turn streams. Ending it is the natural break — End session here
  // (summary or not), or the server's 409.
  const [endedHere, setEndedHere] = useState<string | null>(null);
  useLearnFeedbackPacing({
    sessionId,
    busy: starting || resuming || sending || actionPending || streamingText !== null,
    live: !!sessionId && !sessionEnded && sessionId !== endedHere,
  });
  const idCounter = useRef(0);
  const msgId = () => `m-${++idCounter.current}`;

  // Begins a fresh tutor session on `t`. Shared by the entry-screen Start
  // button and the knowledge-map switch flow. Clears any map focus so the rail
  // snaps back to following the (new) active topic.
  //
  // Streams the greeting over startSessionStream, mirroring `send`'s
  // three-rung fallback ladder (see the big comment on `send`, above
  // `send`'s definition, for the full rationale) — EXCEPT the ADR-0020
  // interrupted+Retry bubble, which is deliberately a chat-turn treatment:
  // a stopped/failed greeting has no transcript turn to mark (no user
  // message exists, nothing was persisted), so this path returns to the
  // entry screen with the topic draft intact — Start is its retry
  // affordance (ADR 0020's scope note):
  //   Rung 3 (stream never produced text) -> retry transparently via the
  //     non-streaming JSON startSession; the user never sees an error.
  //     Skipped when shouldFallBackToJson(err) is false (#151a) — those
  //     surface like Rung 2, returning to the entry screen.
  //   Rung 2 (rejected AFTER tokens appeared) -> surface the error via the
  //     same toast path this handler already used for JSON failures. Never
  //     silently re-run.
  //   Stop pressed -> distinguished via the AbortController's signal.aborted;
  //     intentional, not an error, no fallback. No session exists yet on
  //     this path (session_id is only set on success below), so aborting
  //     just drops back to the entry screen once `starting` clears.
  //
  // Like `send`, no loading placeholder goes into `messages` up front — the
  // greeting renders through ChatPanel's `streamingText` bubble instead, so
  // it appears progressively rather than after a spinner (#70's premise,
  // extended to session start).
  //
  // Field-name note: the JSON route returns `initial_message`; the stream's
  // `done` event returns `reply` (ChatResult). Both are normalized into
  // `replyText` below so the rest of this function doesn't care which path
  // served the turn.
  const beginSession = async (t: string) => {
    const topicName = t.trim();
    if (!topicName || !userId) return;
    // Leave the current session FIRST (#762): a failed or stopped start must
    // drop back to the picker, not strand the student in the old session
    // under the new title. This also aborts any stream in flight (e.g. a
    // graph-node click starting a new session while a reply streams), so two
    // streams never interleave writes into the same streamingText/messages.
    const epoch = enterSession(null);
    const isCurrent = () => sessionEpochRef.current === epoch;
    clearLastSessionContext();
    setFocusedNodeId(null);
    setTopic(topicName);
    setTopicDraft(topicName);
    setMessages([]);
    setStarting(true);
    setStreamingText("");
    setStreamingStatus(null);
    const controller = new AbortController();
    streamAbort.current = controller;
    let sawToken = false;
    const fromNoteId = fromNote && topicName === fromNote.topic ? fromNote.id : undefined;
    const { blockedByCard, showErrorCard } = startCards(crisis.intercept, fromNoteId);
    try {
      let newSessionId: string;
      let replyText: string;
      try {
        const res = await startSessionStream(userId, topicName, mode, sharedCtx, selectedCourseId || undefined, modelPref, {
          onToken: (delta) => {
            // Whitespace-only deltas don't count as "the user saw content" —
            // a degenerate blank stream must take the transparent Rung-3
            // retry, not the manual-Retry Rung-2 branch (PR #470 review).
            if (delta.trim()) sawToken = true;
            // The pacer flushes its backlog AFTER an abort; a superseded
            // start must not type into the next session's bubble.
            if (isCurrent()) setStreamingText(prev => (prev ?? "") + delta);
          },
          onGraphUpdate: applyGraphDelta,
          onPhase: onLoopAnswer, // only the loop's streams send a phase (#866 K49)
          onProgress: (step) => {
            const label = tutorStepLabel(step);
            if (label && isCurrent()) setStreamingStatus(label);
          },
          signal: controller.signal,
        }, undefined, fromNoteId);
        if (blockedByCard(res)) { if (isCurrent()) setMessages([]); return; }
        if (!res.session_id) throw new Error("Session stream completed without a session_id.");
        newSessionId = res.session_id;
        replyText = res.reply || "Let's begin.";
      } catch (err) {
        // Stop pressed — intentional, not an error. Superseded (a resume or
        // another start took over) — that path owns the screen now.
        if (controller.signal.aborted) { if (isCurrent()) setMessages([]); return; }
        if (sawToken) throw err; // Rung 2: interrupted after producing text — surface it, don't retry.
        // #151a: the server marked the turn non-retryable (tool writes
        // landed — a re-run would double-apply them) or it was a 413 the
        // JSON route fails identically. Skip Rung 3; surface via the same
        // toast + entry-screen return the outer catch already provides
        // (Start is this path's retry affordance, per ADR 0020's scope
        // note — no transcript turn exists to mark interrupted).
        if (!shouldFallBackToJson(err)) throw err;
        // Rung 3: the stream never produced text — retry transparently via
        // the non-streaming JSON route. Clear streamingText first so
        // ChatPanel drops the Stop affordance for this leg (mirrors `send`).
        if (!isCurrent()) return;
        setStreamingText(null);
        const res = await startSession(userId, topicName, mode, selectedCourseId || undefined, sharedCtx, modelPref, undefined, fromNoteId);
        if (blockedByCard(res)) { if (isCurrent()) setMessages([]); return; }
        newSessionId = res.session_id;
        replyText = res.initial_message || "Let's begin.";
      }
      // The JSON start can't be aborted: if the student moved on while it
      // ran, its session is simply not adopted.
      if (!isCurrent()) return;
      adoptSession(newSessionId);
      setMessages([{ id: msgId(), role: "assistant", content: replyText }]);
    } catch (err) {
      if (!isCurrent()) return;
      loopSignal(err);
      showErrorCard(err); // a refusal can carry the card
      toast.error(pauseCopyOr(err, readableError(err, "Couldn't start session.")));
      setMessages([]);
    } finally {
      if (isCurrent()) {
        setStarting(false);
        setStreamingText(null);
        setStreamingStatus(null);
      }
      if (streamAbort.current === controller) streamAbort.current = null;
    }
  };

  const handleStart = () => beginSession(topicDraft);

  // Loads a session by id and enters it. Server-authoritative: topic/mode/
  // course come off the resume payload itself, so a deep link works even for
  // a session outside the 10-row recent list (#164).
  //
  // Leaves the current session (and aborts an in-flight start) up front, so
  // a start that settles while the resume loads can't overwrite it (#762).
  // While it loads, the screen shows the resume loading state rather than
  // the old session's composer — a turn sent there would land in the wrong
  // transcript.
  const resumeSessionById = async (id: string) => {
    const epoch = enterSession(null);
    const isCurrent = () => sessionEpochRef.current === epoch;
    clearLastSessionContext();
    setMessages([]);
    setResuming(true);
    try {
      const res = await resumeSession(id);
      if (!isCurrent()) return;
      adoptSession(res.session.id);
      // Resume still returns ENDED sessions: open those read-only, with the
      // start-a-new-session banner, instead of a composer that can only 409.
      if (res.session.ended_at) setSessionEnded(true);
      setTopic(res.session.topic);
      setMode(normalizeMode(res.session.mode));
      setSelectedCourseId(res.session.course_id || "");
      const transcript = resumedTranscript(res, msgId);
      setMessages(transcript.messages);
      setTranscriptMarkdown(transcript.markdown);
    } catch (err) {
      if (!isCurrent()) return;
      toast.error(readableError(err, "Resume failed."));
    } finally {
      if (isCurrent()) setResuming(false);
    }
  };

  const handleResume = (s: Session) => resumeSessionById(s.id);

  // #164: consume /learn?resume=<id> (legacy ?session= accepted too) —
  // Dashboard's "Where you left off" cards and Tree's session rows deep-link
  // here. Consumed once per id via the guard ref, so the mode-sync URL
  // rewrite above (which preserves all params) can't re-trigger it and a
  // session the user opened manually afterwards isn't yanked away.
  const resumeParam = readResumeParam(searchParams);
  const consumedResumeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!resumeParam || !userReady || !userId) return;
    if (consumedResumeRef.current === resumeParam) return;
    consumedResumeRef.current = resumeParam;
    void resumeSessionById(resumeParam);
    // resumeSessionById is a plain function (same pattern as handleResume);
    // the guard ref makes re-runs from its identity changing harmless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeParam, userReady, userId]);
  // Sends one turn over the SSE stream, with a three-rung fallback ladder:
  //   Rung 3 (stream never produced text) -> retry transparently via the
  //     non-streaming sendChat; the user never sees an error. If even that
  //     fails, the turn gets the ADR-0020 interrupted treatment below.
  //     Skipped entirely when shouldFallBackToJson(err) is false (#151a:
  //     the server flagged landed writes as non-retryable, or an HTTP 413
  //     the JSON route would fail identically) — straight to interrupted.
  //   Rung 2 (rejected AFTER tokens appeared) -> ADR 0020: keep the partial
  //     as an interrupted bubble with Retry; error detail in a toast. Never
  //     silently re-run: the user already saw partial text, and nothing was
  //     persisted server-side, so re-running would restart the reply.
  //   Stop pressed -> distinguished via the AbortController's signal.aborted;
  //     intentional, not an error, no fallback. ADR 0020: the partial stays
  //     as an interrupted bubble with Retry (nothing was persisted, so Retry
  //     is a plain re-send).
  // In every non-success outcome — and on a late Rung-3 success — nothing is
  // appended if the user switched sessions mid-turn (the sessionIdRef guard;
  // #356 item 7's "no stale bubble").
  //
  // Unlike the old handler, no loading placeholder is pushed into `messages`
  // up front — ChatPanel renders the in-flight turn itself via streamingText
  // (a placeholder there would double up with that live bubble). The real
  // assistant message is appended once, after the turn resolves one way or
  // another.
  // `turnId` is this turn's idempotency key (#761): minted fresh for a new
  // turn, passed back in by Retry so the re-send is the SAME turn — the
  // server dedupes its writes and replays a reply it already persisted.
  const send = useCallback(async (userText: string, turnId: string = newTurnId()) => {
    if (!userText.trim() || !sessionId || !userId) return;
    const turnSessionId = sessionId;
    // The session epoch this turn belongs to (#762) — see `enterSession`.
    const turnEpoch = sessionEpochRef.current;
    const isCurrent = () => sessionEpochRef.current === turnEpoch && sessionIdRef.current === turnSessionId;
    const userMsgId = msgId();
    setMessages(m => [...m, { id: userMsgId, role: "user", content: userText }]);
    setSending(true);
    setStreamingText("");
    setStreamingStatus(null);
    // A stream may already be in flight (e.g. a graph-node click starting a
    // new session while a reply streams) — abort it first so two streams
    // never interleave writes into the same streamingText/messages state.
    streamAbort.current?.abort();
    const controller = new AbortController();
    streamAbort.current = controller;
    let sawToken = false;
    // The partial reply so far — what an interrupted bubble keeps (ADR 0020).
    // streamingText can't serve here: it's cleared before the Rung-3 leg.
    let acc = "";
    // ADR 0020: keep the partial, mark the bubble interrupted, offer Retry.
    // Skipped when the user has switched sessions (or left the chat) while
    // this turn was in flight — appending then would inject a stale bubble
    // into the OTHER session's transcript (#356 item 7). Nothing was
    // persisted server-side for the turn (routes persist only on
    // completion), so Retry is a plain re-send.
    const appendInterrupted = () => {
      if (!isCurrent()) return;
      const bubbleId = msgId();
      retryTurnIdsRef.current.set(bubbleId, turnId);
      setMessages(m => [
        ...m,
        { id: bubbleId, role: "assistant", content: acc, interrupted: true, retryText: userText },
      ]);
    };
    // The turn never happened (409): take its user bubble back out by id and
    // show the session-ended state.
    const endedTurn = () => {
      if (!isCurrent()) return;
      setMessages(m => m.filter(x => x.id !== userMsgId));
      setSessionEnded(true);
    };
    try {
      let res: ChatResult;
      try {
        res = await streamChat(sessionId, userId, userText, mode, sharedCtx, modelPref, {
          onToken: (delta) => {
            // Same whitespace rule as beginSession's onToken above.
            if (delta.trim()) sawToken = true;
            acc += delta;
            // The pacer flushes its backlog AFTER an abort — a turn the
            // student switched away from must not type into the next
            // session's bubble.
            if (isCurrent()) setStreamingText(t => (t ?? "") + delta);
          },
          onGraphUpdate: applyGraphDelta,
          onPhase: onLoopAnswer, // only the loop's streams send a phase (#866 K49)
          onProgress: (step) => {
            const label = tutorStepLabel(step);
            if (label && isCurrent()) setStreamingStatus(label);
          },
          signal: controller.signal,
        }, turnId);
      } catch (err) {
        if (controller.signal.aborted) {
          // Stop pressed (or the session switched, aborting via
          // `enterSession`) — intentional, not an error.
          appendInterrupted();
          return;
        }
        loopSignal(err);
        if (isSessionEndedError(err)) {
          // 409: the session is over. Not a failure to retry — no JSON rung
          // (it would 409 too), no interrupted bubble.
          endedTurn();
          return;
        }
        if (sawToken) {
          // Rung 2: interrupted after producing text — surface it, never
          // silently re-run (the user already saw partial text). The error
          // detail goes to a toast; the transcript keeps the partial.
          toast.error(pauseCopyOr(err, readableError(err, "The tutor was interrupted.")));
          appendInterrupted();
          return;
        }
        if (!shouldFallBackToJson(err)) {
          // #151a: the server marked the turn non-retryable (tool writes
          // landed — a re-run would double-apply them) or it was a 413 the
          // JSON route fails identically. Skip Rung 3 and go straight to
          // the ADR-0020 interrupted+Retry treatment: the (empty) partial
          // stays as an interrupted bubble, error detail in a toast, and
          // Retry is a deliberate user decision rather than a silent
          // re-run.
          toast.error(pauseCopyOr(err, readableError(err, "The tutor was interrupted.")));
          appendInterrupted();
          return;
        }
        // Rung 3: the stream never produced text — retry transparently via the
        // non-streaming JSON route. `sendChat`/`fetchJSON` (lib/api.ts) take
        // no AbortSignal, and plumbing one through is out of scope for this
        // fix — so the fallback request itself cannot actually be cancelled.
        // Clear streamingText to null *before* issuing it so ChatPanel drops
        // both the Stop button and the "Thinking…" bubble for this leg,
        // rather than offering a Stop affordance that would abort an
        // already-detached controller while the JSON call keeps running
        // server-side regardless. `sending` stays true, so the input is
        // still disabled — the turn just no longer looks interruptible,
        // which is now the truth.
        setStreamingText(null);
        // Same turn_id as the stream leg: if the stream DID persist before
        // it died, this replays that reply (`replayed: true`) rather than
        // answering the message twice (#761).
        res = await sendChat(sessionId, userId, userText, mode, sharedCtx, modelPref, turnId);
      }
      // Same session-switch guard as appendInterrupted, and it matters most
      // on the Rung-3 leg: sendChat cannot be aborted, so the user can have
      // switched sessions while it was in flight — appending its late reply
      // here would inject it into the OTHER session's transcript. Dropping
      // it loses nothing: the JSON route persisted the pair server-side, so
      // re-opening the original session shows the turn (PR #461 review).
      if (sessionIdRef.current === turnSessionId) {
        // docs/safety/crisis-support.md: a crisis turn renders as the card
        const crisisSupport = crisisSupportIn(res) ?? undefined;
        setMessages(m => [...m, { id: msgId(), role: "assistant", content: res.reply || "", crisisSupport }]);
      }
    } catch (err) {
      loopSignal(err);
      if (isSessionEndedError(err)) { endedTurn(); return; }
      // The Rung-3 JSON fallback itself failed — the ladder is exhausted.
      // ADR 0020 treats this like any mid-stream failure: interrupted bubble
      // + Retry, error detail in a toast rather than a fake assistant reply.
      toast.error(pauseCopyOr(err, readableError(err, "The tutor is unavailable.")));
      appendInterrupted();
    } finally {
      // A superseded turn leaves `sending` alone: `enterSession` already
      // reset it for the new session, which may have a turn of its own.
      if (isCurrent()) setSending(false);
      // Clear the live bubble only while this turn still owns the stream
      // slot: if a newer send/beginSession took over (it aborts this one,
      // then seeds its own streamingText), nulling here would blank THAT
      // turn's in-flight bubble.
      if (streamAbort.current === controller) {
        setStreamingText(null);
        setStreamingStatus(null);
        streamAbort.current = null;
      }
    }
  }, [sessionId, userId, mode, sharedCtx, modelPref, applyGraphDelta, toast, loopSignal, onLoopAnswer]);

  // ADR 0020 Retry: re-dispatch the interrupted turn's original text. Drop
  // the failed pair first (removeInterruptedTurn) so `send`'s own user-bubble
  // append doesn't duplicate it. Guarded while a turn is in flight.
  const handleRetry = useCallback((m: ChatMsg) => {
    const text = m.retryText;
    if (!text || sending || starting) return;
    // The interrupted turn's own turn_id (#761): a Retry is the same turn.
    const turnId = retryTurnIdsRef.current.get(m.id);
    retryTurnIdsRef.current.delete(m.id);
    setMessages(prev => removeInterruptedTurn(prev, m.id, text));
    void send(text, turnId);
  }, [send, sending, starting]);

  // Abort any in-flight stream on unmount — guards the #131/#133
  // leaked-stream bug class. Switching sessions mid-stream is covered by
  // `enterSession`, which aborts synchronously: an effect keyed on sessionId
  // used to do it, but it ran a render late — after `beginSession` had
  // already installed its OWN controller, which it then aborted (#762).
  useEffect(() => {
    return () => streamAbort.current?.abort();
  }, []);

  // Hint / confused / skip. Waits the way a streamed turn does — through
  // `streamingText === ""`, ChatPanel's one "waiting for a reply" bubble —
  // rather than a `loading` placeholder in `messages` (#762), and is guarded
  // by the same session epoch so a late reply can't land in another session.
  // On failure it removes exactly its own label, by id.
  const handleAction = async (action: "hint" | "confused" | "skip") => {
    if (!sessionId || !userId) return;
    const turnSessionId = sessionId;
    const turnEpoch = sessionEpochRef.current;
    const isCurrent = () => sessionEpochRef.current === turnEpoch && sessionIdRef.current === turnSessionId;
    const labelMap = { hint: "(Requested a hint)", confused: "(Said I'm confused)", skip: "(Asked to skip)" };
    const labelId = msgId();
    setMessages(m => [...m, { id: labelId, role: "user", content: labelMap[action] }]);
    setSending(true);
    setActionPending(true);
    setStreamingText("");
    setStreamingStatus(null);
    try {
      const res = await learnAction(sessionId, userId, action, mode, sharedCtx, modelPref);
      if (!isCurrent()) return;
      setMessages(m => [...m, { id: msgId(), role: "assistant", content: res.reply || "" }]);
    } catch (err) {
      if (!isCurrent()) return;
      setMessages(m => m.filter(x => x.id !== labelId));
      loopSignal(err);
      if (isSessionEndedError(err)) { setSessionEnded(true); return; }
      toast.error(pauseCopyOr(err, humanizeError(err, "Action failed.")));
    } finally {
      if (isCurrent()) {
        setSending(false);
        setActionPending(false);
        setStreamingText(null);
        setStreamingStatus(null);
      }
    }
  };

  const handleModeSwitch = async (newMode: Mode) => {
    if (newMode === mode) return;
    // An ended session is read-only: a switch would only 409.
    if (sessionEnded) return;
    if (!sessionId || !userId) {
      setMode(newMode);
      return;
    }
    // Same epoch guard as `send` (#762): a reply or rollback for a session
    // the student already left must not touch the one they are in now. The
    // sequence number keeps an OLDER failed switch from rolling back a newer
    // one. The URL follows the rollback through the mode-sync effect.
    const turnSessionId = sessionId;
    const turnEpoch = sessionEpochRef.current;
    const seq = ++modeSwitchSeqRef.current;
    const isCurrent = () => sessionEpochRef.current === turnEpoch && sessionIdRef.current === turnSessionId;
    const prev = mode;
    setMode(newMode);
    try {
      const res = await switchMode(sessionId, userId, newMode);
      if (!isCurrent()) return;
      if (res.reply) {
        setMessages(m => [...m, { id: msgId(), role: "assistant", content: res.reply }]);
      }
    } catch (err) {
      if (!isCurrent()) return;
      if (modeSwitchSeqRef.current === seq) setMode(prev);
      if (isSessionEndedError(err)) { setSessionEnded(true); return; }
      // Incl. the 422 "Unknown tutor mode" — an ordinary error, read off
      // the body's `detail` rather than dumped as raw JSON.
      toast.error(humanizeError(err, "Mode switch failed."));
    }
  };

  const handleEndSession = useCallback(async () => {
    if (!sessionId || !userId) return;
    const epoch = sessionEpochRef.current;
    try {
      const res = await endSession(sessionId, userId);
      // Write session context for navigate-away feedback — even if the
      // student has already moved on, this IS the session they ended.
      rememberEndedSession({ sessionId, topic });
      setEndedHere(sessionId);
      // …but its summary only belongs on screen while they're still in it.
      if (sessionEpochRef.current === epoch) setSummary(res.summary ?? null);
    } catch (err) {
      toast.error(readableError(err, "End session failed."));
    }
  }, [sessionId, userId, topic, toast]);

  const endConfirm = useConfirm(() => { handleEndSession(); }, 3000);

  const closeSummary = () => {
    setSummary(null);
    enterSession(null);
    setMessages([]);
    setTopic("");
    setTopicDraft("");
  };

  const handleBackToLearn = () => {
    enterSession(null);
    setMessages([]);
    setTopic("");
    setTopicDraft("");
    router.replace(`/learn?mode=${mode}`, { scroll: false });
  };

  const stopStream = () => streamAbort.current?.abort();

  return {
    sessionId, messages, sending, starting, resuming, streamingText, streamingStatus, actionPending,
    sessionEnded, transcriptMarkdown, summary, beginSession, handleStart, handleResume, send, handleRetry, handleAction,
    handleModeSwitch, endConfirm, closeSummary, handleBackToLearn, stopStream,
    crisisDialog: crisis.dialog,
  };
}

type TutorSession = ReturnType<typeof useTutorSession>;

// The knowledge-map rail's derived view of the graph around the focus, and
// the focused concept's lazily fetched description.
function useRailModel({ userId, graphNodes, graphEdges, topicNode, cardCourseId, courses, topic, recentSessions }: {
  userId: string;
  graphNodes: GraphNode[];
  graphEdges: GraphEdge[];
  topicNode: GraphNode | undefined;
  cardCourseId: string | null;
  courses: EnrolledCourse[];
  topic: string;
  recentSessions: Session[];
}) {
  // AI-generated concept descriptions, fetched lazily for the focused concept
  // when it has no stored description (keyed by node id). `descInflightRef`
  // dedupes concurrent fetches for the same node.
  const [descCache, setDescCache] = useState<Record<string, string>>({});
  const descInflightRef = useRef<Set<string>>(new Set());

  const neighborIds = useMemo(() => {
    if (!topicNode) return new Set<string>();
    const ids = new Set<string>();
    for (const e of graphEdges) {
      if (e.source === topicNode.id) ids.add(e.target as string);
      else if (e.target === topicNode.id) ids.add(e.source as string);
    }
    return ids;
  }, [topicNode, graphEdges]);

  const cardCourse = useMemo(
    () => courses.find(c => c.course_id === cardCourseId) ?? null,
    [courses, cardCourseId],
  );

  const progressItems = useMemo(() => {
    if (topicNode && neighborIds.size > 0) {
      return graphNodes
        .filter(n => neighborIds.has(n.id) && !n.is_subject_root)
        .slice(0, BRANCH_ITEM_LIMIT)
        .map(n => ({ id: n.id, name: n.name, tier: n.mastery_tier }));
    }
    if (cardCourseId) {
      return graphNodes
        .filter(n => n.course_id === cardCourseId && !n.is_subject_root)
        .sort((a, b) => (b.mastery_score ?? 0) - (a.mastery_score ?? 0))
        .slice(0, BRANCH_ITEM_LIMIT)
        .map(n => ({ id: n.id, name: n.name, tier: n.mastery_tier }));
    }
    return [];
  }, [graphNodes, neighborIds, topicNode, cardCourseId]);

  const relatedItems = useMemo(() => {
    if (topicNode) {
      return graphNodes
        .filter(n =>
          n.id !== topicNode.id &&
          !n.is_subject_root &&
          !neighborIds.has(n.id) &&
          n.course_id === topicNode.course_id,
        )
        .sort((a, b) => (b.mastery_score ?? 0) - (a.mastery_score ?? 0))
        .slice(0, ELSEWHERE_ITEM_LIMIT)
        .map(n => ({ id: n.id, name: n.name }));
    }
    if (cardCourseId) {
      const topicLower = topic.trim().toLowerCase();
      return graphNodes
        .filter(n =>
          !n.is_subject_root &&
          n.course_id === cardCourseId &&
          n.name.toLowerCase() !== topicLower,
        )
        .sort((a, b) => (b.mastery_score ?? 0) - (a.mastery_score ?? 0))
        .slice(0, ELSEWHERE_ITEM_LIMIT)
        .map(n => ({ id: n.id, name: n.name }));
    }
    return [];
  }, [graphNodes, neighborIds, topicNode, cardCourseId, topic]);

  // The rail graph shows only the focused course's tree (its subject root +
  // its concepts), not the full multi-course graph. Falls back to the whole
  // graph when no course is resolved (free-text topic with no enrollment).
  const railGraph = useMemo(() => {
    if (!cardCourseId) return { nodes: graphNodes, edges: graphEdges };
    const nodes = graphNodes.filter(n => n.course_id === cardCourseId);
    if (nodes.length === 0) return { nodes: graphNodes, edges: graphEdges };
    const ids = new Set(nodes.map(n => n.id));
    const edges = graphEdges.filter(e => ids.has(e.source as string) && ids.has(e.target as string));
    return { nodes, edges };
  }, [graphNodes, graphEdges, cardCourseId]);

  // The focus card anchors on the specific concept when the session topic is
  // one; otherwise (course-level session) it anchors on the course itself.
  const focusConcept = topicNode && !topicNode.is_subject_root ? topicNode : null;
  const courseConceptCount = railGraph.nodes.filter(n => !n.is_subject_root).length;

  // Whether the focused concept is the one already being chatted about (no
  // switch needed), and whether a prior session exists to resume vs. start.
  const focusIsCurrent = !!focusConcept && focusConcept.name.trim().toLowerCase() === topic.trim().toLowerCase();
  const focusHasSession = !!focusConcept && recentSessions.some(
    s => s.topic.trim().toLowerCase() === focusConcept.name.trim().toLowerCase(),
  );

  // Lazily fetch an AI description for the focused concept when it lacks a
  // stored one (e.g. a manually-added concept). Concepts without a fetched
  // description fall back to the connected-concepts sentence.
  const focusId = focusConcept?.id;
  const focusName = focusConcept?.name;
  const focusDesc = focusConcept?.description;
  const focusCourseName = cardCourse?.course_name;
  useEffect(() => {
    if (!userId || !focusId || !focusName) return;
    if (focusDesc || descCache[focusId] || descInflightRef.current.has(focusId)) return;
    descInflightRef.current.add(focusId);
    let cancelled = false;
    describeConcept(userId, focusName, focusCourseName)
      .then(r => {
        if (!cancelled && r?.description) {
          setDescCache(prev => ({ ...prev, [focusId]: r.description }));
        }
      })
      .catch(() => {})
      .finally(() => { descInflightRef.current.delete(focusId); });
    return () => { cancelled = true; };
  }, [userId, focusId, focusName, focusDesc, focusCourseName, descCache]);

  return {
    neighborIds, cardCourse, progressItems, relatedItems, railGraph, focusConcept, courseConceptCount,
    focusIsCurrent, focusHasSession, descCache,
  };
}

type RailModel = ReturnType<typeof useRailModel>;

// The rail's inline "add concept" composer and the optimistic add/remove of
// a concept.
function useConceptEditing({ userId, toast, graphNodes, graphEdges, setGraphNodes, setGraphEdges, setFocusedNodeId, cardCourseId, cardCourse, focusConcept }: {
  userId: string;
  toast: Toast;
  graphNodes: GraphNode[];
  graphEdges: GraphEdge[];
  setGraphNodes: React.Dispatch<React.SetStateAction<GraphNode[]>>;
  setGraphEdges: React.Dispatch<React.SetStateAction<GraphEdge[]>>;
  setFocusedNodeId: React.Dispatch<React.SetStateAction<string | null>>;
  cardCourseId: string | null;
  cardCourse: EnrolledCourse | null;
  focusConcept: GraphNode | null;
}) {
  // Inline "add concept" composer state for the knowledge-map rail.
  const [addingConcept, setAddingConcept] = useState(false);
  const [newConceptName, setNewConceptName] = useState("");
  const optimisticSeq = useRef(0);
  // Optimistic adds still waiting on POST /nodes, keyed by temp id. A remove
  // of one of these is queued here (`removed`) instead of sending a DELETE for
  // a temp id the server has never seen (#762).
  const pendingAddsRef = useRef<Map<string, { removed: boolean }>>(new Map());

  // Manually add a concept to the current course. The new node links to the
  // focused concept (or the course root) so it joins the tree, starts as
  // "unexplored", and becomes the focus. Optimistic-first, then persisted
  // via POST /api/graph/{user}/nodes (#330): the temp id is swapped for the
  // canonical row (which may be a dedup MERGE into an existing node), or
  // rolled back with a toast when the write fails.
  const addConcept = (name: string) => {
    const label = name.trim();
    if (!label || !cardCourseId) return;
    const root = graphNodes.find(n => n.is_subject_root && n.course_id === cardCourseId);
    const anchorId = focusConcept?.id ?? root?.id;
    // Monotonic suffix: Date.now() alone is ms-resolution, and this path has
    // no in-flight guard (Enter key-repeat can fire twice before the composer
    // unmounts), so two adds could share a temp id and desync reconcile
    // (PR #485 review).
    const id = `node-new-${Date.now()}-${++optimisticSeq.current}`;
    const newNode: GraphNode = {
      id,
      name: label,
      subject: cardCourse?.course_name ?? root?.subject ?? "",
      color: root?.color ?? "var(--c-sage)",
      mastery_tier: "unexplored",
      mastery_score: 0,
      course_id: cardCourseId,
    };
    setGraphNodes(prev => [...prev, newNode]);
    if (anchorId) setGraphEdges(prev => [...prev, { source: anchorId, target: id, strength: 0.4 }]);
    setFocusedNodeId(id);
    setNewConceptName("");
    setAddingConcept(false);
    if (!userId) return;
    const pending = { removed: false };
    pendingAddsRef.current.set(id, pending);
    addGraphNode(userId, {
      concept_name: label,
      course_id: cardCourseId,
      anchor_node_id: anchorId || undefined,
    })
      .then((res) => {
        pendingAddsRef.current.delete(id);
        if (pending.removed) {
          // Removed while the add was in flight: the remove was queued, and
          // now has a real id to target. A dedup MERGE into a node the
          // student already had is left alone — they removed what they just
          // typed, not the concept they were already studying.
          if (!res.already_existed) {
            deleteGraphNode(userId, res.node.id).catch((err) => {
              if (isNotFound(err)) return;
              const anchorEdge = anchorId ? [{ source: anchorId, target: id, strength: 0.4 }] : [];
              setGraphNodes(prev => reconcileNodes([...prev, newNode], id, res.node));
              setGraphEdges(prev => retargetEdges(mergeGraphEdges(prev, anchorEdge), id, res.node.id));
              toast.error("Couldn't remove the concept — it was restored.");
            });
          }
          return;
        }
        // A live tutor turn may already have rendered this concept as a
        // `stream-<name>` placeholder; the backend merged by name, so absorb
        // that node and its edges too (PR #485 review).
        const streamId = `stream-${normalizeConceptName(label)}`;
        setGraphNodes(prev => reconcileNodes(prev, id, res.node));
        setGraphEdges(prev =>
          retargetEdges(retargetEdges(prev, id, res.node.id), streamId, res.node.id));
        setFocusedNodeId(cur => (cur === id || cur === streamId ? res.node.id : cur));
        if (res.already_existed) toast.success(`Merged into your existing “${label}” node.`);
      })
      .catch(() => {
        pendingAddsRef.current.delete(id);
        if (pending.removed) return; // already gone from the map; nothing was saved
        setGraphNodes(prev => dropOptimisticConcept(prev, [], id).nodes);
        setGraphEdges(prev => dropOptimisticConcept([], prev, id).edges);
        setFocusedNodeId(cur => (cur === id ? null : cur));
        toast.error("Couldn't save the concept — it was removed.");
      });
  };

  // Remove a concept: drop the node + its edges and clear focus if it was
  // focused, then persist via the delete endpoint (#762):
  //  - a concept whose add is still in flight has no server id yet, so the
  //    delete is queued on the add (see `addConcept`) rather than sent for
  //    the temp id — which used to 404 and leave the saved row behind;
  //  - a failed delete puts the node and its edges back, with a toast. A 404
  //    means it is already gone (or was only ever a client placeholder), so
  //    that is not rolled back.
  const removeConcept = (nodeId: string) => {
    const removedNode = graphNodes.find(n => n.id === nodeId);
    const removedEdges = graphEdges.filter(e => e.source === nodeId || e.target === nodeId);
    setGraphNodes(prev => prev.filter(n => n.id !== nodeId));
    setGraphEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
    setFocusedNodeId(cur => (cur === nodeId ? null : cur));
    if (!userId) return;
    const pendingAdd = pendingAddsRef.current.get(nodeId);
    if (pendingAdd) {
      pendingAdd.removed = true;
      return;
    }
    deleteGraphNode(userId, nodeId).catch((err) => {
      if (isNotFound(err) || !removedNode) return;
      setGraphNodes(prev => (prev.some(n => n.id === nodeId) ? prev : [...prev, removedNode]));
      setGraphEdges(prev => mergeGraphEdges(prev, removedEdges));
      toast.error("Couldn't remove the concept — it was restored.");
    });
  };

  return { addingConcept, setAddingConcept, newConceptName, setNewConceptName, addConcept, removeConcept };
}

type ConceptEditing = ReturnType<typeof useConceptEditing>;

function EntryStartCard({
  selectedCourseId, setSelectedCourseId, scopedCourses, topicDraft, setTopicDraft, onStart, concepts, courses,
  activeSemester, mode, setMode, sharedCtx, setSharedCtx, userId,
}: {
  selectedCourseId: string;
  setSelectedCourseId: (v: string) => void;
  scopedCourses: EnrolledCourse[];
  topicDraft: string;
  setTopicDraft: (v: string) => void;
  onStart: () => void;
  concepts: LearnConcept[];
  courses: EnrolledCourse[];
  activeSemester: string;
  mode: Mode;
  setMode: (m: Mode) => void;
  sharedCtx: boolean;
  setSharedCtx: (v: boolean) => void;
  userId: string;
}) {
  return (
    <div className={cx("card", styles.entryCard)}>
      <div className={cx("label-micro", styles.fieldLabel)}>Course (optional)</div>
      <CustomSelect<string>
        ariaLabel="Course (optional)"
        value={selectedCourseId}
        options={[
          { value: "", label: "No course" },
          ...scopedCourses.map(c => ({ value: c.course_id, label: `${c.course_code} — ${c.course_name}` })),
        ]}
        onChange={setSelectedCourseId}
        className={styles.courseSelect}
      />
      <div className={cx("label-micro", styles.fieldLabel)}>Topic</div>
      <TopicPicker
        value={topicDraft}
        onChange={setTopicDraft}
        onSubmit={onStart}
        concepts={concepts}
        courses={courses}
        selectedCourseId={selectedCourseId}
        activeSemester={activeSemester}
      />
      <div className={cx("label-micro", styles.fieldLabel)}>Mode</div>
      <div className={styles.modeField}>
        <Toggle
          options={MODES.map(m => ({ value: m.id, label: m.name, title: m.tip }))}
          value={mode}
          onChange={setMode}
        />
      </div>
      <div className={styles.entryActions}>
        <SharedContextToggle enabled={sharedCtx} onChange={setSharedCtx} align="left" />
        <button data-testid="tutor-start" className="btn btn--primary" onClick={onStart} disabled={!topicDraft.trim() || !userId}>
          <Icon name="sparkle" size={13} /> Start learning
        </button>
      </div>
    </div>
  );
}

function RecentSessionsCard({ recentSessions, onResume, onDelete, onRename }: {
  recentSessions: Session[];
  onResume: (s: Session) => void;
  onDelete: (s: Session) => void;
  onRename: (s: Session, newTopic: string) => void;
}) {
  return (
    <div className={cx("card", styles.recentCard)}>
      <div className={cx("label-micro", styles.recentLabel)}>Recent sessions</div>
      {recentSessions.length === 0 && (
        <div className={styles.emptyNote}>No recent sessions yet.</div>
      )}
      {/* Rows that arrive after the card is up rise in; a deleted row folds
          away. Rows present on the card's first render do not animate. */}
      <AnimatePresence initial={false}>
        {recentSessions.map(s => (
          <SessionRow key={s.id} s={s} onResume={onResume} onDelete={onDelete} onRename={onRename} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ChatColumn({ session, topic, mode, courseCode, sharedCtx, setSharedCtx, modelPref, setModelPref }: {
  session: TutorSession;
  topic: string;
  mode: Mode;
  courseCode: string | undefined;
  sharedCtx: boolean;
  setSharedCtx: (v: boolean) => void;
  modelPref: ModelPref;
  setModelPref: (v: ModelPref) => void;
}) {
  const { messages, sessionEnded, endConfirm } = session;
  const m = useMotionPresets();
  return (
    <div className={styles.chatColumn}>
      <TopBar
        breadcrumb={<BackToLearnLink onClick={session.handleBackToLearn} />}
        title={topic}
        subtitle={sessionSubtitle(courseCode, modeLabel(mode), messages.length)}
        actions={
          <>
            <SharedContextToggle enabled={sharedCtx} onChange={setSharedCtx} />
            <button
              className={endConfirm.armed ? "btn btn--danger btn--sm" : "btn btn--sm"}
              onClick={endConfirm.trigger}
              title={endConfirm.armed ? "Click again to confirm" : "End session"}
            >
              {endConfirm.armed ? "Confirm end" : "End session"}
            </button>
          </>
        }
      />
      <div className={styles.modeBar}>
        {MODES.map(md => (
          <button
            key={md.id}
            onClick={() => session.handleModeSwitch(md.id)}
            disabled={sessionEnded}
            aria-pressed={mode === md.id}
            className={styles.modeChip}
          >
            {md.name}
          </button>
        ))}
        <div className={styles.modeBarSpacer} />
        <AIDisclaimerChip />
        <ModelToggle pref={modelPref} onChange={setModelPref} />
      </div>
      <AnimatePresence initial={false}>
      {sessionEnded && (
        // The server refused a turn with 409 (#762): this session is
        // over. Say so and offer a fresh one on the same topic, instead
        // of an error toast on every further message. It unfolds above
        // the chat so the change reads as news, not a jump.
        <motion.div
          key="ended"
          data-testid="tutor-session-ended"
          role="status"
          className={styles.endedNotice}
          {...m.collapse}
        >
          <span>This session has ended. Start a new one to keep going.</span>
          <button
            data-testid="tutor-session-ended-new"
            className="btn btn--primary btn--sm"
            onClick={() => session.beginSession(topic)}
          >
            Start a new session
          </button>
        </motion.div>
      )}
      </AnimatePresence>
      <ChatPanel
        messages={messages}
        onSend={session.send}
        onAction={session.handleAction}
        disabled={session.sending || session.starting || sessionEnded}
        streamingText={session.streamingText}
        streamingStatus={session.streamingStatus}
        // A hint/confused/skip request can't be cancelled, so it gets
        // the waiting bubble but no Stop.
        onStop={session.actionPending ? undefined : session.stopStream}
        onRetry={session.handleRetry}
        markdown={session.transcriptMarkdown}
      />
    </div>
  );
}

function KnowledgeMapRail({
  isMobile, railW, railDragging, topic, model, editing, activeFocusId, cardCourseId, onNodeClick, onFocus, onSwitch,
}: {
  isMobile: boolean;
  railW: number;
  railDragging: boolean;
  topic: string;
  model: RailModel;
  editing: ConceptEditing;
  activeFocusId: string | undefined;
  cardCourseId: string | null;
  onNodeClick: (n: GraphNode) => void;
  onFocus: (id: string) => void;
  onSwitch: (name: string) => void;
}) {
  const { cardCourse, railGraph, focusConcept, progressItems, relatedItems } = model;
  // The focus card re-keys on what it shows, so a new focus swaps in.
  const focusKey = focusConcept?.id ?? cardCourse?.course_id ?? "";
  const focusChanged = useHasChanged(focusKey);
  return (
    <aside
      className={cx(styles.mapRail, isMobile && styles.mapRailMobile, (isMobile || railDragging) && styles.mapRailStill)}
      // Runtime widths: the dragged/animated width, and the open width the
      // inner panel holds while the aside clips it.
      style={{ "--rail-w": `${railW}px`, "--rail-open-w": `${RAIL_WIDTH}px` } as React.CSSProperties}
    >
      {/* Inner content keeps the fixed open width so it stays laid out
          (and the graph's measured bounds stay stable) while the outer
          <aside> clips it during the slide. */}
      <div className={cx("learn-map-rail", styles.mapRailInner, isMobile && styles.mapRailInnerMobile)}>
        {/* Header */}
        <RailHeader cardCourse={cardCourse} topic={topic} />

        {/* Graph + legend */}
        {railGraph.nodes.length > 0 && (
          <RailGraphSection railGraph={railGraph} activeFocusId={activeFocusId} onNodeClick={onNodeClick} />
        )}

        {/* Focused concept (or course anchor when no concept is focused) */}
        {(focusConcept || cardCourse) && (
          <FocusCard key={focusKey} animateIn={focusChanged} model={model} topic={topic} onSwitch={onSwitch} onRemove={editing.removeConcept} />
        )}

        {/* In this branch */}
        {progressItems.length > 0 && (
          <BranchList items={progressItems} activeFocusId={activeFocusId} onFocus={onFocus} />
        )}

        {/* Elsewhere in course */}
        {relatedItems.length > 0 && (
          <ElsewhereList items={relatedItems} activeFocusId={activeFocusId} onFocus={onFocus} />
        )}

        {/* Add concept */}
        {cardCourseId && <AddConceptComposer editing={editing} />}
      </div>
    </aside>
  );
}

function RailHeader({ cardCourse, topic }: { cardCourse: EnrolledCourse | null; topic: string }) {
  return (
    <div className={styles.railHeader}>
      <div className="label-micro">Knowledge map</div>
      {cardCourse && (
        <div className={styles.railCourseCode}>
          {cardCourse.course_code}
        </div>
      )}
      <div className={styles.railCourseName}>
        {cardCourse?.course_name ?? topic}
      </div>
    </div>
  );
}

function RailGraphSection({ railGraph, activeFocusId, onNodeClick }: {
  railGraph: { nodes: GraphNode[]; edges: GraphEdge[] };
  activeFocusId: string | undefined;
  onNodeClick: (n: GraphNode) => void;
}) {
  return (
    <div className={styles.railGraph}>
      <SidebarKnowledgeGraph
        nodes={railGraph.nodes}
        edges={railGraph.edges}
        highlightId={activeFocusId}
        onNodeClick={onNodeClick}
      />
      <div className={styles.legend}>
        {TIER_ORDER.map(tier => (
          <span key={tier} className={styles.legendItem}>
            <span className={cx(styles.legendDot, TIER_META[tier].tone)} />
            {TIER_META[tier].label}
          </span>
        ))}
      </div>
    </div>
  );
}

// A tier only moves up by learning: a rise pulses the badge, a fall just
// recolours it.
const TIER_RANK: Record<GraphNode["mastery_tier"], number> = { unexplored: 0, struggling: 1, learning: 2, mastered: 3 };

function TierBadge({ tier }: { tier: GraphNode["mastery_tier"] }) {
  const m = useMotionPresets();
  const [shown, setShown] = useState(tier);
  const [rose, setRose] = useState(false);
  if (shown !== tier) {
    setRose(TIER_RANK[tier] > TIER_RANK[shown]);
    setShown(tier);
  }
  return (
    <motion.span
      key={tier}
      className={cx(styles.tierBadge, TIER_META[tier].tone)}
      {...(rose ? m.pulse("correct") : {})}
    >
      {TIER_META[tier].label}
    </motion.span>
  );
}

function FocusCard({ animateIn, model, topic, onSwitch, onRemove }: {
  /** Swap in (a new focus after the first); false on the rail's first paint. */
  animateIn: boolean;
  model: RailModel;
  topic: string;
  onSwitch: (name: string) => void;
  onRemove: (nodeId: string) => void;
}) {
  const { focusConcept, cardCourse, focusIsCurrent, focusHasSession } = model;
  const m = useMotionPresets();
  return (
    <motion.div
      className={styles.focusCard}
      initial={animateIn ? m.fadeUp.initial : false}
      animate={m.fadeUp.animate}
      transition={m.fadeUp.transition}
    >
      <div className={styles.focusHead}>
        <div className="label-micro">{focusConcept ? "Focused concept" : "Focused course"}</div>
        {focusConcept && <TierBadge tier={focusConcept.mastery_tier} />}
      </div>
      <div className={styles.focusTitle}>
        {focusCardTitle(focusConcept, cardCourse, topic)}
      </div>
      <div
        data-testid="tutor-focus-concept-description"
        className={styles.focusDesc}
      >
        {focusCardDescription(focusConcept, model.descCache, model.neighborIds.size, model.courseConceptCount)}
      </div>
      {focusConcept && (
        <div className={styles.focusActions}>
          {!focusIsCurrent && (
            <button
              onClick={() => onSwitch(focusConcept.name)}
              className={cx(styles.focusAction, styles.focusActionPrimary)}
            >
              <Icon name="sparkle" size={12} />
              {focusHasSession ? "Resume session" : "Start session"}
            </button>
          )}
          <button
            onClick={() => onRemove(focusConcept.id)}
            title="Remove concept"
            className={cx(styles.focusAction, styles.focusActionRemove, focusIsCurrent && styles.focusActionFill)}
          >
            Remove
          </button>
        </div>
      )}
    </motion.div>
  );
}

function BranchList({ items, activeFocusId, onFocus }: {
  items: { id: string; name: string; tier: GraphNode["mastery_tier"] }[];
  activeFocusId: string | undefined;
  onFocus: (id: string) => void;
}) {
  return (
    <div className={styles.branchSection}>
      <div className={cx("label-micro", styles.sectionLabel)}>In this branch</div>
      <div className={styles.branchList}>
        {items.map(p => (
          <button
            key={p.id}
            onClick={() => onFocus(p.id)}
            title={`Focus ${p.name}`}
            className={cx(styles.branchItem, p.id === activeFocusId && styles.branchItemActive)}
          >
            <span className={cx(styles.branchDot, TIER_META[p.tier].tone)} />
            <span className={styles.branchName}>{p.name}</span>
            <span className={styles.branchTier}>{TIER_META[p.tier].label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ElsewhereList({ items, activeFocusId, onFocus }: {
  items: { id: string; name: string }[];
  activeFocusId: string | undefined;
  onFocus: (id: string) => void;
}) {
  return (
    <div className={styles.elsewhereSection}>
      <div className={cx("label-micro", styles.sectionLabel)}>Elsewhere in course</div>
      <div className={styles.chipRow}>
        {items.map(r => {
          const active = r.id === activeFocusId;
          return (
            <button
              key={r.id}
              onClick={() => onFocus(r.id)}
              title={`Focus ${r.name}`}
              className={cx(styles.chip, active && styles.chipActive)}
            >
              {r.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AddConceptComposer({ editing }: { editing: ConceptEditing }) {
  const { addingConcept, setAddingConcept, newConceptName, setNewConceptName, addConcept } = editing;
  const m = useMotionPresets();
  // The field fades in when opened (never on the rail's first paint).
  const toggled = useHasChanged(addingConcept);
  return (
    <div className={styles.composer}>
      {addingConcept ? (
        <motion.div
          className={styles.composerRow}
          initial={toggled ? m.fade.initial : false}
          animate={m.fade.animate}
          transition={m.fade.transition}
        >
          <input
            autoFocus
            value={newConceptName}
            onChange={e => setNewConceptName(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") addConcept(newConceptName);
              if (e.key === "Escape") { setAddingConcept(false); setNewConceptName(""); }
            }}
            placeholder="New concept name…"
            className={styles.composerInput}
          />
          <button
            onClick={() => addConcept(newConceptName)}
            disabled={!newConceptName.trim()}
            className={styles.composerAdd}
          >
            Add
          </button>
        </motion.div>
      ) : (
        <button
          onClick={() => setAddingConcept(true)}
          className={styles.composerOpen}
        >
          ＋ Add concept
        </button>
      )}
    </div>
  );
}

function RailToggleTab({ rail }: { rail: RailCollapse }) {
  const { railOpen, railW, railDragging } = rail;
  return (
    <button
      type="button"
      aria-label="Toggle knowledge map"
      aria-expanded={railOpen}
      title={railOpen ? "Collapse knowledge map" : "Show knowledge map"}
      onPointerDown={rail.onRailTabPointerDown}
      onPointerMove={rail.onRailTabPointerMove}
      onPointerUp={rail.onRailTabPointerUp}
      onPointerCancel={rail.onRailTabPointerCancel}
      onKeyDown={rail.onRailTabKeyDown}
      className={cx(styles.railTab, railOpen && styles.railTabOpen, railDragging && styles.railTabDragging)}
      // Rides the rail's edge: its live width.
      style={{ "--rail-w": `${railW}px` } as React.CSSProperties}
    >
      {/* Knowledge-graph glyph: three nodes joined in a triangle. */}
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="6" cy="7" r="2" />
        <circle cx="17.5" cy="6" r="2" />
        <circle cx="13" cy="17.5" r="2.3" />
        <path d="M7.7 8.6 12 15.4M15.7 7.8 13.7 15.2M8 7.2 15.6 6.2" />
      </svg>
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={cx(styles.railChevron, !railOpen && styles.railChevronClosed)}
      >
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

function SidebarKnowledgeGraph({
  nodes,
  edges,
  highlightId,
  onNodeClick,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  highlightId?: string;
  onNodeClick?: (n: GraphNode) => void;
}) {
  const [width, setWidth] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setWidth(entries[0].contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={styles.graphMeasure}>
      {width > 0 && (
        <KnowledgeGraph
          nodes={nodes}
          edges={edges}
          width={width}
          height={RAIL_GRAPH_HEIGHT}
          highlightId={highlightId}
          onNodeClick={onNodeClick}
        />
      )}
    </div>
  );
}

// Hover tints the link and nudges the chevron back (CSS, Learn.module.css).
function BackToLearnLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      data-testid="tutor-back-to-learn"
      onClick={onClick}
      className={styles.backLink}
    >
      <ChevronLeft size={14} className={styles.backChevron} />
      Back to Learn
    </button>
  );
}

function SessionRow({ s, onResume, onDelete, onRename }: {
  s: Session;
  onResume: (s: Session) => void;
  onDelete: (s: Session) => void;
  onRename: (s: Session, newTopic: string) => void;
}) {
  const del = useConfirm(() => onDelete(s), DELETE_CONFIRM_MS);
  const m = useMotionPresets();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.topic);
  // Esc unmounts the input, which fires blur → commitEdit. The blur closure
  // still holds the typed `draft`, so without this guard Esc would commit.
  const cancellingRef = useRef(false);

  const startEdit = () => {
    setDraft(s.topic);
    setEditing(true);
  };

  const commitEdit = () => {
    if (cancellingRef.current) {
      cancellingRef.current = false;
      setEditing(false);
      return;
    }
    const trimmed = draft.trim();
    if (trimmed && trimmed !== s.topic) onRename(s, trimmed);
    setEditing(false);
  };

  const cancelEdit = () => {
    cancellingRef.current = true;
    setDraft(s.topic);
    setEditing(false);
  };

  return (
    <motion.div
      className={styles.sessionRow}
      initial={m.fadeUp.initial}
      animate={m.fadeUp.animate}
      transition={m.fadeUp.transition}
      // A deleted row folds its height (and its gap below) away.
      exit={{ ...m.collapse.exit, marginBottom: 0 }}
    >
      {editing ? (
        <div className={styles.sessionEdit}>
          <input
            autoFocus
            aria-label="Session name"
            value={draft}
            maxLength={SESSION_NAME_MAX}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelEdit();
              }
            }}
            onBlur={commitEdit}
            className={styles.sessionNameInput}
          />
          <span className={styles.sessionMeta}>
            {s.mode} · {s.message_count} msg{s.message_count === 1 ? "" : "s"}
          </span>
        </div>
      ) : (
        <button
          // Keyed on the session id (a stable domain id per
          // docs/frontend-testids.md) — the E2E tutor journey (#392) resumes a
          // seeded `rich-sess-*` session to reach an active chat without the
          // LLM-backed start-session call.
          data-testid={`tutor-session-resume-${s.id}`}
          onClick={() => onResume(s)}
          className={styles.sessionResume}
        >
          <span className={styles.sessionTopic}>{s.topic}</span>
          <span className={styles.sessionMeta}>
            {s.mode} · {s.message_count} msg{s.message_count === 1 ? "" : "s"}
          </span>
        </button>
      )}
      {!editing && (
        <button
          className="btn btn--ghost btn--sm"
          onClick={startEdit}
          aria-label="Rename session"
          title="Rename"
        >
          <Icon name="pencil" size={12} />
        </button>
      )}
      <button
        className={del.armed ? "btn btn--danger btn--sm" : "btn btn--ghost btn--sm"}
        onClick={del.trigger}
        disabled={editing}
        aria-label={del.armed ? "Confirm delete" : "Delete session"}
        title={del.armed ? "Click again to confirm" : "Delete"}
      >
        {del.armed ? "Confirm" : <Icon name="x" size={12} />}
      </button>
    </motion.div>
  );
}

const GENERAL_TOPIC = "Course overview — pick the next concept I should learn next.";

function TopicPicker({
  value, onChange, onSubmit, concepts, courses, selectedCourseId, activeSemester,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  concepts: { id: string; name: string; course_id: string | null; course_code: string | null; term: string | null }[];
  courses: EnrolledCourse[];
  selectedCourseId: string;
  activeSemester: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const m = useMotionPresets();

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const selectedCourse = useMemo(
    () => courses.find(c => c.course_id === selectedCourseId) || null,
    [courses, selectedCourseId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return concepts
      .filter(c => !selectedCourseId || c.course_id === selectedCourseId)
      .filter(c => courseInTerm(c, activeSemester))
      .filter(c => !q || c.name.toLowerCase().includes(q))
      .slice(0, TOPIC_PICKER_LIMIT);
  }, [concepts, query, selectedCourseId, activeSemester]);

  const isGeneral = value === GENERAL_TOPIC;
  const courseLabel = selectedCourse
    ? (selectedCourse.course_code || selectedCourse.course_name)
    : "this course";
  const generalLabel = selectedCourse
    ? `General — pick what's next in ${courseLabel}`
    : "General — pick what to study next";

  const pickGeneral = () => {
    onChange(GENERAL_TOPIC);
    setOpen(false);
  };
  const pickConcept = (name: string) => {
    onChange(name);
    setOpen(false);
  };
  const pickCustom = () => {
    const q = query.trim();
    if (!q) return;
    onChange(q);
    setOpen(false);
  };

  const displayLabel = isGeneral ? generalLabel : (value || "Pick or type a topic…");

  return (
    <div ref={wrapRef} className={styles.topicPicker}>
      <button
        data-testid="tutor-topic-picker"
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === "Enter" && !open && value.trim()) onSubmit(); }}
        className={cx(styles.topicTrigger, value && styles.topicTriggerFilled)}
      >
        <span className={styles.ellipsis}>
          {displayLabel}
        </span>
        <Icon name="chev" size={12} />
      </button>

      <AnimatePresence>
      {open && (
        // Drops open from the trigger; closes quickly (the preset's short exit).
        <motion.div key="menu" className={styles.topicMenu} {...m.scaleIn}>
          <div className="p-2 border-b border-b-border">
            <SearchField testid="tutor-topic-search" size="sm" autoFocus value={query} onChange={setQuery}
              label="Search concepts or type a custom topic" placeholder="Search concepts or type a custom topic…"
              onKeyDown={e => {
                // With text, Esc clears it first (the field's own); empty, it closes.
                if (e.key === "Escape" && !query) setOpen(false);
                if (e.key === "Enter") {
                  if (filtered.length > 0) pickConcept(filtered[0].name);
                  else if (query.trim()) pickCustom();
                }
              }}
            />
          </div>
          <div className="overflow-y-auto flex-1">
            <button
              onClick={pickGeneral}
              className={cx(styles.topicOption, styles.topicGeneral, isGeneral && styles.topicOptionSelected)}
            >
              <span className={styles.topicGeneralLabel}>{generalLabel}</span>
              <span className={styles.topicHint}>
                Tutor scans your graph and chooses the next concept.
              </span>
            </button>
            {filtered.length === 0 && query.trim() && (
              <button
                onClick={pickCustom}
                className={styles.topicOption}
              >
                Use custom topic: <strong>“{query.trim()}”</strong>
              </button>
            )}
            {filtered.length === 0 && !query.trim() && (
              <div className={styles.topicEmpty}>
                {selectedCourseId
                  ? "No concepts in this course yet — upload a syllabus or scan to populate the graph."
                  : "No concepts in your graph yet."}
              </div>
            )}
            {filtered.map(c => {
              const isSel = value === c.name;
              return (
                <button
                  key={c.id}
                  onClick={() => pickConcept(c.name)}
                  className={cx(styles.topicOption, styles.topicConcept, isSel && styles.topicOptionSelected)}
                >
                  <span className={styles.ellipsis}>
                    {c.name}
                  </span>
                  {c.course_code && (
                    <span className={cx("mono", styles.topicConceptCode)}>
                      {c.course_code}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
