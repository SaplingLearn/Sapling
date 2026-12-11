"use client";
/**
 * The Flashcards setup's body and footer once its reads are in (the frame,
 * the loading and the failed states are CardsSetupDialog.tsx). It holds the
 * draft: it opens on the settings (the hub's scope ticked when they follow
 * it), every tick, sort and option goes through the Flashcards page's
 * reducer, and the footer's figures follow it live.
 */
import React from "react";
import { namesInSets, buildDecks, examplePrompts, firstUnit, nextExam } from "../../flashcards/home/decksModel";
import {
  draftReducer,
  homeModel,
  overSetLimit,
  sameNames,
  saveState,
  type ExamRef,
} from "../../flashcards/home/flashcardsModel";
import { NoConcepts } from "../../flashcards/home/NoConcepts";
import { useDescribeSet } from "../../flashcards/home/useDescribeSet";
import type { CardsState, CourseConcepts, SetsState } from "../../flashcards/home/useFlashcardsData";
import { useSetActions } from "../../flashcards/home/useSetActions";
import {
  cardsStartFor,
  draftFromSettings,
  footLine,
  pickNames,
  scopeNames,
  settingsFromDraft,
  startProblem,
  summarizePick,
  type CardsSettings,
} from "./cardsModel";
import { ConceptGroups, DescribeField, Footer, SessionPanel, SetChips, type SetChip } from "./cardsDialogParts";
import type { ToolContext } from "./types";

/** What the dialog has read for the course. */
export interface CardsReads {
  cards: CardsState;
  map: CourseConcepts;
  exams: ExamRef[];
  sets: SetsState;
  courseName: string | null;
  today: Date;
}

export function CardsSetupForm({ ctx, settings, data, onClose, onSave }: {
  ctx: ToolContext;
  settings: CardsSettings;
  data: CardsReads;
  onClose: () => void;
  onSave: (settings: CardsSettings) => void;
}) {
  const { cards, map, exams, sets, courseName, today } = data;
  const scope = React.useMemo(() => scopeNames(ctx, map.concepts), [ctx, map.concepts]);
  const [draft, dispatch] = React.useReducer(draftReducer, null, () => {
    const opening = homeModel({ cards: cards.cards, courseId: ctx.courseId, courseName, concepts: map.concepts, custom: settings.custom, now: cards.now });
    return draftFromSettings(settings, pickNames(settings, ctx, { concepts: map.concepts, model: opening }), ctx.exam);
  });
  const inSets = React.useMemo(() => namesInSets(sets.sets), [sets.sets]);
  const model = React.useMemo(
    () => homeModel({ cards: cards.cards, courseId: ctx.courseId, courseName, concepts: map.concepts, custom: draft.custom, known: inSets, now: cards.now }),
    [cards.cards, cards.now, ctx.courseId, courseName, map.concepts, draft.custom, inSets],
  );
  const summary = summarizePick(draft.selected, draft, model);
  const actions = useSetActions(sets, model.columns, exams, dispatch);
  const save = saveState(draft, sets.sets);

  // What a sort that matched said; the hook keeps what one that did not said.
  const [sortNote, setSortNote] = React.useState("");
  const describeInput = React.useRef<HTMLInputElement | null>(null);
  const describe = useDescribeSet({
    courseId: ctx.courseId,
    columns: model.columns,
    canSort: map.concepts.length > 0,
    onSorted: (names, name, note) => {
      dispatch({ type: "describe", names, name });
      setSortNote(note);
    },
  });
  const examples = React.useMemo(
    () => examplePrompts({ exam: nextExam(exams, today), concepts: map.concepts, unit: firstUnit(map.concepts, map.outline) }),
    [exams, today, map.concepts, map.outline],
  );

  const chips = useSetChips({ ctx, model, exams, sets, draft, onLoad: set => { actions.load(set); }, onAll: names => {
    dispatch({ type: "clear" });
    dispatch({ type: "many", names, on: true });
  } });

  const kept = () => settingsFromDraft(draft, scope, model.columns);
  const keep = () => { onSave(kept()); onClose(); };
  const start = () => {
    const next = kept();
    const outcome = cardsStartFor(next, ctx, { concepts: map.concepts, model });
    if ("error" in outcome) return;
    onSave(next);
    onClose();
    ctx.onNavigate(outcome.href);
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-wrap gap-6 overflow-auto px-5.5 py-5">
        <div className="flex min-w-0 shrink grow-999 basis-120 flex-col gap-5">
          <DescribeField
            text={describe.text}
            onText={describe.setText}
            ready={describe.ready}
            sorting={describe.sorting}
            canSort={map.concepts.length > 0}
            maxLength={describe.maxLength}
            onSubmit={() => { setSortNote(""); void describe.submit(); }}
            examples={examples}
            note={describe.note || sortNote}
            inputRef={describeInput}
          />
          <ConceptGroups
            columns={model.columns}
            selected={draft.selected}
            onToggle={name => dispatch({ type: "toggle", name })}
            onMany={(names, on) => dispatch({ type: "many", names, on })}
            onRemove={name => dispatch({ type: "uncustom", name })}
            empty={map.concepts.length === 0 ? <NoConcepts hasCourse={!!ctx.courseId} /> : null}
          />
          <SetChips chips={chips} />
        </div>
        <SessionPanel
          draft={draft}
          summary={summary}
          showDue={model.index.showDue}
          save={save}
          saving={actions.saving}
          over={overSetLimit(draft.selected)}
          onOption={patch => dispatch({ type: "option", patch })}
          onName={value => dispatch({ type: "name", value })}
          onSave={mode => { void actions.save(draft, mode); }}
        />
      </div>
      <Footer
        line={footLine(summary)}
        onCancel={onClose}
        onSaveSettings={keep}
        onStart={startProblem(summary) ? undefined : start}
      />
      {describe.crisisDialog}
    </>
  );
}

/** "All of <course>" (every concept that has cards: it never generates, as
 *  the list's deck of that name does not) and each saved set. A set's chip
 *  loads it (Save then updates it); the "All" chip ticks its concepts. */
function useSetChips({ ctx, model, exams, sets, draft, onLoad, onAll }: {
  ctx: ToolContext;
  model: ReturnType<typeof homeModel>;
  exams: ExamRef[];
  sets: SetsState;
  draft: { selected: string[]; setId: string | null };
  onLoad: (set: NonNullable<SetsState["sets"]>[number]) => void;
  onAll: (names: string[]) => void;
}): SetChip[] {
  const decks = React.useMemo(
    () => buildDecks({ sets: sets.sets, model, exams, courseLabel: ctx.courseLabel }),
    [sets.sets, model, exams, ctx.courseLabel],
  );
  const chips: SetChip[] = [];
  for (const deck of decks) {
    if (deck.kind === "all") {
      const withCards = model.columns.flatMap(col => col.items).filter(item => !item.custom && item.cards > 0).map(item => item.name);
      if (!withCards.length) continue;
      chips.push({
        id: deck.id, label: `${deck.name} · ${deck.cards}`, tag: null,
        pressed: !draft.setId && sameNames(draft.selected, withCards),
        onPick: () => onAll(withCards),
      });
    } else if (deck.kind === "set" && deck.set) {
      const set = deck.set;
      chips.push({ id: deck.id, label: `${deck.name} · ${deck.cards}`, tag: deck.tag, pressed: draft.setId === set.id, onPick: () => onLoad(set) });
    }
  }
  return chips;
}
