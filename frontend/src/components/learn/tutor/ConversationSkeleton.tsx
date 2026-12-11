"use client";
// A conversation on its way (owner, 2026-12-07: a switch to another chat went
// blank while it loaded): the log's shape — the student's message on the
// right, the tutor's turn of a few lines on the left, twice — in the
// skeleton's shimmer, where the messages will be. In the live log (the
// composer stays under it, waiting) or, for a transcript on its way, alone in
// the conversation's column.
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { CHAT_COLUMN, TUTOR_ROW } from "@/components/chat/ChatPanel";

const LINE = 14;
const BUBBLE = 44;
/** Two exchanges: the student's message's width, then the tutor turn's lines'. */
const EXCHANGES = [
  { said: "45%", lines: ["100%", "92%", "60%"] },
  { said: "30%", lines: ["96%", "70%"] },
] as const;

export function ConversationSkeleton() {
  return (
    <div role="status" aria-label="Loading the conversation" data-testid="tutor-conversation-loading" className="flex flex-col gap-4">
      {EXCHANGES.map((x, i) => (
        <div key={i} className="flex flex-col gap-4">
          <Skeleton width={x.said} height={BUBBLE} radius="var(--r-lg)" className="self-end" />
          <div className={cn(TUTOR_ROW, "w-full")}>
            <Skeleton circle width={32} height={32} className="absolute -top-1 left-0" />
            {x.lines.map((w, j) => <Skeleton key={j} width={w} height={LINE} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A transcript on its way: the skeleton where its log will be, no composer. */
export function TranscriptSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cn("flex flex-col py-8", CHAT_COLUMN)}>
        <ConversationSkeleton />
      </div>
    </div>
  );
}
