"use client";
/**
 * The Flashcard options' body and footer once its reads are in (the frame,
 * the loading and the failed states are CardsSetupDialog.tsx). It holds the
 * draft: it opens on the settings (the hub's scope ticked when they follow
 * it), every tick, sort and loaded set goes through the Flashcards page's
 * reducer, and the footer's figures follow it live. The order and the new
 * cards per concept are the hub bar's, so they are not here: what the dialog
 * keeps carries the bar's, whatever a loaded set says.
 */
import React from "react";
import { buildDecks, examplePrompts, firstUnit, namesInSets, nextExam } from "../../flashcards/home/decksModel";
import {
  draftReducer,
  homeModel,
  overSetLimit,
  plural,
  saveState,
  setLimitNote,
  type ExamRef,
} from "../../flashcards/home/flashcardsModel";
import { NoConcepts } from "../../flashcards/home/NoConcepts";
import { useDescribeSet } from "../../flashcards/home/useDescribeSet";
import type { CardsState, CourseConcepts, SetsState } from "../../flashcards/home/useFlashcardsData";
import { useSetActions } from "../../flashcards/home/useSetActions";
import {
  cardsOn,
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
import { ConceptGroups, DescribeField, Footer, SetChips, SetNameField, setNameNote, type SetChip } from "./cardsDialogParts";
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

/** The line a sort that matched leaves under the field. */
export const sortedNote = (count: number, what: string): string =>
  `Ticked ${plural(count, "concept")}${what ? ` for “${what}”` : ""}.`;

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
  const summary = summarizePick(draft.selected, settings, model);
  const problem = startProblem(summary);
  const actions = useSetActions(sets, model.columns, exams, dispatch);
  const save = saveState(draft, sets.sets);

  // What a sort that matched ticked; the hook keeps why one that did not.
  const [sortNote, setSortNote] = React.useState("");
  const describeInput = React.useRef<HTMLInputElement | null>(null);
  const describe = useDescribeSet({
    courseId: ctx.courseId,
    columns: model.columns,
    canSort: map.concepts.length > 0,
    onSorted: (names, name) => {
      dispatch({ type: "describe", names, name });
      setSortNote(sortedNote(names.length, name.trim() || describe.text.trim()));
    },
  });
  const examples = React.useMemo(
    () => examplePrompts({ exam: nextExam(exams, today), concepts: map.concepts, unit: firstUnit(map.concepts, map.outline) }),
    [exams, today, map.concepts, map.outline],
  );
  const chips = useSetChips({ ctx, model, exams, sets, setId: draft.setId, onLoad: set => { actions.load(set); } });

  const kept = () => settingsFromDraft(draft, scope, model.columns, settings);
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
      <div className="flex min-h-0 flex-1 flex-col gap-5.5 overflow-auto px-5.5 py-5">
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
        <SetNameField
          name={draft.name}
          onName={value => dispatch({ type: "name", value })}
          save={save}
          saving={actions.saving}
          note={setNameNote({ name: draft.name, picked: draft.selected.length, overNote: setLimitNote(overSetLimit(draft.selected)) })}
          onSave={mode => { void actions.save(draft, mode); }}
        />
      </div>
      <Footer
        line={footLine(summary)}
        problem={!!problem}
        onCancel={onClose}
        onSaveSettings={keep}
        onStart={problem ? undefined : start}
      />
      {describe.crisisDialog}
    </>
  );
}

/** Each saved set as a chip: its name and the cards its concepts hold now.
 *  A chip loads its set (ticks its concepts, fills the name; Save then
 *  updates it). */
function useSetChips({ ctx, model, exams, sets, setId, onLoad }: {
  ctx: ToolContext;
  model: ReturnType<typeof homeModel>;
  exams: ExamRef[];
  sets: SetsState;
  setId: string | null;
  onLoad: (set: NonNullable<SetsState["sets"]>[number]) => void;
}): SetChip[] {
  const decks = React.useMemo(
    () => buildDecks({ sets: sets.sets, model, exams, courseLabel: ctx.courseLabel }),
    [sets.sets, model, exams, ctx.courseLabel],
  );
  return decks.flatMap(deck => {
    const set = deck.kind === "set" ? deck.set : null;
    if (!set) return [];
    return [{
      id: deck.id,
      label: `${deck.name} · ${plural(cardsOn(deck.names, model), "card")}`,
      tag: deck.tag,
      pressed: setId === set.id,
      onPick: () => onLoad(set),
    }];
  });
}
