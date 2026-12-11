"use client";
import Dialog from "@/components/Dialog";
import React, { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/Icon";
import { SearchField } from "@/components/ui/SearchField";
import { useUser } from "@/context/UserContext";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import {
  createNote as createNoteApi,
  deleteNote as deleteNoteApi,
  listNoteConcepts,
  linkNoteConcept,
  unlinkNoteConcept,
  summarizeNote,
  extractNoteConcepts,
  generateQuizFromNote,
  sendNoteToTutor,
  noteChat,
  getGraph,
  type EnrolledCourse,
} from "@/lib/api";
import type {
  Note as ApiNote,
  LinkedConcept as ApiLinkedConcept,
  GraphNode,
} from "@/lib/types";
import { now } from "@/lib/testMode";
import { NotetakerSkeleton } from "./NotetakerSkeleton";
import { useToast } from "@/components/ToastProvider";
import { humanizeError } from "@/lib/errorMessage";
import { withheldNotice } from "@/lib/integrityNotice";
import { quizHrefForNote } from "@/lib/quiz/noteHref";
import { noteTutorHref } from "@/lib/data";
import { useIsNavHidden } from "@/lib/useNavHidden";
import { useNoteAutosave } from "@/lib/notes/useNoteAutosave";
import { CHAT_MESSAGE_MAX } from "@/lib/inputLimits";
import { CrisisSupportCard, useCrisisSupport } from "@/components/safety/CrisisSupportCard";
import { crisisSupportIn, crisisSupportInError, markNoteCardShown, type CrisisSupport } from "@/lib/crisisSupport";
import {
  layoutRowStyle,
  notesListRailStyle,
  editorFrameStyle,
  noteDetailRailStyle,
  chatRailStyle,
} from "@/lib/notes/notetakerLayout";
import { sentenceCase } from "@/lib/sentenceCase";
import { cn } from "@/lib/cn";
import {
  MASTERY_COLOR,
  NoteDetail,
  NoteEditor,
  NotesList,
  type Concept,
  type Course,
  type Mastery,
  type Note,
} from "@/components/notetaker/NotetakerPanes";

type NoteAction = "delete" | "summarize" | "extract" | "quiz" | "tutor";

function normalizeMastery(tier: string): Mastery {
  if (tier === "mastered" || tier === "learning" || tier === "struggling") return tier;
  return "unexplored";
}

/** A course with no colour of its own (#74a25d before the tokens, now the ramp's step). */
const COURSE_FALLBACK_COLOR = "var(--sap-400)";

function enrolledToCourse(e: EnrolledCourse): Course {
  return {
    id: e.course_id,
    name: e.nickname || e.course_name,
    code: e.course_code,
    color: e.color || COURSE_FALLBACK_COLOR,
  };
}

function apiNoteToNote(n: ApiNote): Note {
  return {
    id: n.id,
    title: n.title || "",
    body: n.body || "",
    courseId: n.course_id,
    updatedAt: new Date(n.updated_at || now()),
    tags: n.tags || [],
    linkedConcepts: [],
    lastSummary: n.last_summary || null,
  };
}

function apiConceptToConcept(c: ApiLinkedConcept, courseCode: string): Concept {
  return {
    id: c.id,
    name: c.concept_name,
    course: courseCode,
    courseId: c.course_id ?? null,
    mastery: normalizeMastery(c.mastery_tier),
  };
}

/**
 * `NotetakerScreen` reads `?note=<id>` off `useSearchParams`, which App Router
 * requires to sit under a Suspense boundary (the same convention `/quiz` and
 * `/dashboard` use — see their `page.tsx`).
 */
export default function NotetakerPage() {
  return (
    <Suspense fallback={<NotetakerSkeleton />}>
      <NotetakerScreen />
    </Suspense>
  );
}

/**
 * Courses and notes through the read cache (lib/readCache.ts): a revisit
 * shows the list at once. The list is the cached/fresh read until the
 * student changes something here; from their first edit on it is this page's
 * own (autosave keeps the server in step), so a refresh landing mid-edit
 * never replaces what they typed. Linked concepts are kept apart, so loading
 * them is not an edit.
 */
function useNotetakerData(userId: string, userReady: boolean) {
  const u = userReady && userId ? userId : null;
  const coursesRead = useRead(u ? reads.courses(u) : null);
  const notesRead = useRead(u ? reads.notes(u) : null);
  const courses = React.useMemo(
    () => (coursesRead.data?.courses ?? []).map(enrolledToCourse),
    [coursesRead.data],
  );
  const seed = React.useMemo(
    () => (notesRead.data ? (notesRead.data.notes ?? []).map(apiNoteToNote) : null),
    [notesRead.data],
  );
  const [own, setOwn] = React.useState<Note[] | null>(null);
  const setNotes = (update: (prev: Note[]) => Note[]) => setOwn((prev) => update(prev ?? seed ?? []));
  const [conceptsByNote, setConceptsByNote] = React.useState<Record<string, Concept[]>>({});
  const notes = React.useMemo(
    () => (own ?? seed ?? []).map((n) => (conceptsByNote[n.id] ? { ...n, linkedConcepts: conceptsByNote[n.id] } : n)),
    [own, seed, conceptsByNote],
  );
  const [pickedId, setActiveId] = React.useState<string | null>(null);
  const activeId = pickedId && notes.some((n) => n.id === pickedId) ? pickedId : notes[0]?.id ?? null;
  // A failed read is logged and shows the empty state, as before.
  const failed = notesRead.error ?? coursesRead.error;
  React.useEffect(() => {
    if (failed) console.error("Failed to load notetaker data", failed);
  }, [failed]);
  const loading = (notesRead.data === undefined || coursesRead.data === undefined) && !failed;

  return { courses, notes, setNotes, setConceptsByNote, activeId, setActiveId, loading };
}

function NotetakerScreen() {
  const { userId, userReady } = useUser();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isNavHidden = useIsNavHidden();
  const toast = useToast();
  // docs/safety/crisis-support.md: the card a note action's answer carries.
  // A note that matched never blocks its action: the card shows BESIDE the
  // result (`crisis_support_alongside`), or beside an error that carries it.
  const crisis = useCrisisSupport();

  const { courses, notes, setNotes, setConceptsByNote, activeId, setActiveId, loading } =
    useNotetakerData(userId, userReady);
  const [query, setQuery] = React.useState("");
  const [courseFilter, setCourseFilter] = React.useState<string | null>(null);
  const [fullscreen, setFullscreen] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [conceptPickerOpen, setConceptPickerOpen] = React.useState(false);
  const active = notes.find((n) => n.id === activeId) ?? null;

  const courseFor = React.useCallback(
    (id: string): Course =>
      courses.find((c) => c.id === id) ?? {
        id,
        name: "Unknown course",
        code: "—",
        color: "var(--fallback-muted)",
      },
    [courses],
  );

  // `?note=<id>` reopens a specific note by URL — the arrival half of the
  // "Generate quiz" round trip (returnTo: `/notetaker?note=<id>`, §6). Applied
  // once per distinct `note` value, and only once notes have loaded: an id
  // that matches a loaded note becomes active; an id that matches nothing is
  // silently ignored (never traps the page on a blank state).
  const appliedNoteParamRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    const noteParam = searchParams.get("note");
    if (!noteParam || notes.length === 0) return;
    if (appliedNoteParamRef.current === noteParam) return;
    appliedNoteParamRef.current = noteParam;
    if (notes.some((n) => n.id === noteParam)) setActiveId(noteParam);
  }, [searchParams, notes, setActiveId]);

  // Load linked concepts when the active note changes.
  const activeIdForConcepts = active?.id ?? null;
  const activeCourseId = active?.courseId ?? "";
  React.useEffect(() => {
    if (!activeIdForConcepts || !userId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await listNoteConcepts(activeIdForConcepts, userId);
        if (cancelled) return;
        const code = courseFor(activeCourseId).code;
        setConceptsByNote((prev) => ({
          ...prev,
          [activeIdForConcepts]: (res.concepts || []).map((c) => apiConceptToConcept(c, code)),
        }));
      } catch (e) {
        console.error("Failed to load concepts", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeIdForConcepts, activeCourseId, userId, courseFor, setConceptsByNote]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (courseFilter && n.courseId !== courseFilter) return false;
      if (!q) return true;
      const c = courseFor(n.courseId);
      return (
        n.title.toLowerCase().includes(q) ||
        n.body.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, query, courseFilter, courseFor]);

  // Debounced, per-note autosave for title/body/tags (#768): failed saves keep
  // the edit and retry, a deleted note's queued save is cancelled, and the
  // footer status aggregates every note (see lib/notes/useNoteAutosave).
  const {
    status: saveStatus,
    queue: queueSave,
    flush: flushSave,
    cancel: cancelSave,
    retry: retrySave,
  } = useNoteAutosave(userId);

  // Flush pending edits before the active note changes, so switching notes
  // never waits out the debounce on a note the user has left.
  const prevActiveIdRef = React.useRef<string | null>(activeId);
  React.useEffect(() => {
    const prev = prevActiveIdRef.current;
    if (prev && prev !== activeId) void flushSave(prev);
    prevActiveIdRef.current = activeId;
  }, [activeId, flushSave]);

  // Per-note, per-action busy state (#768): each action clears its own flag in
  // `finally`, and an action on note A never locks or relabels note B.
  const [busyByNote, setBusyByNote] = React.useState<Record<string, NoteAction[]>>({});
  const busy: NoteAction | null = active ? (busyByNote[active.id]?.[0] ?? null) : null;
  const runAction = async (
    noteId: string,
    action: NoteAction,
    fn: () => Promise<void>,
  ) => {
    setBusyByNote((prev) => ({ ...prev, [noteId]: [...(prev[noteId] ?? []), action] }));
    try {
      await fn();
    } finally {
      setBusyByNote((prev) => {
        const rest = (prev[noteId] ?? []).filter((a) => a !== action);
        const next = { ...prev };
        if (rest.length) next[noteId] = rest;
        else delete next[noteId];
        return next;
      });
    }
  };

  const updateActive = (patch: Partial<Note>) => {
    if (!active) return;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === active.id ? { ...n, ...patch, updatedAt: new Date(now()) } : n,
      ),
    );
    const apiPatch: Partial<Pick<ApiNote, "title" | "body" | "tags">> = {};
    if (patch.title !== undefined) apiPatch.title = patch.title;
    if (patch.body !== undefined) apiPatch.body = patch.body;
    if (patch.tags !== undefined) apiPatch.tags = patch.tags;
    if (Object.keys(apiPatch).length > 0) queueSave(active.id, apiPatch);
  };

  const createNoteIn = async (courseId: string) => {
    if (!userId) return;
    try {
      const created = await createNoteApi(userId, courseId);
      const fresh = apiNoteToNote(created);
      setNotes((prev) => [fresh, ...prev]);
      setActiveId(fresh.id);
      setPickerOpen(false);
    } catch (e) {
      console.error("Create note failed", e);
    }
  };

  const deleteActive = async () => {
    if (!active || !userId) return;
    const noteId = active.id;
    await runAction(noteId, "delete", async () => {
      // Drop the queued save first so its debounce can't PATCH the note
      // mid-delete; restore it if the delete fails (#768).
      const dropped = cancelSave(noteId);
      try {
        await deleteNoteApi(noteId, userId);
        cancelSave(noteId); // edits typed while the DELETE was in flight
        setNotes((prev) => {
          const next = prev.filter((n) => n.id !== noteId);
          setActiveId(next[0]?.id ?? null);
          return next;
        });
      } catch (e) {
        console.error("Delete failed", e);
        if (dropped) queueSave(noteId, dropped);
      }
    });
  };

  const refreshActiveConcepts = async () => {
    if (!active || !userId) return;
    try {
      const res = await listNoteConcepts(active.id, userId);
      const code = courseFor(active.courseId).code;
      setConceptsByNote((prev) => ({
        ...prev,
        [active.id]: (res.concepts || []).map((c) => apiConceptToConcept(c, code)),
      }));
    } catch (e) {
      console.error("Refresh concepts failed", e);
    }
  };

  // Agent actions read the note server-side, so the latest edits must land
  // first; a failed save aborts the action instead of running on a stale body.
  const saveBeforeAgent = async (noteId: string): Promise<boolean> => {
    if (await flushSave(noteId)) return true;
    toast.error("Couldn't save your latest edits. Check your connection and try again.");
    return false;
  };

  const onSummarize = async () => {
    if (!active || !userId) return;
    const noteId = active.id;
    await runAction(noteId, "summarize", async () => {
      if (!(await saveBeforeAgent(noteId))) return;
      try {
        const res = await summarizeNote(noteId, userId);
        if (crisis.intercept(res) && !res.crisis_support_alongside) return; // no summary was made
        setNotes((prev) =>
          prev.map((n) => (n.id === noteId ? { ...n, lastSummary: res.summary ?? n.lastSummary } : n)),
        );
      } catch (e) {
        console.error("Summarize failed", e);
        crisis.intercept({ crisis_support: crisisSupportInError(e) });
        toast.error(humanizeError(e, "Couldn't summarize this note."));
      }
    });
  };

  const onExtract = async () => {
    if (!active || !userId) return;
    const noteId = active.id;
    await runAction(noteId, "extract", async () => {
      if (!(await saveBeforeAgent(noteId))) return;
      try {
        const res = await extractNoteConcepts(noteId, userId);
        if (crisis.intercept(res) && !res.crisis_support_alongside) return; // nothing was linked
        // spec §13 A125: names held back for giving away an open check's answer
        if (res?.withheld) toast.warn(withheldNotice(res.withheld, "concept"));
        await refreshActiveConcepts();
      } catch (e) {
        console.error("Extract failed", e);
        crisis.intercept({ crisis_support: crisisSupportInError(e) });
        toast.error(humanizeError(e, "Couldn't extract concepts from this note."));
      }
    });
  };

  const onGenerateQuiz = async () => {
    if (!active || !userId) return;
    const noteId = active.id;
    await runAction(noteId, "quiz", async () => {
      if (!(await saveBeforeAgent(noteId))) return;
      try {
        const { concept_node_id } = await generateQuizFromNote(noteId, userId);
        router.push(quizHrefForNote(noteId, concept_node_id));
      } catch (e) {
        console.error("Quiz failed", e);
        toast.error(humanizeError(e, "Couldn't generate a quiz from this note."));
      }
    });
  };

  const onSendToTutor = async () => {
    if (!active || !userId) return;
    const noteId = active.id;
    await runAction(noteId, "tutor", async () => {
      if (!(await saveBeforeAgent(noteId))) return;
      try {
        const res = await sendNoteToTutor(noteId, userId);
        // `note` names the note, so a start on its title unchanged is screened
        // as the student's stored material, not as a topic they typed
        // (docs/safety/crisis-support.md): the card shows beside the session.
        const open = () => router.push(noteTutorHref(res, noteId, active.linkedConcepts)); // K05
        // Beside a result, the tutor opens once the card is closed, told the
        // card was shown so its start does not pop the same one up again; a
        // card that stands in for the result opens nothing.
        const openAfterCard = () => { markNoteCardShown(noteId); open(); };
        if (crisis.intercept(res, res.crisis_support_alongside ? openAfterCard : undefined)) return;
        open();
      } catch (e) {
        console.error("Send to tutor failed", e);
        crisis.intercept({ crisis_support: crisisSupportInError(e) });
        toast.error(humanizeError(e, "Couldn't send this note to the tutor."));
      }
    });
  };

  const onLinkConcept = async (conceptNodeId: string) => {
    if (!active || !userId) return;
    try {
      await linkNoteConcept(active.id, userId, conceptNodeId);
      await refreshActiveConcepts();
      setConceptPickerOpen(false);
    } catch (e) {
      console.error("Link concept failed", e);
    }
  };

  const onUnlinkConcept = async (conceptNodeId: string) => {
    if (!active || !userId) return;
    try {
      await unlinkNoteConcept(active.id, userId, conceptNodeId);
      await refreshActiveConcepts();
    } catch (e) {
      console.error("Unlink concept failed", e);
    }
  };

  const onAddTag = (tag: string) => {
    if (!active) return;
    const trimmed = tag.trim();
    if (!trimmed || active.tags.includes(trimmed)) return;
    updateActive({ tags: [...active.tags, trimmed] });
  };

  const onRemoveTag = (tag: string) => {
    if (!active) return;
    updateActive({ tags: active.tags.filter((t) => t !== tag) });
  };

  React.useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  // Escape anywhere on the page closes an open picker, even with focus
  // outside it (the Dialog itself handles Escape from inside). An Esc the
  // concept search spent clearing its text is `defaultPrevented`: React's
  // root listener sits on `document` too, so its stopPropagation can't keep
  // this one from running.
  React.useEffect(() => {
    if (!pickerOpen && !conceptPickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setPickerOpen(false);
        setConceptPickerOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pickerOpen, conceptPickerOpen]);


  if (!userReady || loading) {
    return <NotetakerSkeleton />;
  }

  if (!active) {
    return renderEmptyState({
      courses,
      pickerOpen,
      onOpenPicker: () => setPickerOpen(true),
      onPick: createNoteIn,
      onClosePicker: () => setPickerOpen(false),
    });
  }

  return (
    <div className="flex flex-col h-full">
      <div style={layoutRowStyle(fullscreen)}>
        {/* A collapsed pane is `inert`, not just aria-hidden: its controls stay
            in the DOM for the width transition, and inert also takes them out
            of the tab order (aria-hidden alone left them focusable; spec §13
            A135). */}
        <div style={notesListRailStyle(fullscreen)} inert={fullscreen}>
          <NotesList
            notes={filtered}
            totalCount={notes.length}
            courses={courses}
            activeId={active.id}
            courseFor={courseFor}
            query={query}
            onQueryChange={setQuery}
            courseFilter={courseFilter}
            onCourseFilterChange={setCourseFilter}
            onSelect={setActiveId}
            onCreate={() => setPickerOpen(true)}
          />
        </div>

        <div
          className="flex-1 min-w-0 flex justify-center"
        >
          <div style={editorFrameStyle(fullscreen)}>
            <NoteEditor
              note={active}
              onChange={updateActive}
              saveStatus={saveStatus}
              onRetrySave={retrySave}
              fullscreen={fullscreen}
              onToggleFullscreen={() => setFullscreen((f) => !f)}
            />
          </div>
        </div>

        <div style={noteDetailRailStyle(fullscreen)} inert={fullscreen}>
          <NoteDetail
            note={active}
            course={courseFor(active.courseId)}
            busy={busy}
            onSummarize={onSummarize}
            onExtract={onExtract}
            onGenerateQuiz={isNavHidden("/quiz") ? null : onGenerateQuiz}
            onSendToTutor={isNavHidden("/learn") ? null : onSendToTutor}
            onOpenConceptPicker={() => setConceptPickerOpen(true)}
            onUnlinkConcept={onUnlinkConcept}
            onAddTag={onAddTag}
            onRemoveTag={onRemoveTag}
            onDelete={deleteActive}
          />
        </div>

        <div style={chatRailStyle(fullscreen)} inert={!fullscreen}>
          {/* Keyed per note: switching notes starts a fresh thread + composer. */}
          <AIChatPanel key={active.id} noteId={active.id} userId={userId} />
        </div>
      </div>

      {pickerOpen && (
        <CoursePickerModal
          courses={courses}
          onPick={createNoteIn}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {conceptPickerOpen && userId && (
        <ConceptPickerModal
          userId={userId}
          courseId={active.courseId}
          alreadyLinkedIds={new Set(active.linkedConcepts.map((c) => c.id))}
          onPick={onLinkConcept}
          onClose={() => setConceptPickerOpen(false)}
        />
      )}
      {crisis.dialog}
    </div>
  );
}

/**
 * The no-notes screen. A plain render helper rather than a component, so the
 * element tree (and its reconciliation against the editor layout once the
 * first note exists) is exactly what the inline branch rendered.
 */
function renderEmptyState({
  courses,
  pickerOpen,
  onOpenPicker,
  onPick,
  onClosePicker,
}: {
  courses: Course[];
  pickerOpen: boolean;
  onOpenPicker: () => void;
  onPick: (courseId: string) => void;
  onClosePicker: () => void;
}) {
  return (
    <>
      <div
        className="flex flex-col h-full p-8 gap-3"
      >
        <div className="flex w-full items-center justify-between gap-4"><div className="label-micro">Notetaker</div></div>
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-3">
        <h2
          className="h-serif m-0 text-[28px] font-medium tracking-[-0.015em]"
        >
          No notes yet
        </h2>
        <p
          className="m-0 max-w-105 text-text-dim text-base leading-[1.6]"
        >
          Pick a course to start — Sapling will link the concepts you write to its
          knowledge graph.
        </p>
        <button
          type="button"
          onClick={onOpenPicker}
          className="btn btn--primary mt-2"
          disabled={courses.length === 0}
        >
          <Icon name="plus" size={13} /> Create your first note
        </button>
        {courses.length === 0 && (
          <p className="m-0 text-sm text-text-muted">
            Add a course first to start taking notes.
          </p>
        )}
        </div>
      </div>
      {pickerOpen && (
        <CoursePickerModal
          courses={courses}
          onPick={onPick}
          onClose={onClosePicker}
        />
      )}
    </>
  );
}

function CoursePickerModal({
  courses,
  onPick,
  onClose,
}: {
  courses: Course[];
  onPick: (courseId: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onClose={onClose} padding="0" width="520px" zIndex={200} showCloseButton={false} labelledBy="course-picker-title">
      <div className="overflow-hidden">
        <div
          className="pt-5 px-6 pb-3 border-b border-b-border"
        >
          <div className="label-micro mb-1.5">
            New note
          </div>
          <h2
            id="course-picker-title"
            className="h-serif m-0 text-2xl font-medium tracking-[-0.01em]"
          >
            Which course is this for?
          </h2>
          <p className="mt-1.5 mx-0 mb-0 text-md text-text-dim">
            Pick a course so Sapling can link concepts to the right knowledge graph.
          </p>
        </div>

        <div className="p-2.5 flex flex-col gap-1">
          {courses.length === 0 ? (
            <div
              className="py-5 px-3.5 text-sm text-text-muted text-center"
            >
              No courses enrolled yet.
            </div>
          ) : (
            courses.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onPick(c.id)}
                className="flex items-center gap-3 py-3 px-3.5 rounded-md border border-border bg-bg-panel cursor-pointer text-left [transition:background_var(--dur-fast)_var(--ease)]"
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = "var(--bg-soft)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = "var(--bg-panel)";
                }}
              >
                <span
                  className="w-3 h-3 rounded-[50%] shrink-0" style={{ background: c.color }}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-base font-semibold text-text">
                    {c.name}
                  </div>
                  <div
                    className="mono text-xs text-text-muted mt-0.5"
                  >
                    {c.code}
                  </div>
                </div>
                <Icon name="chev" size={13} />
              </button>
            ))
          )}
        </div>

        <div
          className="py-3 px-4 border-t border-t-border flex justify-between items-center bg-bg-subtle"
        >
          <span className="text-sm text-text-muted">
            You can change this later.
          </span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function ConceptPickerModal({
  userId,
  courseId,
  alreadyLinkedIds,
  onPick,
  onClose,
}: {
  userId: string;
  courseId: string;
  alreadyLinkedIds: Set<string>;
  onPick: (conceptNodeId: string) => void;
  onClose: () => void;
}) {
  const [nodes, setNodes] = React.useState<GraphNode[] | null>(null);
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getGraph(userId);
        if (cancelled) return;
        const filtered = (res.nodes || []).filter(
          (n) => !n.is_subject_root && (!courseId || n.course_id === courseId),
        );
        setNodes(filtered);
      } catch (e) {
        console.error("Graph load failed", e);
        if (!cancelled) setNodes([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, courseId]);

  const visible = React.useMemo(() => {
    if (!nodes) return [];
    const q = query.trim().toLowerCase();
    return nodes.filter((n) => {
      if (alreadyLinkedIds.has(n.id)) return false;
      if (!q) return true;
      return n.concept_name.toLowerCase().includes(q);
    });
  }, [nodes, query, alreadyLinkedIds]);

  return (
    <Dialog open onClose={onClose} padding="0" width="520px" zIndex={200} showCloseButton={false} labelledBy="concept-picker-title">
      <div className="overflow-hidden flex flex-col max-h-[80vh]">
        <div
          className="pt-5 px-6 pb-3 border-b border-b-border"
        >
          <div className="label-micro mb-1.5">
            Link concept
          </div>
          <h2
            id="concept-picker-title"
            className="h-serif m-0 text-2xl font-medium tracking-[-0.01em]"
          >
            Pick a concept to link
          </h2>
          <p className="mt-1.5 mx-0 mb-0 text-md text-text-dim">
            From your knowledge graph for this course.
          </p>
        </div>

        <div className="py-2.5 px-3.5 border-b border-b-border">
          <SearchField
            value={query}
            onChange={setQuery}
            label="Search concepts to link"
            placeholder="Search concepts…"
            size="sm"
            autoFocus
            testid="notes-concept-search"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2.5">
          {nodes === null ? (
            <div
              className="py-5 px-3.5 text-sm text-text-muted text-center"
            >
              Loading…
            </div>
          ) : visible.length === 0 ? (
            <div
              className="py-5 px-3.5 text-sm text-text-muted text-center"
            >
              No matching concepts.
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {visible.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onPick(n.id)}
                  className="flex items-center gap-2.5 py-2.5 px-3 rounded-md border border-border bg-bg-panel cursor-pointer text-left [transition:background_var(--dur-fast)_var(--ease)]"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "var(--bg-soft)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "var(--bg-panel)";
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-[50%] shrink-0" style={{ background:
                        MASTERY_COLOR[normalizeMastery(n.mastery_tier)] }}
                  />
                  <span className="flex-1 text-md text-text">
                    {n.concept_name}
                  </span>
                  <span
                    className="mono text-sm text-text-muted"
                  >
                    {sentenceCase(n.mastery_tier)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          className="py-3 px-4 border-t border-t-border flex justify-end bg-bg-subtle"
        >
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Dialog>
  );
}

type ChatMessage = { role: "user" | "ai"; text: string; crisis?: CrisisSupport };

function AIChatPanel({ noteId, userId }: { noteId: string; userId: string }) {
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // Stale-reply guard (#768). The parent keys this panel on the note id, so a
  // note switch mounts a fresh thread; this ref additionally pins which note a
  // reply belongs to, and is cleared on unmount / note change, so a reply (or
  // failure) for a note that is no longer showing is dropped, never appended
  // to another note's thread.
  const currentNoteRef = React.useRef<string | null>(noteId);
  React.useEffect(() => {
    currentNoteRef.current = noteId;
    return () => {
      currentNoteRef.current = null;
    };
  }, [noteId]);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, error]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending || !userId) return;
    const sentFor = noteId;
    setMessages((prev) => [...prev, { role: "user", text }]);
    setInput("");
    setError(null);
    setSending(true);
    try {
      const res = await noteChat(sentFor, userId, text);
      if (currentNoteRef.current !== sentFor) return;
      // docs/safety/crisis-support.md: the card instead of a reply (a typed
      // crisis message), or beside the reply (the note itself matched).
      const crisis = crisisSupportIn(res);
      const reply: ChatMessage = { role: "ai", text: res.reply };
      setMessages((prev) => [
        ...prev,
        ...(crisis ? [{ role: "ai" as const, text: "", crisis }] : []),
        ...(!crisis || res.crisis_support_alongside ? [reply] : []),
      ]);
    } catch (e) {
      console.error("Chat failed", e);
      if (currentNoteRef.current !== sentFor) return;
      const crisis = crisisSupportInError(e);
      // An error state, not a fake AI reply: take the unanswered question back
      // out of the thread and return it to the composer so it can be resent.
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        const kept = last && last.role === "user" && last.text === text ? prev.slice(0, -1) : prev;
        return crisis ? [...kept, { role: "ai", text: "", crisis }] : kept;
      });
      setInput((cur) => (cur ? cur : text));
      setError("Sorry — something went wrong. Try again?");
    } finally {
      if (currentNoteRef.current === sentFor) setSending(false);
    }
  };

  return (
    <aside
      className="flex flex-col h-full bg-bg-panel border border-border rounded-lg shadow-sm overflow-hidden"
    >
      <div
        className="py-3.5 px-4 border-b border-b-border flex items-center gap-2"
      >
        <Icon name="sparkle" size={13} />
        <span className="label-micro">Quick questions</span>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto py-3.5 px-4 flex flex-col gap-2.5"
      >
        {messages.length === 0 ? (
          <div
            className="text-sm text-text-muted leading-[1.6]"
          >
            Ask Sapling anything about what you&apos;re writing — clarify a concept,
            check a definition, or surface related ideas.
          </div>
        ) : (
          messages.map((m, i) => m.crisis ? (
            <CrisisSupportCard key={i} support={m.crisis} />
          ) : (
            <div
              key={i}
              className={cn("max-w-[85%] py-2 px-[11px] rounded-md text-md leading-[1.5] whitespace-pre-wrap", m.role === "user" ? "self-end" : "self-start", m.role === "user" ? "bg-accent-soft" : "bg-bg-subtle", m.role === "user" ? "text-accent" : "text-text")}
            >
              {m.text}
            </div>
          ))
        )}
        {sending && (
          <div
            className="self-start text-sm text-text-muted italic"
          >
            Sapling is thinking…
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="self-stretch flex items-center gap-1.5 py-2 px-[11px] rounded-md border border-state-struggle text-state-struggle text-sm leading-[1.5]"
          >
            <Icon name="x" size={11} />
            {error}
          </div>
        )}
      </div>

      <div
        className="p-2.5 border-t border-t-border flex gap-1.5"
      >
        <input
          value={input}
          maxLength={CHAT_MESSAGE_MAX}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Ask a quick question…"
          disabled={sending}
          className="flex-1 min-w-0 py-2 px-2.5 text-md font-sans bg-bg-input border border-border rounded-sm text-text"
        />
        <button
          type="button"
          onClick={send}
          className="btn btn--sm btn--primary shrink-0"
          disabled={!input.trim() || sending}
        >
          <Icon name="bolt" size={12} />
        </button>
      </div>
    </aside>
  );
}
