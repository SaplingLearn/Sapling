"use client";
// The open check in the conversation: a tutor turn where it was posed (a
// written answer is typed in the composer), then its open "why" prompt
// (spec §13 A139 — ungraded, so it sits under the check's turn).
import { ChatIndent } from "../chat/ChatPanel";
import type { Draft, HintView } from "./loopShared";
import type { LoopCheckItem, LoopSelfExplain } from "@/lib/api";
import type { HintLadderView } from "./question/HintLadder";
import { CheckCard } from "./CheckCard";
import { SelfExplainCard } from "./SelfExplainCard";

export function LoopCheckCard({ item, conceptName, draft, setDraft, busy, hint, hintBusy, hintRetry, ladder,
  inlineActions, onSubmit, onIdk, onHint, selfExplain, explainBusy, onExplainDraft, onExplainSend, onExplainSkip,
}: {
  item: LoopCheckItem;
  conceptName: string | null;
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  busy: boolean;
  hint: HintView;
  hintBusy: boolean;
  hintRetry: boolean;
  ladder: HintLadderView;
  inlineActions: boolean;
  onSubmit: () => void;
  onIdk: () => void;
  onHint: () => void;
  selfExplain: LoopSelfExplain | null;
  explainBusy: boolean;
  onExplainDraft: (held: boolean) => void;
  onExplainSend: (reply: string) => void;
  onExplainSkip: () => void;
}) {
  return (
    <>
      <CheckCard
        key={item.question_hash}
        item={item}
        conceptName={conceptName}
        draft={draft}
        setDraft={setDraft}
        busy={busy}
        hint={hint}
        hintBusy={hintBusy}
        hintRetry={hintRetry}
        ladder={ladder}
        inlineActions={inlineActions}
        onSubmit={onSubmit}
        onIdk={onIdk}
        onHint={onHint}
      />
      {selfExplain && (
        // spec §13 A139: the worked example's (or shown solution's) "why"
        // prompt, under the hint (ungraded, so after the check's turn)
        <ChatIndent>
          <SelfExplainCard
            key={selfExplain.prompt_id}
            prompt={selfExplain}
            busy={explainBusy || busy} saving={explainBusy} onDraft={onExplainDraft}
            onSend={onExplainSend}
            onSkip={onExplainSkip}
          />
        </ChatIndent>
      )}
    </>
  );
}
