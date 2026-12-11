"use client";
import React from "react";

import { DocumentUploadModal } from "@/components/DocumentUploadModal";
import { Skeleton } from "@/components/Skeleton";
import { StudyModal } from "@/components/study/StudyModal";
import { Button } from "@/components/ui";
import { Switch } from "@/components/ui/Switch";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";
import type { Depth, GuideCard, Goal } from "@/lib/studyGuide/types";

import { DepthField, GoalField } from "./ChoiceFields";
import { ExistingGuideBanner } from "./ExistingGuideBanner";
import { FIELD_NOTE, Field, TEXT_ACTION } from "./Field";
import { GuideGlyph } from "./GuideGlyphs";
import { guideFor } from "./guideMatch";
import { MaterialTiles } from "./MaterialTiles";
import { pickOf, scopeKey, scopeName, type MaterialPick } from "./newGuideModel";
import { PlannedOutline } from "./PlannedOutline";
import { ClassField, ScopeTiles } from "./ScopeFields";
import { useCreateGuide } from "./useCreateGuide";
import { useGuides } from "./useGuides";
import { useNewGuide, type InitialChoices, type NewGuide, type NewGuideInput } from "./useNewGuide";
import { usePlan, type PlanState } from "./usePlan";

const HISTORY_LABEL = "Use my quiz history and mastery";

/** The choices a Generate was pressed with (the Study hub keeps them for next time). */
export interface GuideChoices {
  goal: Goal;
  depth: Depth;
  useHistory: boolean;
  materials: MaterialPick;
}

export interface NewGuideModalProps {
  userId: string;
  /** The student's courses in the term the dialog is for. */
  courses: EnrolledCourse[];
  /** The course list has answered. */
  coursesReady: boolean;
  /** The course list could not be read. */
  coursesFailed: boolean;
  /** Reads the course list again. */
  onRetryCourses: () => void;
  /** The term's label, "" when no term is picked. */
  semester: string;
  initialTarget?: NewGuideInput["initialTarget"];
  initialChoices?: InitialChoices;
  /** The class is the caller's (the Study hub's course): the header names it
   *  and there is no Class field. Otherwise the Class field picks it. */
  fixedClass?: boolean;
  onClose: () => void;
  /** The guide's row exists: the reader takes it from here. */
  onCreated: (guideId: string) => void;
  /** The guide's row was created after the dialog closed: it exists, unopened. */
  onCreatedLater: () => void;
  /** Generate was pressed with these choices (before the guide is created). */
  onGenerate?: (choices: GuideChoices) => void;
  /** Opens a guide that already exists for the chosen scope (the banner). */
  onContinue: (guideId: string) => void;
  /** The student's guides, when the caller has them (the Study Guides page);
   *  left out, the dialog reads them through the read cache. */
  guides?: GuideCard[];
  /** The testid of the dialog's frame, for a caller that names it (the hub's `study-setup-guide`). */
  testId?: string;
}

/** "CS101 · Intro to CS": the class the guide is for, as the header says it. */
const courseLine = (course: EnrolledCourse | undefined) =>
  course ? [course.course_code, course.course_name].filter(Boolean).join(" · ") : "";

/**
 * New study guide: what it is for, how it should read and what it is written
 * from, beside the outline those choices plan. The same dialog on the Study
 * Guides page and over the Study hub (setup/guide.tsx). Mounted while open,
 * so every opening starts from its initial choices.
 */
export function NewGuideModal(props: NewGuideModalProps) {
  const { userId, courses, semester, initialTarget, initialChoices, fixedClass = false, onClose, onCreated, onCreatedLater } = props;
  const guide = useNewGuide({ userId, courses, semester, initialTarget, initialChoices });
  const plan = usePlan(userId, guide.request);
  const create = useCreateGuide(userId, onCreated, onCreatedLater);
  const [uploading, setUploading] = React.useState(false);
  // With a fixed class, the class is on its way until the course list is in;
  // if it could not be read, or does not hold that class, the Class field is
  // back as the fallback.
  const listAnswered = props.coursesReady || props.coursesFailed;
  const loading = guide.loading || (fixedClass && !guide.course && !listAnswered);
  const pickClass = !fixedClass || (!guide.course && listAnswered);

  const generate = () => {
    const { request, form } = guide;
    if (!request) return;
    props.onGenerate?.({
      goal: form.goal, depth: form.depth, useHistory: form.useHistory,
      materials: pickOf(form.materialIds, form.scope, guide.materials),
    });
    void create.submit(request);
  };

  return (
    <>
      <StudyModal open onClose={onClose} label="New study guide" width={1040} maxHeight={852} top={24} gap={0}>
        <div data-testid={props.testId} className="-mx-6 -my-5.5 flex min-h-0 flex-col">
          <div data-testid="guide-new-dialog" className="flex min-h-0 flex-col">
            <Header course={guide.course} onClose={onClose} />
            <div className="flex min-h-0 flex-1 flex-wrap gap-6 overflow-auto px-5.5 py-5">
              <Form {...props} guide={guide} plan={plan} loading={loading} pickClass={pickClass} onUpload={() => setUploading(true)} />
              <aside className="flex min-w-0 grow basis-70 flex-col gap-3">
                <PlannedOutline ready={guide.request !== null} loading={loading} state={plan} />
              </aside>
            </div>
            <footer className="flex flex-wrap items-center gap-3 border-t border-border bg-ink-0 px-5.5 py-3.5">
              {create.error ? (
                <p className="m-0 min-w-50 flex-1 text-md text-err" role="alert" data-testid="guide-new-error">{create.error}</p>
              ) : (
                <span aria-live="polite" className="min-w-50 flex-1 text-md text-text-dim">{summary(guide)}</span>
              )}
              <Button variant="ghost" data-testid="guide-new-cancel" onClick={onClose}>Cancel</Button>
              <Button variant="primary" size="lg" data-testid="guide-new-generate" disabled={!guide.request || create.submitting} onClick={generate}>
                <GuideGlyph name="play" size={15} />
                {create.submitting ? "Starting…" : "Generate guide"}
              </Button>
            </footer>
          </div>
        </div>
      </StudyModal>
      {/* Beside the dialog, not inside it: its keys must not reach the
          dialog's Escape and focus trap. */}
      <DocumentUploadModal
        open={uploading}
        userId={userId}
        courses={guide.course ? [guide.course] : []}
        onClose={() => setUploading(false)}
        onComplete={() => { void guide.refreshMaterials(); }}
      />
    </>
  );
}

function Header({ course, onClose }: { course: EnrolledCourse | undefined; onClose: () => void }) {
  return (
    <header className="flex items-center gap-3.5 border-b border-border px-5.5 py-4.5">
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-md bg-warn-soft text-warn">
        <GuideGlyph name="guide" size={22} strokeWidth={1.9} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="m-0 font-serif text-2xl font-medium leading-tight text-text">New study guide</h2>
        {course && <span className="truncate text-md text-text-dim">{courseLine(course)}</span>}
      </div>
      <button
        type="button"
        aria-label="Close"
        data-testid="guide-new-close"
        onClick={onClose}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-500 hover:bg-ink-100"
      >
        <GuideGlyph name="close" size={18} />
      </button>
    </header>
  );
}

/** "A guide for Midterm 2 from 4 materials": the choices in one line, read out as they change. */
function summary(guide: NewGuide): string {
  if (!guide.course) return "";
  return `A guide for ${scopeName(guide.form.scope)} from ${plural(guide.form.materialIds.length, "material")}`;
}

interface FormProps extends NewGuideModalProps {
  guide: NewGuide;
  plan: PlanState;
  loading: boolean;
  /** The Class field is shown. */
  pickClass: boolean;
  onUpload: () => void;
}

function Form({ guide, plan, loading, pickClass, onUpload, ...props }: FormProps) {
  const { form } = guide;
  const existing = !form.scope || !guide.course ? null : props.guides ? (
    <Existing guides={props.guides} guide={guide} onContinue={props.onContinue} />
  ) : (
    <CachedExisting userId={props.userId} guide={guide} onContinue={props.onContinue} />
  );
  // The reading time, once the outline is planned for the choices as they stand.
  const minutes = plan.plan && !plan.loading ? plan.plan.minutes : null;
  return (
    <div className="flex min-w-0 grow-999 basis-120 flex-col gap-5">
      {existing}
      {pickClass && (
        <div onKeyDown={closeOpenList}>
          <ClassField courses={props.courses} ready={props.coursesReady} failed={props.coursesFailed} onRetry={props.onRetryCourses} value={form.courseId} onChange={guide.pickCourse} />
        </div>
      )}
      <ScopeTiles scopes={guide.scopes} placeholder={scopePlaceholder(guide, loading)} value={form.scope ? scopeKey(form.scope) : ""} onChange={guide.pickScope} />
      <div className="grid grid-cols-2 gap-4">
        <GoalField value={form.goal} onChange={guide.setGoal} />
        <DepthField value={form.depth} onChange={guide.setDepth} minutes={minutes} />
      </div>
      <Materials guide={guide} loading={loading} onUpload={onUpload} />
      <div className="flex min-h-10 items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-md text-text">{HISTORY_LABEL}</span>
          <span className={FIELD_NOTE}>More room for what you are weakest on, and your own quiz mistakes</span>
        </span>
        <Switch checked={form.useHistory} onChange={guide.setUseHistory} label={HISTORY_LABEL} testid="guide-new-history" />
      </div>
    </div>
  );
}

type ExistingProps = { guide: NewGuide; onContinue: (guideId: string) => void };

/** The banner over the guides the read cache holds. */
function CachedExisting({ userId, ...props }: ExistingProps & { userId: string }) {
  return <Existing guides={useGuides(userId).guides} {...props} />;
}

/** The banner, when the chosen scope already has a guide of this class. */
function Existing({ guides, guide, onContinue }: ExistingProps & { guides: GuideCard[] }) {
  const scope = guide.form.scope;
  const found = scope ? guideFor(guides, guide.form.courseId, { id: scope.id, title: scope.title }) : null;
  return found ? <ExistingGuideBanner guide={found} onContinue={onContinue} /> : null;
}

/**
 * Escape on an open Class list closes that list. Without this the dialog
 * takes the key first and closes itself, list and all. The list is closed
 * through its own button, which then has the focus, so the next Escape still
 * reaches the dialog.
 */
function closeOpenList(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "Escape") return;
  const button = event.currentTarget.querySelector<HTMLElement>('[aria-haspopup="listbox"][aria-expanded="true"]');
  if (!button) return;
  event.stopPropagation();
  button.click();
  button.focus();
}

function scopePlaceholder(guide: NewGuide, loading: boolean): string {
  if (loading) return "Loading…";
  if (!guide.course) return "Choose a class first";
  return "Not available";
}

/** The materials of the chosen class, or why there are none to show yet. */
function Materials({ guide, loading, onUpload }: { guide: NewGuide; loading: boolean; onUpload: () => void }) {
  if (loading) {
    return (
      <Field label="Materials">
        <div className="flex flex-col gap-1" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height={38} radius="var(--r-md)" />)}
        </div>
      </Field>
    );
  }
  if (!guide.course) return null;
  if (guide.failed) {
    return (
      <Field label="Materials">
        <p className={cn(FIELD_NOTE, "m-0")} role="alert">
          Couldn&apos;t load this class&apos;s materials.{" "}
          <button type="button" className={TEXT_ACTION} data-testid="guide-new-options-retry" onClick={guide.retry}>Try again</button>
        </p>
      </Field>
    );
  }
  return (
    <MaterialTiles
      materials={guide.materials}
      selected={guide.form.materialIds}
      suggested={guide.form.scope?.suggested_material_ids ?? []}
      onToggle={guide.toggleMaterial}
      onSuggested={guide.pickSuggested}
      onAll={guide.pickAll}
      onNone={guide.pickNone}
      onUpload={onUpload}
    />
  );
}
