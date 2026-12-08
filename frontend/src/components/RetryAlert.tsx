"use client";
import React from "react";
import { Button } from "@/components/ui/Button";

/**
 * A read that failed: what went wrong (pass `humanizeError`'s words) and a
 * "Try again". The admin console's shape for it (AccountToolsDialog's meta
 * error): a ruled box, the message in the error colour, the button at the
 * end. Used by the AI plan screens, admin and Settings.
 */
export function RetryAlert({ message, onRetry, testid }: {
  message: string;
  onRetry: () => void;
  /** On the "Try again" button. */
  testid: string;
}) {
  return (
    <div role="alert" className="border border-border rounded-sm py-3.5 px-4 flex items-center justify-between gap-3">
      <span className="text-err text-md">{message}</span>
      <Button size="sm" data-testid={testid} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
