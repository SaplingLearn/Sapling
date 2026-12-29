import React from "react";
import Link from "next/link";

import { FullHeightScreen } from "@/components/FullHeightScreen";
import { Button } from "@/components/ui/Button";
import { ApiError } from "@/lib/apiError";
import { cn } from "@/lib/cn";

import { BAR } from "./bar";

/** One blank page, where the first page will be. */
export function PageSkeleton({ overlay = false }: { overlay?: boolean }) {
  return (
    <div className={cn("overflow-hidden py-4 px-3 bg-ink-0", overlay ? "absolute inset-0" : "flex-1 min-h-0")}>
      <div className="skeleton w-full max-w-200 aspect-[1/1.414] mx-auto" />
    </div>
  );
}

/** The bar and a page, before the document is known. The button's place is
 *  held at the bar's right end so that nothing jumps when it arrives. */
export function OriginalSkeleton() {
  return (
    <FullHeightScreen>
      <div
        data-sap-surface=""
        role="status"
        aria-busy="true"
        aria-label="Loading your document"
        className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col bg-ink-0"
      >
        <div className={BAR}>
          <div className="skeleton w-8.5 h-8.5 shrink-0" />
          <div className="skeleton w-48 max-w-[40%] h-4" />
          <div className="skeleton w-28 h-8.5 ml-auto shrink-0" />
        </div>
        <PageSkeleton />
      </div>
    </FullHeightScreen>
  );
}

interface MessageProps {
  text: string;
  onRetry?: () => void;
  downloadUrl?: string;
  fileName?: string;
  back?: boolean;
}

/** Why there is nothing to show, and what can be done about it. */
export function Message({ text, onRetry, downloadUrl, fileName, back }: MessageProps) {
  return (
    <div data-testid="original-error" role="alert" className="m-auto max-w-120 px-6 py-10 flex flex-col items-center gap-4 text-center">
      <p className="m-0 text-lg text-ink-600">{text}</p>
      {onRetry && <Button data-testid="original-retry" onClick={onRetry}>Try Again</Button>}
      {downloadUrl && (
        <a href={downloadUrl} download={fileName} data-testid="original-error-download" className="font-bold text-brand-forest underline">
          Download
        </a>
      )}
      {back && (
        <Link href="/library" data-testid="original-error-back" className="font-bold text-brand-forest underline">
          Back to Library
        </Link>
      )}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const gone = error instanceof ApiError && error.status === 404;
  return (
    <FullHeightScreen>
      <main data-sap-surface="" className="flex-1 min-w-0 min-h-0 overflow-auto flex bg-ink-0">
        <Message
          text={gone ? "This document is not in your Library." : "This document could not be loaded."}
          onRetry={gone ? undefined : onRetry}
          back
        />
      </main>
    </FullHeightScreen>
  );
}
