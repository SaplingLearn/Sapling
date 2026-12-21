"use client";

import React from "react";
import { Icon } from "./Icon";
import { useToast } from "./ToastProvider";
import Dialog from "./Dialog";
import { SearchField } from "@/components/ui/SearchField";
import { useConfirm } from "@/lib/useConfirm";
import { CustomCourseForm } from "./CustomCourseForm";
import { OwnCourseEditor, type ConfirmedCourse } from "./OwnCourseEditor";
import { useCrisisSupport } from "./safety/CrisisSupportCard";
import {
  addCourse,
  addCustomCourse,
  deleteCourse,
  updateCourseColor,
  onboardingCoursesSearch,
  type EnrolledCourse,
  type OnboardingCourse,
  type SemestersResponse,
} from "@/lib/api";
import { addTermLabel, loadSemesters, resolveTerms, semesterTabLabels } from "@/lib/semesters";
import { useActiveSemester, distinctTerms, courseInTerm } from "@/lib/useActiveSemester";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { refreshOwnSchool, showCatalog, useOwnSchoolName } from "@/lib/useOwnSchoolName";
import { humanizeError } from "@/lib/errorMessage";
import { cn } from "@/lib/cn";

/** The course colours a student picks from: these eight and no others
 *  (owner, 2026-12-06), each ≥3:1 as a course dot on --bg, --bg-panel,
 *  --bg-subtle and a hovered row's --bg-soft (Ochre was #b4862c, 2.91:1 on
 *  --bg-subtle; #a77c29 is the least darkening of its hue that clears
 *  --bg-soft, 3.04:1). A colour stored before the picker was limited still
 *  shows as stored; it just matches no swatch. */
/** The crisis-support card over this dialog (z 200). */
const CRISIS_Z = 300;

const COURSE_COLORS = [
  { hex: "#4e873c", name: "Green" }, { hex: "#3e6f8a", name: "Blue" },
  { hex: "#b4562c", name: "Rust" }, { hex: "#7b4b99", name: "Purple" },
  { hex: "#a77c29", name: "Ochre" }, { hex: "#a8456b", name: "Rose" },
  { hex: "#3a7f77", name: "Teal" }, { hex: "#3f3b31", name: "Charcoal" },
] as const;

interface Props {
  open: boolean;
  userId: string;
  courses: EnrolledCourse[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

export function ManageCoursesModal({ open, userId, courses, onClose, onChanged }: Props) {
  const toast = useToast();
  const [activeSemester, setActiveSemester] = useActiveSemester();
  // The term list, asked for once per open (shared and cached in
  // lib/semesters.ts). Until it lands, or if it fails, the modal works off
  // the student's own terms alone, as it did before.
  const [termList, setTermList] = React.useState<SemestersResponse | null>(null);
  React.useEffect(() => {
    if (!open) return;
    let stale = false;
    loadSemesters().then(
      data => { if (!stale) setTermList(data); },
      () => { if (!stale) setTermList(null); },
    );
    return () => { stale = true; };
  }, [open]);
  const resolved = React.useMemo(() => resolveTerms(termList), [termList]);
  // Held terms plus the ones still open for enrollment, so an upcoming term
  // has a tab before the student holds a course in it.
  const terms = React.useMemo(
    () => semesterTabLabels(distinctTerms(courses), resolved),
    [courses, resolved],
  );
  // Empty stored value = "All semesters" (the default): no term filter, and
  // every surface fetches unscoped. A term only scopes once the user picks it
  // here — the choice persists via the shared hook.
  const activeTerm = activeSemester;
  // Where an added course lands: the tab being viewed, or the enroll term
  // when that tab is "All semesters" or a term that has ended.
  const addTerm = addTermLabel(activeTerm, resolved);
  // A student who typed their own school and holds no catalog course has no
  // catalog here: only their own courses. Unknown = the catalog, as before.
  const catalog = showCatalog(useOwnSchoolName(userId, open), courses);
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<OnboardingCourse[]>([]);
  const [loading, setLoading] = React.useState(false);

  // Latest query wins (#769). Clearing the debounce timer only stops a search
  // that hasn't been SENT; one already in flight for an older query could
  // land after the newer one and replace its results (and its finally could
  // clear the newer search's spinner). The cleanup cancels it.
  const searchReq = useLatestRequest();
  React.useEffect(() => {
    if (!open || !catalog) return;
    const run = searchReq.begin();
    const t = setTimeout(() => {
      setLoading(true);
      onboardingCoursesSearch(query)
        .then(r => { if (run.isCurrent()) setResults(r.courses ?? []); })
        .catch(() => { if (run.isCurrent()) setResults([]); })
        .finally(() => { if (run.isCurrent()) setLoading(false); });
    }, 200);
    return () => {
      clearTimeout(t);
      searchReq.cancel();
    };
  }, [query, open, catalog, searchReq]);

  const enrolledIds = React.useMemo(() => new Set(courses.map(c => c.course_id)), [courses]);
  const enrolledTermById = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const c of courses) m.set(c.course_id, c.term);
    return m;
  }, [courses]);

  // Course id whose add request is in flight; disables the Add buttons so a
  // double-click can't race two enrollments for the same course.
  const [addingId, setAddingId] = React.useState<string | null>(null);

  const handleAdd = async (course: OnboardingCourse) => {
    if (addingId) return;
    setAddingId(course.id);
    try {
      const color = COURSE_COLORS[courses.length % COURSE_COLORS.length].hex;
      // Enroll into the term the add area names (addTerm). Undefined (no
      // term list and no tab picked) → the backend picks its enroll term.
      const res = await addCourse(userId, course.id, color, undefined, addTerm);
      if (res.already_existed) {
        // The no-retake rule caught an enrollment this list didn't know about
        // (e.g. added from another tab/device). Nothing was created, so don't
        // claim success.
        toast.info(res.term ? `Already taken in ${res.term}` : "Already taken");
      } else {
        toast.success(`Added ${course.course_code || course.course_name}`);
      }
      // A catalog course can give the student a listed school.
      refreshOwnSchool(userId);
      await onChanged();
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't add that course. Try again."));
    } finally {
      setAddingId(null);
    }
  };

  // "Add your own course": made private to the student, enrolled like a catalog add.
  // docs/safety/crisis-support.md: a typed course the crisis screen flagged is
  // not added; its card shows over this dialog (rendered beside it).
  const crisis = useCrisisSupport({ zIndex: CRISIS_Z });
  const { intercept } = crisis;
  const handleAddCustom = async (code: string, name: string, credits: number | null): Promise<boolean> => {
    if (addingId) return false;
    setAddingId("custom");
    try {
      const color = COURSE_COLORS[courses.length % COURSE_COLORS.length].hex;
      const res = await addCustomCourse(userId, { course_code: code, course_name: name, color, term: addTerm, credits });
      // Flagged: nothing was saved and the fields keep what was typed.
      if (intercept(res) || res.course_id === null) return false;
      const label = code || name;
      if (res.already_existed) toast.info(res.term ? `${label} is already in ${res.term}` : `${label} is already in your courses`);
      else toast.success(`Added ${label}`);
      await onChanged();
      return true;
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't add that course. Try again."));
      return false;
    } finally {
      setAddingId(null);
    }
  };

  return (
    <>
    <Dialog open={open} onClose={onClose} labelledBy="manage-courses-title" width="620px" padding="0" zIndex={200} showCloseButton={false}>
      <div className="max-h-[80vh] overflow-hidden flex flex-col">
        <div className="flex justify-between items-center py-4 px-5 border-b border-b-border">
          <div id="manage-courses-title" className="h-serif text-[20px]">Courses & Semesters</div>
          <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Close">
            <Icon name="x" size={14} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          <div className="label-micro mb-2">Semester</div>
          {terms.length === 0 ? (
            <div className="text-sm text-text-muted mb-4">
              No semesters yet — add a course below.
            </div>
          ) : (
            <div className="flex gap-1.5 flex-wrap mb-4">
              {/* "All semesters" is the default (empty stored value); clicking
                  it clears the stored term so every surface goes unscoped. */}
              <button
                onClick={() => setActiveSemester("")}
                className={cn("btn btn--sm", "border border-border", activeTerm === "" ? "bg-accent-soft" : "bg-bg-panel", activeTerm === "" ? "text-accent" : "text-text-dim")}
                aria-pressed={activeTerm === ""}
              >
                All semesters
              </button>
              {terms.map((t) => (
                <button
                  key={t}
                  onClick={() => setActiveSemester(t)}
                  className={cn("btn btn--sm", "border border-border", t === activeTerm ? "bg-accent-soft" : "bg-bg-panel", t === activeTerm ? "text-accent" : "text-text-dim")}
                  aria-pressed={t === activeTerm}
                >
                  {t}
                </button>
              ))}
            </div>
          )}

          <div className="label-micro mb-2">
            {activeTerm ? `Courses · ${activeTerm}` : "Your courses"}
          </div>
          <div className="flex flex-col gap-2 mb-5">
            {courses.filter((c) => courseInTerm(c, activeTerm)).length === 0 && (
              <div className="text-sm text-text-muted">
                No courses in this semester yet.
              </div>
            )}
            {courses
              .filter((c) => courseInTerm(c, activeTerm))
              .map((c) => (
                <EnrolledRow
                  key={c.course_id}
                  userId={userId}
                  course={c}
                  // Remove drops the enrollment for the tab being viewed (or,
                  // under "All semesters", the course's representative term)
                  // — never every term's, which wiped past gradebooks (#766).
                  dropTerm={activeTerm || c.term}
                  onChanged={onChanged}
                  onCrisis={intercept}
                />
              ))}
          </div>

          {catalog && (
            <>
          <div className="label-micro mb-2">Add a course</div>
          {addTerm && (
            <div className="text-xs text-text-muted mb-2" data-testid="manage-courses-add-term">
              Adding to {addTerm}
            </div>
          )}
          <SearchField
            autoFocus
            testid="manage-courses-search"
            label="Search courses"
            value={query}
            onChange={setQuery}
            placeholder="Search by code or name (e.g. MATH 242)"
            className="mb-2.5"
          />
          {/* Fixed height: "Searching…" swapping in for the results must not
              resize the modal (it made the whole card jump as it opened). */}
          <div className="border border-border rounded-sm h-55 overflow-y-auto">
            {loading && <div className="p-3 text-sm text-text-muted">Searching…</div>}
            {!loading && results.length === 0 && (
              <div className="p-3 text-sm text-text-muted">No matches.</div>
            )}
            {!loading && results.map(c => {
              const enrolled = enrolledIds.has(c.id);
              return (
                <div
                  key={c.id}
                  className="flex items-center justify-between py-2 px-3 border-b border-b-border text-md"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{c.course_code || c.course_name}</div>
                    {c.course_code && <div className="text-xs text-text-muted">{c.course_name}</div>}
                  </div>
                  <button
                    className="btn btn--sm"
                    disabled={enrolled || addingId !== null}
                    onClick={() => handleAdd(c)}
                    title={enrolled ? "A course can only be taken once across semesters" : undefined}
                  >
                    {enrolled
                      ? `Already taken${enrolledTermById.get(c.id) ? ` · ${enrolledTermById.get(c.id)}` : ""}`
                      : addingId === c.id
                        ? "Adding…"
                        : <><Icon name="plus" size={12} /> Add</>}
                  </button>
                </div>
              );
            })}
          </div>

            </>
          )}

          <div className={catalog ? "border-t border-t-border mt-5 pt-4" : undefined}>
            <div className="label-micro mb-1" id="manage-courses-custom-title">Add your own course</div>
            {!catalog && addTerm && (
              <div className="text-xs text-text-muted mb-1">Adding to {addTerm}</div>
            )}
            <p className="text-xs text-text-muted mt-0 mb-2" data-testid="manage-courses-custom-note">
              {catalog ? "Not in the search? Add it yourself. " : ""}
              It&apos;s private to you: classmates can&apos;t see or join it.
            </p>
            <div role="group" aria-labelledby="manage-courses-custom-title">
              <CustomCourseForm
                testidPrefix="manage-courses-custom"
                onAdd={handleAddCustom}
                withCredits
                disabled={addingId !== null}
                addLabel="Add course"
              />
            </div>
          </div>
        </div>
      </div>
    </Dialog>
    {crisis.dialog}
    </>
  );
}

function EnrolledRow({
  userId, course: fromList, dropTerm, onChanged, onCrisis,
}: {
  userId: string;
  course: EnrolledCourse;
  dropTerm?: string;
  onChanged: () => Promise<void> | void;
  onCrisis?: (response: unknown) => boolean;
}) {
  const toast = useToast();
  // What an edit saved, shown until the list itself brings new values: a
  // refresh that failed must not leave the old ones as the next edit's start.
  const [confirmed, setConfirmed] = React.useState<ConfirmedCourse | null>(null);
  React.useEffect(
    () => setConfirmed(null),
    [fromList.course_code, fromList.course_name, fromList.credits, fromList.description],
  );
  const course = confirmed ? { ...fromList, ...confirmed } : fromList;
  const [color, setColor] = React.useState(course.color);
  React.useEffect(() => setColor(course.color), [course.color]);
  const current = color?.toLowerCase();

  const choose = async (hex: string) => {
    if (hex === current) return;
    const was = color;
    setColor(hex);
    try {
      await updateCourseColor(userId, course.course_id, hex);
      toast.success("Color updated");
      await onChanged();
    } catch (err) {
      setColor(was);
      toast.error(humanizeError(err, "Couldn't save that change. Try again."));
    }
  };

  const doDelete = async () => {
    try {
      await deleteCourse(userId, course.course_id, dropTerm || undefined);
      toast.success(`Removed ${course.course_code || course.course_name}`);
      // Dropping a catalog course can take the student's listed school away.
      if (!course.custom) refreshOwnSchool(userId);
      await onChanged();
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't save that change. Try again."));
    }
  };

  const del = useConfirm(doDelete);

  // A course of the student's own can be edited in place.
  const [editing, setEditing] = React.useState(false);
  const editRef = React.useRef<HTMLButtonElement>(null);
  const editorId = React.useId();
  const closeEditor = () => {
    setEditing(false);
    // The form that had focus is gone: back to the Edit that opened it.
    requestAnimationFrame(() => editRef.current?.focus());
  };

  return (
    <div className="border border-border rounded-sm bg-bg-subtle">
    <div
      className="flex items-center gap-2.5 py-2 px-2.5"
    >
      <span
        aria-hidden
        className="block w-6 h-6 shrink-0 rounded-[50%] border border-border-strong" style={{ background: color || "var(--bg-soft)" }}
      />
      <div className="flex-1 min-w-0">
        <div className="text-md font-medium">{course.course_code || course.course_name}</div>
        <div className="text-xs text-text-muted">
          {course.course_code ? `${course.course_name} · ` : ""}{course.node_count} concepts
          {course.credits != null && ` · ${course.credits} credit${course.credits === 1 ? "" : "s"}`}
          {course.custom && " · Private to you"}
        </div>
      </div>
      <div role="group" aria-label={`Color for ${course.course_name}`} className="flex shrink-0 gap-1">
        {COURSE_COLORS.map(({ hex, name }) => (
          <button
            key={hex}
            type="button"
            aria-label={name}
            aria-pressed={hex === current}
            title={name}
            onClick={() => void choose(hex)}
            className="size-4.5 rounded-full p-0 border-0 outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-text"
            style={{ background: hex }}
          />
        ))}
      </div>
      {course.custom && (
        <button
          ref={editRef}
          type="button"
          className="btn btn--ghost btn--sm"
          data-testid={`manage-courses-edit-${course.course_id}`}
          aria-expanded={editing}
          aria-controls={editorId}
          aria-label={`Edit ${course.course_code || course.course_name}`}
          onClick={() => setEditing(e => !e)}
        >
          <Icon name="pencil" size={12} /> Edit
        </button>
      )}
      <button
        onClick={del.trigger}
        className={`btn btn--sm ${del.armed ? "btn--danger" : "btn--ghost"}`}
        style={del.armed ? { background: "var(--err-soft)", color: "var(--err)" } : undefined}
        title={del.armed ? "Click again to confirm" : "Remove course"}
      >
        {del.armed ? "Click again" : <Icon name="x" size={12} />}
      </button>
    </div>
    <div id={editorId}>
      {editing && (
        <OwnCourseEditor userId={userId} course={course} onDone={closeEditor} onChanged={onChanged} onSaved={setConfirmed} onCrisis={onCrisis} />
      )}
    </div>
    </div>
  );
}
