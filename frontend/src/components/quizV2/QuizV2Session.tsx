"use client";

/**
 * One question, assembled (Phase 3; spec §9.2).
 *
 * The chrome (progress, stopwatch, XP, wager), the type's own renderer, the
 * action bar and the feedback card. This is the only place that knows they
 * go together, which is what keeps the twenty-six renderers ignorant of
 * hints, wagers, XP and everything else they should not have to think about.
 *
 * **The keyboard is here, not in the types.** Enter checks, H takes a hint,
 * 1–3 set the wager, ? opens the how-to. A type that handled Enter itself
 * would fight the one in the text box; a type that handled H would eat the
 * letter in a written answer. So the shortcuts live at this level and stand
 * down whenever the student is typing.
 *
 * **Focus moves where the student's attention has to go.** A control that
 * its own action removes (Check, Try again) hands focus on before it goes,
 * and new content takes focus or lands in a live region (A135). Without
 * that, a keyboard user who presses Check is dropped at the top of the
 * document with no idea what happened.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

import {
  HINTS_PER_ITEM,
  MAX_ATTEMPTS,
  canCheck as canCheckNow,
  canHint as canHintNow,
  canSkip as canSkipNow,
  canWagerNow,
  currentItem,
  needsSelfAssess,
  needsWager,
  offersSkip,
  progress as progressOf,
} from "@/lib/quizV2/machine";
import type { QuizV2Event, QuizV2State } from "@/lib/quizV2/machine";
import { useSlideOut } from "@/lib/quizV2/useSlideOut";
import type { StopwatchControls } from "@/lib/quizV2/useStopwatch";
import { pace } from "@/lib/quizV2/stopwatch";
import type {
  QuizV2AnswerResult,
  QuizV2Item,
  QuizV2ItemSource,
  QuizV2SessionConcept,
} from "@/lib/quizV2/types";

import { format } from "@/lib/quizV2/stopwatch";

import { CheckFailed, Feedback, FeedbackCta, FeedbackDetails, revealsKey } from "./Feedback";
import { SessionLayout, type SessionMeta } from "./SessionLayout";
import { CONCEPT_DOT, tierOf } from "./setup/ConceptCard";
import {
  QuizProgress,
  QuizSourceChip,
  sourceLabel,
  QuizStopwatch,

  QuizXpChip,
  WAGERS,
} from "./SessionChrome";
import {
  QuizToast,
  ShortcutsPanel,
  StudyGuideDrawer,
  WhyThisQuestion,
  type ToastTone,
} from "./panels";
import { CheckButton, HintButton, SessionFooter, SkipButton, WagerTrack } from "./SessionFooter";
import { QuizArt, Raised, quizStyles as s } from "./kit";
import { isTyping, useQuizShortcuts } from "./useQuizShortcuts";
import type { Refusal } from "@/lib/quizV2/refusals";
import { HowToAnswer } from "./previews/HowToAnswer";
import { isAnswered, rendererFor } from "./types";
import type { TypeProps } from "./types/contract";

export interface QuizV2SessionProps {
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  onCheck: () => void;
  onHint: () => void;
  onSkip: () => void;
  onTryAgain: () => void;
  onSelfAssess: (gotIt: boolean) => void;
  onReport: () => void;
  onNext: () => void;
  onLeave?: () => void;
  /** §9.5's clock, owned by the screen: it outlives any one question, and
   *  its heartbeat needs the session. */
  watch?: StopwatchControls;
  /** The catalog's display name for this type ("Multiple choice"). */
  typeName?: string;
  /** The answer is in flight. The screen owns it: it owns the request.
   *  Check keeps its width and swaps its label for a spinner, because the
   *  footer must not reflow at the exact moment the student is waiting to
   *  find out whether they were right. */
  checking?: boolean;
  /** What the server refused, in its own words (§7). Shown as a toast
   *  where the student is looking, and — when it is the network — beside
   *  Check as well, because there the answer is still in the box and
   *  pressing Check again is the whole remedy. */
  refusal?: Refusal | null;
  onRefusal?: (next: Refusal | null) => void;
  /** §9.2's drawer: the material this question was written from. The screen
   *  owns the fetch, because it owns the user id and the cache. */
  source?: QuizV2ItemSource | null;
  sourceLoading?: boolean;
  /** Called the first time the student asks for the drawer on this item. */
  onOpenSource?: () => void;
  /** §4.15: the dialogue classmate's reply. The screen owns the request. */
  onAsk?: TypeProps["onAsk"];
}

/**
 * §5.3's ladder, stacked.
 *
 * Every hint the student has taken stays on screen. Collapsing the
 * earlier ones would make the third hint read as the only help there was,
 * and the ladder is the point: each rung says less than the one after it.
 */
function HintStack({ hints }: { hints: { text: string }[] }) {
  if (hints.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2.5" data-testid="quiz-v2-hints">
      {hints.map((hint, i) => (
        <li
          key={i}
          className={cn(
            "flex items-start gap-3 rounded-lg border-[1.5px] border-warn/30 bg-warn-soft px-4.5 py-3 text-base",
            s.up,
          )}
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-warn text-xs font-bold text-bg">
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 leading-relaxed text-text">{hint.text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The verdict banner, with the decisions that depend on the state it is in.
 *
 * Split out so the session's body stays a list of slots: which label the
 * attempt gets and whether a self-assessment is owed are questions about
 * the result, and they belong next to each other rather than inline among
 * the layout.
 */
function Verdict({
  state,
  selfAssessed,
  onSelfAssess,
  failed,
  onRetry,
}: {
  state: QuizV2State;
  selfAssessed: boolean;
  onSelfAssess: (gotIt: boolean) => void;
  /** The check did not come back: the row says so instead of a verdict. */
  failed: boolean;
  onRetry: () => void;
}) {
  if (failed && state.phase === "answering") return <CheckFailed className={s.column} onRetry={onRetry} />;
  if (state.phase !== "feedback" || !state.result) return null;
  return (
    <Feedback
      result={state.result}
      className={s.column}
      onSelfAssess={needsSelfAssess(state) ? onSelfAssess : undefined}
      selfAssessed={selfAssessed}
      attemptLabel={
        state.result?.can_try_again ? `Attempt ${state.attempt} of ${MAX_ATTEMPTS}` : undefined
      }
      // §6.2's labels change on the second attempt and again in the
      // retry round — "Got it", "Here's the right answer", "Fixed
      // it". The banner cannot know which it is on its own: the
      // attempt number and the round belong to the session.
      attemptNumber={state.attempt}
      isRetry={state.round === "retry"}
    />
  );
}

/**
 * §9.4's XP star, from the last graded answer.
 *
 * `enabled: false` renders nothing at all — the `mastery_xp` flag is off,
 * and a chip reading "0 XP" would tell a student they earned nothing
 * rather than that the feature is not on for them.
 *
 * Before the first answer this is the SESSION's total (`state.xp`, from
 * the session read); after one it is the answer's, which also carries the
 * delta the float animates. The star is on screen from question one
 * either way, as §3.3 draws it.
 */
function SessionXp({ xp }: { xp?: QuizV2AnswerResult["xp"] }) {
  return <QuizXpChip total={xp?.total ?? 0} delta={xp?.delta} enabled={xp?.enabled === true} />;
}

/**
 * §9.5's clock, wired to whatever is actually running it.
 *
 * With no controls — a test rendering the session alone — the display
 * falls back to the machine's last tick and the buttons do nothing,
 * which is honest: there is nothing running for them to stop.
 */
function SessionClock({
  clock,
  watch,
  recommendedMs,
}: {
  clock: { elapsedMs: number; paused: boolean; hidden: boolean };
  watch?: StopwatchControls;
  recommendedMs: number;
}) {
  return (
    <QuizStopwatch
      elapsedMs={clock.elapsedMs}
      paused={clock.paused}
      hidden={clock.hidden}
      pace={pace(clock.elapsedMs, recommendedMs)}
      onToggleHidden={() => watch?.toggleHidden()}
      onTogglePaused={() => watch?.togglePaused()}
    />
  );
}

/**
 * The one line of explanation the session floats over the header.
 *
 * Two sources, one toast. The session itself says why a dark control
 * refused ("Answer the question first"), and the SERVER says why it
 * refused ("Try the hints first — skip opens once you've used all
 * three"). They are the same kind of thing to a student, so they are the
 * same thing on screen.
 *
 * Keyed, so pressing the same dark button twice replays the entrance
 * rather than leaving a message that looks stuck. Dismissing clears the
 * server's copy as well, or the effect below would put it straight back.
 */
function useQuizToast(
  itemId: string | undefined,
  refusal: Refusal | null | undefined,
  onRefusal?: (next: Refusal | null) => void,
) {
  const [toast, setToast] = React.useState<{ tone: ToastTone; text: string } | null>(null);
  const [toastKey, setToastKey] = React.useState(0);

  // A new question starts with nothing to explain. Here rather than in
  // the session's own reset: when a toast clears is the toast's rule.
  React.useEffect(() => {
    setToast(null);
  }, [itemId]);

  React.useEffect(() => {
    if (!refusal) return;
    setToast({ tone: refusal.tone, text: refusal.text });
    setToastKey((n) => n + 1);
  }, [refusal]);

  // Plain functions: the React Compiler owns memoization here, and a
  // hand-written `useCallback` it cannot preserve is a lint error.
  const say = (tone: ToastTone, text: string) => {
    setToast({ tone, text });
    setToastKey((n) => n + 1);
  };
  const clear = () => {
    setToast(null);
    onRefusal?.(null);
  };
  return { toast, toastKey, say, clear };
}

export { isTyping };

/** Which panel is over the question. Only one is ever useful at a time. */
type Panel = "guide" | "why" | "keys" | null;

export function QuizV2Session({
  state,
  dispatch,
  onCheck,
  onHint,
  onSkip,
  onTryAgain,
  onSelfAssess,
  onReport,
  onNext,
  onLeave,
  watch,
  typeName,
  checking = false,
  refusal = null,
  onRefusal,
  source,
  sourceLoading = false,
  onOpenSource,
  onAsk,
}: QuizV2SessionProps) {
  const item = currentItem(state);
  const [showHow, setShowHow] = React.useState(false);
  // One record rather than four booleans: these are the panels OVER the
  // question, only one of them is ever useful at a time, and each extra
  // `useState` was another branch in a function the ratchet already
  // watches.
  const [panel, setPanel] = React.useState<Panel>(null);
  const showGuide = panel === "guide";
  const showWhy = panel === "why";
  const showKeys = panel === "keys";
  const toggle = (which: Exclude<Panel, null>) =>
    setPanel((open) => (open === which ? null : which));
  const [selfAssessed, setSelfAssessed] = React.useState(false);
  const { toast, toastKey, say, clear } = useQuizToast(item?.id, refusal, onRefusal);
  // The clock belongs to the screen (it outlives any one question). With
  // no controls — a test rendering this alone — the display falls back to
  // the machine's last tick and the buttons do nothing, which is honest:
  // there is nothing running for them to stop.
  const local = { paused: false, hidden: false, elapsedMs: state.elapsedMs };
  const clock = watch ?? local;
  const questionRef = React.useRef<HTMLDivElement>(null);

  const answered = item ? isAnswered(item.type, state.draft, item.payload) : false;
  const canCheck = canCheckNow(state, answered);
  const canHint = canHintNow(state);
  const canSkip = canSkipNow(state);
  const showing = state.phase === "feedback" && state.result;
  const wagerNeeded = needsWager(state);
  const { position, done, total } = progressOf(state);

  // A new question takes focus, so a keyboard user is put at the question
  // rather than back at the top of the document (A135).
  React.useEffect(() => {
    setShowHow(false);
    setSelfAssessed(false);
    setPanel(null);
    questionRef.current?.focus();
  }, [item?.id]);

  // A second attempt takes it back: Try again removes itself from the
  // footer, and a keyboard user must not be left on a key that is gone.
  React.useEffect(() => {
    if (state.attempt > 1) questionRef.current?.focus();
  }, [state.attempt]);

  // Asked for only when the student opens the drawer, and only once per
  // item: most students never press G, and the passages are several
  // paragraphs each.
  React.useEffect(() => {
    if (showGuide && !source && !sourceLoading) onOpenSource?.();
  }, [showGuide, source, sourceLoading, onOpenSource]);

  // Continue plays the question's exit before it advances (§5.1).
  const slide = useSlideOut(onNext, item?.id);
  const result = showing ? state.result : null;
  const advance = advanceOf(result, onTryAgain, slide.next);

  useQuizShortcuts({
    canCheck,
    canHint,
    // 1 / 2 / 3 set the wager and change it, until Check or a hint (:1001).
    canWager: canWagerNow(state),
    onCheck,
    onHint,
    // The simulation's keys, as its own handler has them (:995-1000): `?`
    // is the key card, G the guide, each open or shut, and Escape closes
    // the guide, the key card and the how-to from wherever focus is.
    onKeys: () => toggle("keys"),
    onGuide: () => toggle("guide"),
    onEscape: () => {
      setPanel((open) => (open === "why" ? open : null));
      setShowHow(false);
    },
    onWager: (wager) => dispatch({ type: "answer/wager", wager }),
    onAdvance: advance,
  });

  if (!item) return null;
  const concept = state.concepts.find((c) => c.concept_id === item.concept_node_id);

  return (
    <SessionLayout
      onLeave={onLeave}
      slideKey={item.id}
      leaving={slide.leaving}
      progress={
        <QuizProgress position={position} done={done} total={total} retry={state.round === "retry"} />
      }
      stopwatch={<SessionClock clock={clock} watch={watch} recommendedMs={item.recommended_ms} />}
      xp={<SessionXp xp={state.result?.xp ?? state.xp ?? undefined} />}
      shortcutsOpen={showKeys}
      onToggleShortcuts={() => toggle("keys")}
      shortcuts={<ShortcutsPanel onClose={() => setPanel(null)} />}
      meta={metaOf(state, item, concept, watch)}
      footer={
        <Controls
          state={state}
          dispatch={dispatch}
          answered={answered}
          canCheck={canCheck}
          canHint={canHint}
          canSkip={canSkip}
          wagerNeeded={wagerNeeded}
          onCheck={onCheck}
          onHint={onHint}
          onSkip={onSkip}
          onOpenGuide={() => setPanel("guide")}
          say={say}
          checking={checking}
          showWhy={showWhy}
          onToggleWhy={() => toggle("why")}
          result={result}
          onTryAgain={onTryAgain}
          onNext={slide.next}
          last={position + 1 >= total}
          sourceText={sourceTextOf(item)}
        />
      }
      banner={
        <Verdict
          state={state}
          selfAssessed={selfAssessed}
          onSelfAssess={(gotIt) => {
            setSelfAssessed(true);
            onSelfAssess(gotIt);
          }}
          failed={Boolean(refusal?.network)}
          onRetry={onCheck}
        />
      }
      overlays={
        <Overlays
          showGuide={showGuide}
          onCloseGuide={() => setPanel(null)}
          concept={source?.concept || concept?.name || "this question"}
          source={source ?? null}
          sourceLoading={sourceLoading}
          toast={toast}
          toastKey={toastKey}
          onCloseToast={clear}
        />
      }
    >
      <QuestionBlock
        ref={questionRef}
        item={item}
        state={state}
        dispatch={dispatch}
        done={position}
        total={total}
        typeName={typeName}
        showHow={showHow}
        onToggleHow={() => setShowHow((open) => !open)}
        showing={Boolean(showing)}
        onAsk={onAsk}
      />

      <HintStack hints={state.hints} />

      <WhyBox
        open={showWhy}
        result={result}
        onReport={onReport}
        concept={concept?.name}
        item={item}
        excerpt={source?.paragraphs[0] ?? null}
      />
    </SessionLayout>
  );
}

/** The marked answer's way forward, or null while it is still being answered. */
function advanceOf(
  result: QuizV2AnswerResult | null | undefined,
  tryAgain: () => void,
  next: () => void,
): (() => void) | null {
  if (!result) return null;
  return result.can_try_again ? tryAgain : next;
}

/** Where the question came from, for the footer's source key. */
function sourceTextOf(item: QuizV2Item): string | null {
  const source = item.source_json;
  return source ? sourceLabel(source.kind, source.doc_title, source.locator) : null;
}

/**
 * What "Why?" opens, under the question (handoff §6.1).
 *
 * Never while a second attempt is on offer: the marks it holds are the key.
 */
function WhyBox({
  open,
  result,
  onReport,
  concept,
  item,
  excerpt,
}: {
  open: boolean;
  result: QuizV2AnswerResult | null | undefined;
  onReport: () => void;
  concept?: string | null;
  item: QuizV2Item;
  excerpt: string | null;
}) {
  if (!open || !result || !revealsKey(result)) return null;
  return (
    <FeedbackDetails
      result={result}
      onReport={onReport}
      why={<WhyThisQuestion concept={concept} reasons={whyOf(item)} excerpt={excerpt} />}
    />
  );
}

/**
 * The drawer and the toast, which float over the question rather than in
 * it (`Quiz Simulation.dc.html`).
 *
 * Together because they share the rule: neither may move the question. A
 * student mid-answer who looks something up, or is told why a button was
 * dark, has to find their work exactly where they left it.
 */
function Overlays({
  showGuide,
  onCloseGuide,
  concept,
  source,
  sourceLoading,
  toast,
  toastKey,
  onCloseToast,
}: {
  showGuide: boolean;
  onCloseGuide: () => void;
  concept: string;
  source: QuizV2ItemSource | null;
  sourceLoading: boolean;
  toast: { tone: ToastTone; text: string } | null;
  toastKey: number;
  onCloseToast: () => void;
}) {
  return (
    <>
      {showGuide && (
        <StudyGuideDrawer
          concept={concept}
          loading={sourceLoading}
          section={
            source && source.paragraphs.length > 0
              ? {
                  title: source.title,
                  paragraphs: source.paragraphs,
                  source: source.source || null,
                }
              : null
          }
          onClose={onCloseGuide}
        />
      )}
      {toast && (
        <QuizToast
          key={toastKey}
          tone={toast.tone}
          text={toast.text}
          onClose={onCloseToast}
        />
      )}
    </>
  );
}

/**
 * The footer's three groups, assembled (`Quiz Simulation.dc.html`).
 *
 * Split out of the session because the session's job is wiring and this is
 * the one branchy piece of it — and because its rule is easy to lose in a
 * longer function: **a dark control says why, out loud, when it is
 * pressed.** A disabled button swallows the click, and the click is the
 * only moment the student is asking what is wrong.
 */
function Controls({
  state,
  dispatch,
  answered,
  canCheck,
  canHint,
  canSkip,
  wagerNeeded,
  onCheck,
  onHint,
  onSkip,
  onOpenGuide,
  say,
  checking,
  showWhy,
  onToggleWhy,
  result,
  onTryAgain,
  onNext,
  last,
  sourceText,
}: {
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  answered: boolean;
  canCheck: boolean;
  canHint: boolean;
  canSkip: boolean;
  wagerNeeded: boolean;
  onCheck: () => void;
  onHint: () => void;
  onSkip: () => void;
  onOpenGuide: () => void;
  say: (tone: ToastTone, text: string) => void;
  /** The answer is in flight (`4-5-checking`). */
  checking: boolean;
  /** The last Check did not reach the server (`4-5-error`). */
  showWhy: boolean;
  onToggleWhy: () => void;
  /** The marked answer, once there is one. */
  result: QuizV2AnswerResult | null | undefined;
  onTryAgain: () => void;
  onNext: () => void;
  /** The last question: the CTA says what it does rather than "Continue". */
  last: boolean;
  /** Where the question came from, for the source key. */
  sourceText: string | null;
}) {
  // The simulation's three footers (Quiz Simulation.dc.html:630-666,
  // :1515): answering; a first miss with Try again on offer, which keeps
  // the Hint key; and the final verdict, where help turns into review.
  const again = Boolean(result?.can_try_again);
  const final = Boolean(result) && !again;
  const takeHint = () => {
    // Handoff ("Hints used: wager set to Unsure."): a student who needed a
    // hint cannot still claim Certain, and the alternative would poison
    // the calibration signal A127 is built on.
    dispatch({ type: "answer/wager", wager: "unsure" });
    onHint();
  };
  return (
    <SessionFooter
          left={
            // §3.3's order, left to right: Hint, then Study guide. Help
            // that belongs to THIS question comes before help that leaves
            // it — a student reaching for the footer is reaching for a
            // hint far more often than for the whole guide.
            <>
              {!final && (
                <HintButton
                  taken={state.hints.length}
                  disabled={again ? state.hints.length >= HINTS_PER_ITEM : !canHint}
                  dim={again || !canHint}
                  data-testid="quiz-v2-hint"
                  onUse={() => {
                    if (again) {
                      // Handoff §6.2: "Using a hint while the Try-again
                      // banner is showing starts attempt 2 immediately."
                      if (state.hints.length >= HINTS_PER_ITEM) return;
                      onTryAgain();
                      takeHint();
                      return;
                    }
                    if (!canHint) {
                      say("info", `You have used all ${state.hints.length} hints on this question.`);
                      return;
                    }
                    takeHint();
                  }}
                />
              )}
              {final && sourceText && (
                // The citation, as a key: the same drawer, opened from the
                // name of the thing it opens (:638).
                <Raised size="lg" onClick={onOpenGuide} data-testid="quiz-v2-source-key">
                  <span className="text-text-dim">
                    <Icon name="art-doc" size={16} />
                  </span>
                  <span className="max-w-70 truncate">{sourceText}</span>
                </Raised>
              )}
              <Raised size="lg" onClick={onOpenGuide} data-testid="quiz-v2-guide-open">
                {/* `assets/icons/warn/file.svg` -- the handoff's own
                    artwork at its own tone. */}
                <QuizArt name="file" size={16} className="text-warn" />
                {final ? "Review in study guide" : "Study guide"}
              </Raised>
            </>
          }
          wager={
            wagerNeeded || state.wager ? (
              <WagerTrack
                value={state.wager}
                hinted={state.hints.length > 0}
                disabled={state.phase !== "answering"}
                // Gone once the answer is marked (`wagerOp`, :1501): it was
                // a judgement to make before the verdict, and a track left
                // on screen beside the verdict reads as still adjustable.
                hidden={Boolean(result)}
                onChange={(w) => dispatch({ type: "answer/wager", wager: w })}
              />
            ) : null
          }
          right={
            result ? (
              <>
                {final && (
                  <Raised
                    size="lg"
                    onClick={onToggleWhy}
                    aria-expanded={showWhy}
                    data-testid="quiz-v2-why-open"
                  >
                    {showWhy ? "Hide why" : "Why?"}
                  </Raised>
                )}
                <FeedbackCta
                  result={result}
                  onTryAgain={onTryAgain}
                  onNext={onNext}
                  // The handoff's CTA is "Continue"; the last question says
                  // what it actually does, because "Continue" at the end of
                  // a quiz reads as "there is more" and there is not.
                  nextLabel={last ? "Finish" : "Continue"}
                />
              </>
            ) : (
              <>
                {/* §6.5: no Skip in the retry round, on a question that has
                    already come back, or on the last one. */}
                {offersSkip(state) && (
                  <SkipButton
                    open={canSkip}
                    onSkip={() => {
                      if (!canSkip) return say("warn", "Use all 3 hints to unlock Skip.");
                      onSkip();
                      return say("info", "Skipped. It comes back at the end.");
                    }}
                  />
                )}
                <CheckButton
                  ready={canCheck}
                  checking={checking}
                  onCheck={() => {
                    if (canCheck) {
                      onCheck();
                      return;
                    }
                    // In the order the student will do them: answer, then
                    // say how sure. Naming the wager while the question is
                    // still blank sends them to the wrong control.
                    say(
                      "info",
                      !answered ? "Answer the question first." : "Set how sure you are first.",
                    );
                  }}
                />
              </>
            )
          }
        />
  );
}

/**
 * §16.5's reasons, off the item the server planned.
 *
 * Read defensively rather than typed into `QuizV2Item`: `generation_meta`
 * is a plaintext bag of enums and numbers (§3.2) whose shape the server
 * owns, and a popover is not worth a type error on a field a future
 * version might word differently.
 */
function whyOf(item: QuizV2Item): string[] {
  const why = (item.generation_meta as { why?: unknown } | undefined)?.why;
  return Array.isArray(why) ? why.filter((r): r is string => typeof r === "string") : [];
}

/**
 * The meta row's six answers (`Quiz Simulation.dc.html`).
 *
 * A function rather than an inline object because it is six independent
 * reads of four different sources, and reading it beside the layout is how
 * you check that the concept chip and the time come from the same question
 * the body is showing.
 */
function metaOf(
  state: QuizV2State,
  item: QuizV2Item,
  concept: QuizV2SessionConcept | undefined,
  watch: StopwatchControls | undefined,
): SessionMeta {
  return {
    concept: concept?.name,
    conceptColor: concept ? CONCEPT_DOT[tierOf(concept.mastery)] : null,
    source: item.source_json ? (
      <QuizSourceChip
        kind={item.source_json.kind}
        docTitle={item.source_json.doc_title}
        locator={item.source_json.locator}
      />
    ) : null,
    returning: item.is_returning === true,
    retry: state.round === "retry",
    // Hidden with the stopwatch: a student who turned the clock off should
    // not be shown one chip of it anyway.
    itemTime: watch && !watch.hidden ? format(watch.itemMs) : null,
    wager: state.wager ? (WAGERS.find((w) => w.value === state.wager)?.label ?? null) : null,
  };
}

/**
 * The prerequisite banner, the question, the how-to popover and the type's
 * own renderer — the part of the screen the student is actually reading.
 *
 * Split out of the session because the session's job is wiring, and this
 * is the one piece of it that is layout. It takes the question's focus ref
 * so a new question still lands a keyboard user on the question (A135).
 */
const QuestionBlock = React.forwardRef<HTMLDivElement, {
  item: QuizV2Item;
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  done: number;
  total: number;
  typeName?: string;
  showHow: boolean;
  onToggleHow: () => void;
  showing: boolean;
  onAsk?: TypeProps["onAsk"];
}>(function QuestionBlock(
  { item, state, dispatch, done, total, typeName, showHow, onToggleHow, showing, onAsk },
  ref,
) {
  const { Component } = rendererFor(item.type);
  return (
      <div
        ref={ref}
        tabIndex={-1}
        // The heading a screen reader lands on after Next. Without it the
        // student is told only that something changed.
        aria-label={`Question ${done + 1} of ${total}`}
        // The simulator has no box here: the warm-up, the prompt and the
        // answer are children of the 18px column (:229). This one exists
        // for the screen reader's landing, so it keeps the column's gap.
        className="flex flex-col gap-stack outline-none"
        data-testid="quiz-v2-question"
      >
        {item.is_prereq_warmup && (
          // §6.6: this concept rests on one the student has not got yet,
          // so the quiz asks the earlier thing first — and says so, or a
          // question about last month's material looks like a mistake.
          <div
            role="status"
            className={cn(
              "flex items-center gap-3 rounded-[12px] bg-info-soft px-4.5 py-3 text-base",
              s.up,
            )}
            data-testid="quiz-v2-warmup"
          >
            <Icon name="art-bulb" size={18} />
            <span className="font-semibold">
              A warm-up first — this one builds on something earlier.
            </span>
          </div>
        )}
        <div className="relative flex items-start gap-3">
          <h2
            // The simulation's prompt (Quiz Simulation.dc.html:237): the UI
            // sans at 700, line-height 1.3, -0.01em, wrapped `pretty`. Its
            // 28px is 22 here (brief §4). The handoff's prose (§4.2) gives
            // prompts and screen titles one face, Aleo 600; the simulation
            // only sets its screen TITLES in Aleo and asks every question
            // in the sans, and the simulation is what is being ported.
            className="m-0 min-w-0 flex-1 text-2xl leading-[1.3] font-bold tracking-[-0.01em] text-pretty"
            data-testid="quiz-v2-prompt"
          >
            {String(item.payload.prompt ?? "")}
          </h2>
          <button
            type="button"
            onClick={onToggleHow}
            aria-expanded={showHow}
            aria-label="How to answer this question"
            title="How to answer"
            className={cn(
              // 32 round, as drawn (:238). The simulation sits it 3px down
              // to centre it on a 28px prompt's first line; on the 22px
              // prompt the same centring is 2px up.
              "-mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] transition-colors",
              showHow
                ? "border-brand-forest-bright bg-sap-50 text-brand-forest"
                : "border-border-strong bg-bg-panel text-ink-500 hover:border-accent hover:text-accent",
            )}
            data-testid="quiz-v2-how-to"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5M12 18h.01" />
            </svg>
          </button>
          {showHow && (
            // A popover over the question rather than a block pushed in
            // under it: a student who asks what the controls do is
            // looking AT the controls, and moving them down the page as
            // they ask is the opposite of an answer.
            <div
              role="dialog"
              aria-label="How to answer"
              className={cn(
                "absolute top-11 right-0 z-20 flex w-80.5 flex-col gap-2 rounded-lg border border-border bg-bg-panel p-3 shadow-[var(--quiz-shadow-pop)]",
                s.upFast,
              )}
              data-testid="quiz-v2-how-to-popover"
            >
              <div className="flex items-center gap-2">
                <span className="flex-1 text-base font-bold">{typeName ?? "How to answer"}</span>
                <button
                  type="button"
                  onClick={onToggleHow}
                  aria-label="Close"
                  className="grid size-7 place-items-center rounded-sm text-text-dim hover:bg-bg-subtle"
                  data-testid="quiz-v2-how-to-close"
                >
                  <Icon name="x" size={11} />
                </button>
              </div>
              <HowToAnswer type={item.type} typeName={typeName} variant={item.variant} />
            </div>
          )}
        </div>

        {/* §5.2's verdict motion. Wrong SHAKES, correct POPS, partly
            does neither — the component itself moves, not a banner over
            it, so the thing that reacts is the thing the student just
            touched. Keyed on the attempt so a second wrong answer shakes
            again instead of sitting at the end of its keyframes; `partial`
            and the ungraded outcomes deliberately get no class at all. */}
        <div
          key={`ans:${state.result?.outcome ?? "open"}:${state.attempt}`}
          className={cn(
            showing && state.result?.outcome === "wrong" && s.shake,
            showing && state.result?.outcome === "correct" && s.pop,
          )}
        >
        <Component
          payload={item.payload}
          draft={state.draft}
          onDraft={(value) => dispatch({ type: "answer/draft", value })}
          onAsk={onAsk}
          locked={state.phase !== "answering"}
          result={
            showing && revealsKey(state.result!)
              ? {
                  outcome: state.result!.outcome,
                  parts: partMap(state.result!),
                  key: state.result!.key,
                }
              : null
          }
        />
        </div>
      </div>

  );
});

/** The grader's part marks, in the shape a renderer marks its own parts with. */
function partMap(result: { feedback: { parts: { label: string; correct: boolean | null }[] } }) {
  const out: Record<string, boolean> = {};
  result.feedback.parts.forEach((part, i) => {
    // `null` ("not decided") is left OUT rather than written as false: a
    // renderer that drew it would mark something wrong that nobody judged.
    if (part.correct !== null) out[part.label || String(i)] = part.correct;
  });
  return out;
}
