"use client";
/**
 * New flashcard set, and Edit flashcard set: the one dialog every way to make
 * or change a set opens. It is the New study guide dialog's twin
 * (studyGuide/home/NewGuideModal.tsx): what it is for, what it is made from
 * and how it plays on the left, what that comes to on the right, and the one
 * button that makes it at the foot.
 *
 * The form is the page's `Draft` (flashcardsModel.ts), so it survives a reload
 * and a link can open it filled in. "Make flashcards" saves the set, writes
 * cards for its concepts that have none and opens the review; "Save for later"
 * only saves it. A selection past what one set may hold can still be practised,
 * unsaved. The rules are pure: newSetModel.ts.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import { SET_NAME_MAX, type FlashcardSet } from "@/lib/flashcardSetsApi";
import { plural } from "@/lib/plural";
import { Icon } from "../../Icon";
import { Skeleton } from "../../Skeleton";
import { Button } from "../../ui/Button";
import { Switch } from "../../ui/Switch";
import { StudyModal } from "../../study/StudyModal";
import { FIELD_NOTE, Field, TEXT_ACTION } from "../../studyGuide/home/Field";
import { Segments } from "../../studyGuide/home/ChoiceFields";
import { GuideGlyph } from "../../studyGuide/home/GuideGlyphs";
import { ClassField, ScopeTiles } from "../../studyGuide/home/ScopeFields";
import { scopeKey } from "../../studyGuide/home/newGuideModel";
import { cn } from "@/lib/cn";
import { examplePrompts, firstUnit, nextExam } from "./decksModel";
import { DescribeSet } from "./DescribeSet";
import { PER_CONCEPT, saveState, summarize, type Draft } from "./flashcardsModel";
import { NoConcepts } from "./NoConcepts";
import {
  defaultName,
  dialogActions,
  perConceptNote,
  scopeOf,
  setForExam,
  setScopes,
  suggestedNames,
  tickedItems,
} from "./newSetModel";
import { SetConcepts } from "./SetConcepts";
import { SetPreview } from "./SetPreview";
import type { FlashcardsPageState } from "./useFlashcardsPage";
import { useSetActions } from "./useSetActions";
import { startStatus } from "./useStart";

const ORDER_OPTIONS: { value: "shuffled" | "ordered"; label: string }[] = [
  { value: "shuffled", label: "Shuffled" },
  { value: "ordered", label: "In order" },
];
const PER_CONCEPT_OPTIONS = PER_CONCEPT.map(n => ({ value: String(n), label: String(n) }));

export interface NewSetModalProps {
  page: FlashcardsPageState;
  courses: EnrolledCourse[];
  coursesReady: boolean;
  coursesFailed: boolean;
  onRetryCourses: () => void;
  /** Practices a set the student already has (the banner). */
  onPractice: (set: FlashcardSet) => void;
}

/** Everything the dialog shows of the page's draft, worked out once. */
function useSetForm(page: FlashcardsPageState) {
  const { draft, dispatch, model, exams, today, map, courseLabel, courseId } = page;
  const sets = React.useMemo(() => page.sets.sets ?? [], [page.sets.sets]);
  const { concepts, links } = map;
  // Opened on a saved set, and still on it (a described selection is a new one).
  const [opened] = React.useState(draft.setId);
  const editing = !!opened && draft.setId === opened;
  const onlyDue = model.index.showDue && draft.onlyDue;
  const scopes = setScopes({ exams, today, examId: draft.examId, courseLabel });
  const scope = scopeOf(scopes, draft.examId);
  const suggested = React.useMemo(
    () => suggestedNames({ concepts, links, examId: draft.examId }),
    [concepts, links, draft.examId],
  );
  const suggestedName = defaultName({ draft, sets, exams, courseLabel });
  const named: Draft = { ...draft, name: draft.name.trim() || suggestedName };
  const state = saveState(named, page.sets.sets);
  return {
    editing, onlyDue, scopes, scope, suggested, suggestedName, named,
    // A set belongs to a course: with none there is nothing to save it under.
    save: courseId ? state : { ...state, enabled: false, canSaveAsNew: false },
    summary: summarize(draft.selected, model.index, onlyDue),
    existing: setForExam(sets, draft),
    pickScope: (key: string) => {
      const next = scopes.find(option => scopeKey(option) === key);
      if (next) dispatch({ type: "scope", examId: next.id, names: suggestedNames({ concepts, links, examId: next.id }) });
    },
  };
}
type SetForm = ReturnType<typeof useSetForm>;

export function NewSetModal(props: NewSetModalProps) {
  const { page } = props;
  const { running, closeBuild } = page;
  const form = useSetForm(page);
  const actions = useSetActions(page.sets, page.model.columns, page.exams, page.dispatch);
  const loading = !page.ready || page.build?.fresh === true;
  const course = props.courses.find(c => c.course_id === page.courseId);
  const title = form.editing ? "Edit flashcard set" : "New flashcard set";
  const words = dialogActions({ editing: form.editing, save: form.save, missing: form.summary.missing.length, onlyDue: form.onlyDue });
  const busy = running || actions.saving;

  const keep = async (mode: "create" | "update") => {
    if (await actions.save(form.named, mode)) closeBuild();
  };
  /** Saves what is new or changed, then opens the review. A failed save has
   *  already said so, and nothing starts. */
  const go = async () => {
    const { save, named } = form;
    if (save.enabled) {
      const saved = await actions.save(named, save.mode);
      if (saved) page.startSet(saved.name);
      return;
    }
    // Unchanged, so already saved; or it cannot be, and is practised as it is.
    page.startSet(form.editing && save.mode === "update" ? named.name : null);
  };

  const status = startStatus(page.progress, running, page.notice);
  return (
    <StudyModal open onClose={closeBuild} label={title} width={1040} maxHeight={852} top={24} gap={0}>
      <div data-testid="flashcards-set-dialog" className="-mx-6 -my-5.5 flex min-h-0 flex-col">
        <Header title={title} course={course} onClose={closeBuild} />
        <div className="flex min-h-0 flex-1 flex-wrap gap-6 overflow-auto px-5.5 py-5">
          <Form {...props} form={form} loading={loading} />
          <aside className="flex min-w-0 grow basis-70 flex-col gap-3">
            <SetPreview
              items={tickedItems(page.model.columns, page.draft.selected)}
              summary={form.summary}
              draft={{ selected: page.draft.selected, perConcept: page.draft.perConcept, onlyDue: form.onlyDue }}
              loading={loading}
            />
          </aside>
        </div>
        <footer className="flex flex-wrap items-center gap-3 border-t border-border bg-ink-0 px-5.5 py-3.5">
          <span role="status" className="min-w-50 flex-1 text-md text-text-dim" data-testid="flashcards-set-status">
            {status || footLine(form, loading)}
          </span>
          <Button variant="ghost" data-testid="flashcards-set-cancel" onClick={closeBuild}>Cancel</Button>
          <Button data-testid="flashcards-set-save" disabled={!form.save.enabled || busy || loading} onClick={() => { void keep(form.save.mode); }}>
            {words.keep}
          </Button>
          <Button variant="primary" size="lg" data-testid="flashcards-set-go" disabled={!form.summary.concepts || busy || loading} onClick={() => { void go(); }}>
            <GuideGlyph name="play" size={15} />
            {running ? "Starting…" : words.go}
          </Button>
        </footer>
      </div>
    </StudyModal>
  );
}

/** "A set for Midterm 2 from 5 concepts": the choices in one line. */
function footLine(form: SetForm, loading: boolean): string {
  if (loading || !form.summary.concepts) return "";
  const what = form.scope?.kind === "exam" ? form.scope.title : "the whole course";
  return `A set for ${what} from ${plural(form.summary.concepts, "concept")}`;
}

function Header({ title, course, onClose }: { title: string; course: EnrolledCourse | undefined; onClose: () => void }) {
  return (
    <header className="flex items-center gap-3.5 border-b border-border px-5.5 py-4.5">
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent-soft text-brand-forest">
        <Icon name="art-cards" size={22} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="m-0 font-serif text-2xl font-medium leading-tight text-text">{title}</h2>
        {course && (
          <span className="truncate text-md text-text-dim">{[course.course_code, course.course_name].filter(Boolean).join(" · ")}</span>
        )}
      </div>
      <button
        type="button"
        aria-label="Close"
        data-testid="flashcards-set-close"
        onClick={onClose}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-ink-500 hover:bg-ink-100"
      >
        <GuideGlyph name="close" size={18} />
      </button>
    </header>
  );
}

interface FormProps extends NewSetModalProps {
  form: SetForm;
  loading: boolean;
}

function Form({ page, form, loading, courses, coursesReady, coursesFailed, onRetryCourses, onPractice }: FormProps) {
  const { map, exams, today, model, courseId } = page;
  const examples = examplePrompts({ exam: nextExam(exams, today), concepts: map.concepts, unit: firstUnit(map.concepts, map.outline) });
  return (
    <div className="flex min-w-0 grow-999 basis-120 flex-col gap-5">
      {!loading && form.existing && <ExistingSet set={form.existing} onPractice={onPractice} />}
      {!form.editing && courses.length !== 1 && (
        <ClassField courses={courses} ready={coursesReady} failed={coursesFailed} onRetry={onRetryCourses} value={courseId} onChange={page.pickCourse} testId="flashcards-set-class" />
      )}
      <ScopeTiles
        scopes={loading || !courseId ? [] : form.scopes}
        placeholder={loading ? "Loading…" : "Choose a class first"}
        value={form.scope ? scopeKey(form.scope) : ""}
        onChange={form.pickScope}
        testId="flashcards-set-scope"
      />
      <DescribeSet
        // A course's own: what was typed was about its concepts.
        key={courseId}
        courseId={courseId}
        columns={model.columns}
        canSort={!loading && map.concepts.length > 0}
        examples={examples}
        note={page.build?.note ?? ""}
        onSorted={(names, name) => page.dispatch({ type: "describe", names, name })}
      />
      <Concepts page={page} form={form} loading={loading} />
      <Playing page={page} form={form} />
      <NameField page={page} form={form} />
    </div>
  );
}

/** The student already has a set for the chosen exam. */
function ExistingSet({ set, onPractice }: { set: FlashcardSet; onPractice: (set: FlashcardSet) => void }) {
  return (
    <div role="status" data-testid="flashcards-set-existing" className="flex items-center gap-3 rounded-md bg-info-soft px-3.5 py-3 text-text">
      <span className="flex text-info"><Icon name="art-cards" size={18} /></span>
      <span className="min-w-0 flex-1 text-md">You already have a set for this exam: {set.name}.</span>
      <button type="button" onClick={() => onPractice(set)}
        className="inline-flex min-h-8 shrink-0 cursor-pointer items-center rounded-xs border-0 bg-transparent px-1 font-sans text-md font-semibold text-info underline-offset-2 hover:underline">
        Practice it
      </button>
    </div>
  );
}

/** The class's concepts to tick, or why there are none to show yet. */
function Concepts({ page, form, loading }: { page: FlashcardsPageState; form: SetForm; loading: boolean }) {
  const { model, draft, dispatch, courseId } = page;
  if (loading) {
    return (
      <Field label="Concepts">
        <div className="flex flex-col gap-1" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={38} radius="var(--r-md)" />)}
        </div>
      </Field>
    );
  }
  if (!model.columns.length) return <Field label="Concepts"><NoConcepts hasCourse={!!courseId} /></Field>;
  return (
    <SetConcepts
      columns={model.columns}
      selected={draft.selected}
      suggested={form.suggested}
      onToggle={name => dispatch({ type: "toggle", name })}
      onMany={(names, on) => dispatch({ type: "many", names, on })}
      onSuggested={() => dispatch({ type: "scope", names: form.suggested, examId: draft.examId })}
      onRemove={name => dispatch({ type: "uncustom", name })}
    />
  );
}

/** How it plays: new cards per concept, the order, and only the cards due. */
function Playing({ page, form }: { page: FlashcardsPageState; form: SetForm }) {
  const { draft, dispatch, model } = page;
  const per = React.useId();
  const order = React.useId();
  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <Field label="New cards per concept" labelId={per}>
          <Segments
            options={PER_CONCEPT_OPTIONS}
            value={String(draft.perConcept)}
            onChange={value => {
              const perConcept = PER_CONCEPT.find(n => String(n) === value);
              if (perConcept) dispatch({ type: "option", patch: { perConcept } });
            }}
            testid="flashcards-set-per"
            labelledBy={per}
          />
          <span className={FIELD_NOTE}>{perConceptNote(form.summary.missing.length, form.onlyDue)}</span>
        </Field>
        <Field label="Order" labelId={order}>
          <Segments
            options={ORDER_OPTIONS}
            value={draft.shuffle ? "shuffled" : "ordered"}
            onChange={value => dispatch({ type: "option", patch: { shuffle: value === "shuffled" } })}
            testid="flashcards-set-order"
            labelledBy={order}
          />
          <span className={FIELD_NOTE}>{draft.shuffle ? "Mixed, so one concept does not give the next away" : "Concept by concept, as the course has them"}</span>
        </Field>
      </div>
      {model.index.showDue && (
        <div className="flex min-h-10 items-center justify-between gap-3">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-md text-text">Only what&apos;s due</span>
            <span className={FIELD_NOTE}>Practice just the cards due that day</span>
          </span>
          <Switch checked={draft.onlyDue} onChange={onlyDue => dispatch({ type: "option", patch: { onlyDue } })} label="Only what's due" />
        </div>
      )}
    </>
  );
}

/** Its name. Left empty, the set takes the one shown in the field. */
function NameField({ page, form }: { page: FlashcardsPageState; form: SetForm }) {
  const actions = useSetActions(page.sets, page.model.columns, page.exams, page.dispatch);
  const labelId = React.useId();
  const copy = async () => {
    if (await actions.save(form.named, "create")) page.closeBuild();
  };
  return (
    <Field label="Set name" labelId={labelId} aside={form.editing && form.save.canSaveAsNew
      ? <button type="button" className={cn(TEXT_ACTION, "-my-1.5")} disabled={actions.saving} onClick={() => { void copy(); }}>Save as new</button>
      : undefined}>
      <input
        aria-labelledby={labelId}
        className="box-border h-9.5 w-full min-w-0 rounded-md border border-border-strong bg-bg-input px-3 font-sans text-md text-text placeholder:text-text-muted"
        placeholder={form.suggestedName}
        value={page.draft.name}
        maxLength={SET_NAME_MAX}
        autoComplete="off"
        onChange={event => page.dispatch({ type: "name", value: event.target.value })}
      />
    </Field>
  );
}
