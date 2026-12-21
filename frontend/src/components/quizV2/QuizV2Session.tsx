"use client";

/**
 * One question, assembled (spec §9.2).
 *
 * The session frame, the progress line, the question card with the type's
 * own renderer in it, the hints, the verdict and the action row. This is
 * the only place that knows they go together, which is what keeps the
 * twenty-six renderers ignorant of hints, wagers and everything else they
 * should not have to think about.
 *
 * **The keyboard is here, not in the types.** Enter checks, H takes a hint,
 * 1–3 say how sure, ? opens the shortcuts. A type that handled Enter itself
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
import { useToast, type ToastVariant } from "@/components/ToastProvider";
import { ProgressDots } from "@/components/ui/ProgressDots";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Popover, PopoverAnchor, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import { Tooltip } from "@/components/ui/Tooltip";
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
  retryFollows,
} from "@/lib/quizV2/machine";
import type { QuizV2Event, QuizV2State } from "@/lib/quizV2/machine";
import { useSlideOut } from "@/lib/quizV2/useSlideOut";
import type { QuizV2AnswerResult, QuizV2Item, QuizV2ItemSource } from "@/lib/quizV2/types";

import { CheckFailed, Feedback, FeedbackCta, FeedbackDetails, NOTICE, revealsKey } from "./Feedback";
import { SessionLayout, ShortcutsButton, type QuizExit } from "./SessionLayout";
import { QuizProgress, sourceLabel } from "./SessionChrome";
import { ShortcutsPanel, StudyGuideDrawer, WhyThisQuestion, type ToastTone } from "./panels";
import {
  CheckButton,
  HowSure,
  SessionFooter,
  SkipButton,
} from "./SessionFooter";
import { Raised, quizStyles as s } from "./kit";
import { CARD } from "./sessionPanes";
import { isTyping, useQuizShortcuts } from "./useQuizShortcuts";
import type { Refusal } from "@/lib/quizV2/refusals";
import { HowToAnswer } from "./previews/HowToAnswer";
import { isAnswered, rendererFor } from "./types";
import type { TypeProps } from "./types/contract";
import { StemBox } from "./types/TypeAText";

export interface QuizV2SessionProps {
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  /** The quiz's title and the way out, for the session frame's top bar. */
  title: string;
  exit: QuizExit | null;
  onCheck: () => void;
  onHint: () => void;
  onSkip: () => void;
  onTryAgain: () => void;
  onSelfAssess: (gotIt: boolean) => void;
  onReport: () => void;
  onNext: () => void;
  /** §9.3: "Skip to results", offered through the retry round. */
  onSkipToResults?: () => void;
  /** The catalog's display name for this type ("Multiple choice"). */
  typeName?: string;
  /** The answer is in flight. The screen owns it: it owns the request.
   *  Check keeps its width and swaps its label for a spinner, because the
   *  row must not reflow at the exact moment the student is waiting to
   *  find out whether they were right. */
  checking?: boolean;
  /** What the server refused, in its own words (§7). A refusal is said in
   *  the app's toast; the one that is the network is said above Check
   *  instead, because there the answer is still in the box and pressing
   *  Check again is the whole remedy. */
  refusal?: Refusal | null;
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
 * §5.3's ladder, under the question's prompt, where the student is reading.
 *
 * Every hint the student has taken stays on screen. Collapsing the
 * earlier ones would make the third hint read as the only help there was,
 * and the ladder is the point: each rung says less than the one after it.
 * A rule and a bulb mark it as help, not as part of the question; a new
 * rung fades in, it does not bounce.
 */
function HintStack({ hints }: { hints: { text: string }[] }) {
  if (hints.length === 0) return null;
  return (
    <ol
      className="m-0 flex list-none flex-col gap-3 p-0"
      aria-label="Hints"
      data-testid="quiz-v2-hints"
    >
      {hints.map((hint, i) => (
        <li key={i} className={cn("flex items-start gap-2.5 text-base", s.fade)}>
          <span
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-warn-soft text-xs font-semibold text-warn-ink tabular-nums"
            aria-hidden="true"
          >
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 leading-normal text-text">
            <span className="sr-only">Hint {i + 1}: </span>
            {hint.text}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Hint, in the question's corner beside "?". The hints open in a card under
 * it that floats over the question rather than pushing the answers down,
 * and stays open while the student answers (a press outside does not close
 * it; × or Escape does). The first press asks for the first hint; once one
 * is taken the button opens the card, and the card asks for the next. After
 * a first miss a hint also starts the second attempt (handoff §6.2); on a
 * final verdict it is gone, and "Why?" takes over.
 */
function HintChip({
  state,
  dispatch,
  canHint,
  result,
  onHint,
  onTryAgain,
}: {
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  canHint: boolean;
  result: QuizV2AnswerResult | null | undefined;
  onHint: () => void;
  onTryAgain: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const again = Boolean(result?.can_try_again);
  const taken = state.hints.length;
  const usable = again ? taken < HINTS_PER_ITEM : canHint;
  const final = Boolean(result && !again);
  React.useEffect(() => {
    if (final) setOpen(false);
  }, [final]);
  if (final) return null;

  const ask = () => {
    if (!usable) return;
    if (again) onTryAgain();
    // A student who needed a hint cannot still claim Certain, and the
    // alternative would poison the calibration signal A127 is built on.
    dispatch({ type: "answer/wager", wager: "unsure" });
    onHint();
  };
  const left = HINTS_PER_ITEM - taken;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          aria-disabled={!usable && taken === 0}
          aria-expanded={open}
          className={cn(
            "-mt-px h-7 shrink-0 gap-1.5 px-2.5 max-md:-mt-1 max-md:h-8",
            !usable && taken === 0 && "text-text-muted",
            open && "border-warn bg-warn-soft",
          )}
          onClick={(e) => {
            if (taken === 0) {
              // Nothing to show yet: this press is the ask.
              if (!usable) {
                e.preventDefault();
                return;
              }
              ask();
            }
          }}
          data-testid="quiz-v2-hint"
        >
          <Icon name="art-bulb" size={13} />
          Hint
          <ProgressDots
            orientation="row"
            total={HINTS_PER_ITEM}
            current={-1}
            answered={taken}
            ariaLabel={`${taken} of ${HINTS_PER_ITEM} hints used`}
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        label="Hints"
        align="end"
        width="w-88 max-w-[calc(100vw-2rem)]"
        // It stays while the student answers: a press on the question is
        // using the hint, not dismissing it.
        onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => e.preventDefault()}
        data-testid="quiz-v2-hint-card"
      >
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-semibold text-text">
            <span className="text-warn-ink" aria-hidden="true">
              <Icon name="art-bulb" size={14} />
            </span>
            Hints
          </span>
          <PopoverClose asChild>
            <Button size="sm" aria-label="Close hints" className="size-7 justify-center p-0 text-text-muted">
              <Icon name="x" size={14} />
            </Button>
          </PopoverClose>
        </div>
        {taken === 0 ? (
          <p className="m-0 text-sm text-text-muted" role="status">
            Getting a hint…
          </p>
        ) : (
          <HintStack hints={state.hints} />
        )}
        {taken > 0 && left > 0 && (
          <Button
            size="sm"
            aria-disabled={!usable}
            className={cn("self-start", !usable && "text-text-muted")}
            onClick={ask}
            data-testid="quiz-v2-hint-next"
          >
            Another hint ({left} left)
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * What stands directly above the action row, inside the sticky bar: the
 * verdict on a marked answer, the reason there is none when Check did not
 * reach the server, or the one line that says a hint fixed the wager.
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
}: {
  state: QuizV2State;
  selfAssessed: boolean;
  onSelfAssess: (gotIt: boolean) => void;
  /** The check did not come back: the bar says so instead of a verdict. */
  failed: boolean;
}) {
  if (state.phase === "feedback" && state.result) {
    return (
      <Feedback
        result={state.result}
        onSelfAssess={needsSelfAssess(state) ? onSelfAssess : undefined}
        selfAssessed={selfAssessed}
        attemptLabel={
          state.result.can_try_again ? `Attempt ${state.attempt} of ${MAX_ATTEMPTS}` : undefined
        }
        // §6.2's labels change on the second attempt and again in the
        // retry round: "Got it", "Here's the right answer", "Fixed it".
        // The verdict cannot know which it is on its own: the attempt
        // number and the round belong to the session.
        attemptNumber={state.attempt}
        isRetry={state.round === "retry"}
      />
    );
  }
  if (state.phase !== "answering") return null;
  if (failed) return <CheckFailed />;
  // Nothing while answering: a line here would push the bar up as hints
  // are taken. The wager control already shows Unsure, and its other two
  // choices say why they are off.
  return null;
}

const TOAST: Record<ToastTone, ToastVariant> = { info: "info", warn: "warn", ok: "success" };

/**
 * The one line of explanation, in the app's own toast.
 *
 * Two sources, one toast. The session itself says why a dark control
 * refused ("Answer the question first"), and the SERVER says why it
 * refused ("Try the hints first: skip opens once you've used all three").
 * They are the same kind of thing to a student, so they are the same thing
 * on screen.
 *
 * One at a time: pressing the same dark button twice replaces the line
 * rather than stacking a second copy of it, and a new question starts with
 * nothing to explain.
 */
function useSay(itemId: string | undefined, refusal: Refusal | null | undefined) {
  const toast = useToast();
  const shown = React.useRef<number | null>(null);
  const say = React.useCallback(
    (tone: ToastTone, text: string) => {
      if (shown.current !== null) toast.dismiss(shown.current);
      shown.current = toast.show(text, { variant: TOAST[tone] });
    },
    [toast],
  );

  React.useEffect(
    () => () => {
      if (shown.current !== null) toast.dismiss(shown.current);
      shown.current = null;
    },
    [itemId, toast],
  );

  React.useEffect(() => {
    // The network's refusal is said above Check (`CheckFailed`), once.
    if (refusal && !refusal.network) say(refusal.tone, refusal.text);
  }, [refusal, say]);

  return say;
}

export { isTyping };

/** Which panel is over the question. Only one is ever useful at a time. */
type Panel = "guide" | "why" | "keys" | null;

export function QuizV2Session({
  state,
  dispatch,
  title,
  exit,
  onCheck,
  onHint,
  onSkip,
  onTryAgain,
  onSelfAssess,
  onReport,
  onNext,
  onSkipToResults,
  typeName,
  checking = false,
  refusal = null,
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
  const say = useSay(item?.id, refusal);
  const questionRef = React.useRef<HTMLElement>(null);
  const whyRef = React.useRef<HTMLElement>(null);

  const answered = item ? isAnswered(item.type, state.draft, item.payload) : false;
  const canCheck = canCheckNow(state, answered);
  const canHint = canHintNow(state);
  const showing = state.phase === "feedback" && state.result;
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
  // row, and a keyboard user must not be left on a key that is gone.
  React.useEffect(() => {
    if (state.attempt > 1) questionRef.current?.focus();
  }, [state.attempt]);

  // "Why?" opens under the question, which on a tall one is below the
  // fold: bring it into view, since its button is in the bar.
  React.useEffect(() => {
    if (showWhy) whyRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [showWhy]);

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
    // 1 / 2 / 3 say how sure and change it, until Check or a hint.
    canWager: canWagerNow(state),
    onCheck,
    onHint,
    // `?` is the key card, G the guide, each open or shut, and Escape
    // closes the guide, the key card and the how-to from wherever focus is.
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
      title={title}
      exit={exit}
      slideKey={item.id}
      leaving={slide.leaving}
      progress={
        <QuizProgress
          position={position}
          done={done}
          total={total}
          retry={state.round === "retry"}
          kind={typeName}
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
        />
      }
      footer={
        <Controls
          keys={
            // The keyboard's card, at the bottom bar's left end. The
            // material is still one key away (G).
            <ShortcutsButton open={showKeys} onToggle={() => toggle("keys")}>
              <ShortcutsPanel onClose={() => setPanel(null)} />
            </ShortcutsButton>
          }
          state={state}
          dispatch={dispatch}
          canCheck={canCheck}
          onCheck={onCheck}
          onSkip={onSkip}
          onSkipToResults={onSkipToResults}
          say={say}
          checking={checking}
          showWhy={showWhy}
          onToggleWhy={() => toggle("why")}
          result={result}
          onTryAgain={onTryAgain}
          onNext={slide.next}
          // Not the last when a retry round follows it (§9.3): "Finish"
          // on a question with more behind it would be untrue.
          last={position + 1 >= total && !retryFollows(state)}
        />
      }
      overlays={
        showGuide && (
          <StudyGuideDrawer
            concept={source?.concept || concept?.name || "this question"}
            loading={sourceLoading}
            section={sectionOf(source)}
            onClose={() => setPanel(null)}
          />
        )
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
        onHowChange={setShowHow}
        showing={Boolean(showing)}
        onAsk={onAsk}
        hint={
          <HintChip
            state={state}
            dispatch={dispatch}
            canHint={canHint}
            result={result}
            onHint={onHint}
            onTryAgain={onTryAgain}
          />
        }
      />

      {/* Never while a second attempt is on offer: the marks are the key. */}
      {showWhy && result && revealsKey(result) && (
        <FeedbackDetails
          panelRef={whyRef}
          result={result}
          onReport={onReport}
          why={
            <WhyThisQuestion
              concept={concept?.name}
              reasons={whyOf(item)}
              excerpt={source?.paragraphs[0] ?? null}
              source={sourceTextOf(item)}
            />
          }
        />
      )}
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

/** Where the question came from, named once, in what "Why?" opens. */
function sourceTextOf(item: QuizV2Item): string | null {
  const source = item.source_json;
  return source ? sourceLabel(source.kind, source.doc_title, source.locator, source.source_kind) : null;
}

/** The drawer's section, or none when the material has no passage. */
function sectionOf(source: QuizV2ItemSource | null | undefined) {
  if (!source || source.paragraphs.length === 0) return null;
  return { title: source.title, paragraphs: source.paragraphs, source: source.source || null };
}

/**
 * The action row, assembled: "How sure?" leading, then the help, the ghost
 * opt-out, and the one primary action last (`SessionFooter`).
 *
 * Split out of the session because the session's job is wiring and this is
 * the one branchy piece of it, and because its rule is easy to lose in a
 * longer function: **a dark control says why, out loud, when it is
 * pressed.** A disabled button swallows the click, and the click is the
 * only moment the student is asking what is wrong.
 */
function Controls({
  keys,
  state,
  dispatch,
  canCheck,
  onCheck,
  onSkip,
  onSkipToResults,
  say,
  checking,
  showWhy,
  onToggleWhy,
  result,
  onTryAgain,
  onNext,
  last,
}: {
  /** The bar's left end: the keyboard shortcuts button. */
  keys: React.ReactNode;
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  canCheck: boolean;
  onCheck: () => void;
  onSkip: () => void;
  onSkipToResults?: () => void;
  say: (tone: ToastTone, text: string) => void;
  /** The answer is in flight. */
  checking: boolean;
  showWhy: boolean;
  onToggleWhy: () => void;
  /** The marked answer, once there is one. */
  result: QuizV2AnswerResult | null | undefined;
  onTryAgain: () => void;
  onNext: () => void;
  /** The last question: the primary says what it does rather than "Continue". */
  last: boolean;
}) {
  // Three rows: answering; a first miss with Try again on offer, which
  // keeps the Hint key; and the final verdict, where help turns into "Why?".
  const again = Boolean(result?.can_try_again);
  const final = Boolean(result) && !again;
  const canSkip = canSkipNow(state);
  // §9.3: the retry round is extra, and its way past is always there: the
  // row's ghost opt-out, where Skip is in the main round. Not on the last
  // one's verdict, where the primary already says Finish.
  const skipToResults = state.round === "retry" && onSkipToResults && !(final && last) && (
    <Button variant="ghost" onClick={onSkipToResults} data-testid="quiz-v2-retry-skip">
      Skip to results
    </Button>
  );

  if (result) {
    return (
      <SessionFooter start={keys}>
        {final && (
          <Raised onClick={onToggleWhy} aria-expanded={showWhy} data-testid="quiz-v2-why-open">
            {showWhy ? "Hide why" : "Why?"}
          </Raised>
        )}
        {skipToResults}
        <FeedbackCta
          result={result}
          onTryAgain={onTryAgain}
          onNext={onNext}
          // The last question says what the key does, because "Continue"
          // at the end of a quiz reads as "there is more" and there is not.
          nextLabel={last ? "Finish" : "Continue"}
        />
      </SessionFooter>
    );
  }

  return (
    <SessionFooter
      start={keys}
      leading={
        (needsWager(state) || state.wager) && (
          <HowSure
            value={state.wager}
            hinted={state.hints.length > 0}
            disabled={state.phase !== "answering"}
            onChange={(wager) => dispatch({ type: "answer/wager", wager })}
          />
        )
      }
    >
      {skipToResults}
      {/* §6.5: no Skip in the retry round, on a question that has already
          come back, or on the last one. */}
      {offersSkip(state) && (
        <SkipButton
          open={canSkip}
          onSkip={() => {
            // Locked: its tooltip says what unlocks it, and a press does
            // nothing rather than raise a message over the question.
            if (!canSkip) return;
            onSkip();
            return say("info", "Skipped. It comes back at the end.");
          }}
        />
      )}
      <CheckButton
        ready={canCheck}
        checking={checking}
        onCheck={() => {
          if (canCheck) return onCheck();
          // The answer is the one thing Check waits for: how sure is
          // optional.
          return say("info", "Answer the question first.");
        }}
      />
    </SessionFooter>
  );
}

/**
 * §16.5's reasons, off the item the server planned.
 *
 * Read defensively rather than typed into `QuizV2Item`: `generation_meta`
 * is a plaintext bag of enums and numbers (§3.2) whose shape the server
 * owns, and a panel is not worth a type error on a field a future version
 * might word differently.
 */
function whyOf(item: QuizV2Item): string[] {
  const why = (item.generation_meta as { why?: unknown } | undefined)?.why;
  return Array.isArray(why) ? why.filter((r): r is string => typeof r === "string") : [];
}

/**
 * The prompt's row: the prompt (`children`), the "How to answer" button on
 * its first line, and that button's popover.
 *
 * A house `Popover` over the question rather than a block pushed in under
 * it: a student who asks what the controls do is looking AT the controls,
 * and moving them down the page as they ask is the opposite of an answer.
 *
 * It hangs from the whole ROW, not from the button, so it opens under the
 * prompt's last line and never over the prompt. On a phone it is the row's
 * width, which is the card's: hung from the button it was a 320px card over
 * a 316px column, covering the prompt it was opened to explain.
 */
function PromptRow({
  item,
  typeName,
  open,
  onOpenChange,
  aside,
  children,
}: {
  item: QuizV2Item;
  typeName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Beside "?", before it: the Hint button. */
  aside?: React.ReactNode;
  /** The prompt. */
  children: React.ReactNode;
}) {
  const howRef = React.useRef<HTMLButtonElement>(null);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>
        <div className="flex items-start gap-3">
          {children}
          {aside}
          <Tooltip content="How to answer">
            <PopoverTrigger asChild>
              <Button
                ref={howRef}
                aria-label="How to answer this question"
                className={cn(
                  // A 28px round on the prompt's 25px first line: a pixel up
                  // centres it on that line. 32px under a finger, on a phone.
                  "-mt-px size-7 shrink-0 justify-center rounded-full p-0 text-text-muted max-md:-mt-1 max-md:size-8",
                  open && "border-accent bg-sap-50 text-brand-forest",
                )}
                data-testid="quiz-v2-how-to"
              >
                {/* The app's icon set has no question mark. */}
                <svg
                  width="14"
                  height="14"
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
              </Button>
            </PopoverTrigger>
          </Tooltip>
        </div>
      </PopoverAnchor>
      <PopoverContent
        label="How to answer"
        side="bottom"
        align="end"
        // Over the question, under the leave dialog and the drawer: a
        // house popover's own layer is above both. The row's width on a
        // phone (Radix names its anchor's width), the card's own above.
        className="z-150 gap-2 p-3 max-md:w-(--radix-popover-trigger-width)"
        data-testid="quiz-v2-how-to-popover"
        // It stays while the student tries the controls it describes: a
        // press on the question does not dismiss it.
        onInteractOutside={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          // Focus goes back to the "?" only when closing left it nowhere.
          // A new question has already taken it (A135), and a student who
          // clicked into the answer keeps their place.
          event.preventDefault();
          if (document.activeElement === document.body) howRef.current?.focus();
        }}
      >
        <div className="flex items-center gap-2">
          {/* The type's name, once: the popover's own header. */}
          <span className="flex-1 text-base font-semibold text-text">{typeName ?? "How to answer"}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="size-7 justify-center p-0 text-text-muted max-md:size-8"
            data-testid="quiz-v2-how-to-close"
          >
            <Icon name="x" size={12} />
          </Button>
        </div>
        <HowToAnswer type={item.type} variant={item.variant} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The question card: the prompt, the how-to beside its first line, and the
 * type's own renderer under it, one gap apart.
 *
 * Split out of the session because the session's job is wiring, and this
 * is the one piece of it that is layout. It takes the question's focus ref
 * so a new question still lands a keyboard user on the question (A135).
 */
const QuestionBlock = React.forwardRef<HTMLElement, {
  item: QuizV2Item;
  state: QuizV2State;
  dispatch: (event: QuizV2Event) => void;
  done: number;
  total: number;
  typeName?: string;
  showHow: boolean;
  /** The how-to opened or shut: its button, its close, Escape. */
  onHowChange: (open: boolean) => void;
  showing: boolean;
  onAsk?: TypeProps["onAsk"];
  /** The Hint button, beside "?" (`HintChip`). */
  hint?: React.ReactNode;
}>(function QuestionBlock(
  { item, state, dispatch, done, total, typeName, showHow, onHowChange, showing, onAsk, hint },
  ref,
) {
  const { Component, ownStem } = rendererFor(item.type);
  const marked = showing ? state.result : null;
  // The setup text. A few types place it themselves; for every other one
  // it is drawn here, once, so a stem is never served and not shown.
  const stem = ownStem ? "" : stemOf(item.payload);
  return (
    <section
      ref={ref}
      tabIndex={-1}
      // The region a screen reader lands on after Continue. Without it the
      // student is told only that something changed.
      aria-label={`Question ${done + 1} of ${total}`}
      className={cn(CARD, "gap-5 p-6 outline-none max-md:p-4")}
      data-testid="quiz-v2-question"
    >
      {item.is_returning === true && (
        // §9.2: the student skipped this one and it has come back.
        <Chip
          variant="info"
          className="self-start"
          icon={<Icon name="clock" size={12} />}
          data-testid="quiz-v2-returning"
        >
          Skipped earlier
        </Chip>
      )}
      {item.is_prereq_warmup && (
        // §6.6: this concept rests on one the student has not got yet, so
        // the quiz asks the earlier thing first, and says so, or a question
        // about last month's material looks like a mistake.
        <div
          role="status"
          className={cn("flex items-center gap-2.5 border-info/30 bg-info-soft text-base text-text", NOTICE)}
          data-testid="quiz-v2-warmup"
        >
          <span className="shrink-0 text-info">
            <Icon name="art-bulb" size={16} />
          </span>
          A warm-up first: this one builds on something earlier.
        </div>
      )}
      <PromptRow item={item} typeName={typeName} open={showHow} onOpenChange={onHowChange} aside={hint}>
        <h2
          // The Tutor's question (`learn/question/QuestionCard`): the serif
          // at 18px/600, line-height 1.4.
          className="m-0 min-w-0 flex-1 font-serif text-xl leading-[1.4] font-semibold text-pretty text-text [overflow-wrap:anywhere]"
          data-testid="quiz-v2-prompt"
        >
          {String(item.payload.prompt ?? "")}
        </h2>
      </PromptRow>

      <StemBox text={stem} />

      {/* §5.2's verdict motion. Wrong SHAKES, correct POPS, partly does
          neither: the answer itself moves, not a banner over it, so the
          thing that reacts is the thing the student just touched. Keyed on
          the attempt so a second wrong answer shakes again instead of
          sitting at the end of its keyframes. */}
      <div
        key={`ans:${state.result?.outcome ?? "open"}:${state.attempt}`}
        className={cn(
          marked?.outcome === "wrong" && s.shake,
          marked?.outcome === "correct" && s.pop,
        )}
      >
        <Component
          payload={item.payload}
          draft={state.draft}
          onDraft={(value) => dispatch({ type: "answer/draft", value })}
          onAsk={onAsk}
          locked={state.phase !== "answering"}
          result={
            marked && revealsKey(marked)
              ? { outcome: marked.outcome, parts: partMap(marked), key: marked.key }
              : null
          }
        />
      </div>
    </section>
  );
});

/** A payload's setup text, or "" when it has none worth a box. */
function stemOf(payload: Record<string, unknown>): string {
  return typeof payload.stem === "string" ? payload.stem.trim() : "";
}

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
