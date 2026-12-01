"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { cn } from "@/lib/cn";

const CONFIRM_WORD = "DELETE";

/**
 * The confirmation for deleting an account. It replaces a browser
 * `window.prompt`: the same typed word (the API wants it), but in the app's
 * own dialog, where the consequences can be read as a list, a wrong word gets
 * an inline message, and the safe choice holds the focus.
 */
export function DeleteAccountDialog({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  /** Called with the typed confirmation word. Resolves when the delete is done or has failed. */
  onConfirm: (word: string) => Promise<void>;
}) {
  const keepRef = React.useRef<HTMLButtonElement>(null);
  const [typed, setTyped] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const wrong = tried && typed !== CONFIRM_WORD;

  const close = () => {
    setTyped("");
    setTried(false);
    onCancel();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (typed !== CONFIRM_WORD) {
      setTried(true);
      return;
    }
    setBusy(true);
    try {
      await onConfirm(typed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} size="sm" title="Delete your account?" initialFocusRef={keepRef} dismissible={!busy}>
      <form onSubmit={submit} data-testid="settings-delete-dialog" className="flex flex-col gap-4">
        <ul className="m-0 pl-4.5 list-disc flex flex-col gap-1.5 text-md text-text-dim">
          <li>You are signed out and your account is hidden right away.</li>
          <li>Your Google and Gradescope connections are removed.</li>
          <li>Your personal data is permanently erased 30 days later. This can&apos;t be undone.</li>
        </ul>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Type {CONFIRM_WORD} to confirm</span>
          <input
            name="confirm"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setTried(false);
            }}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={wrong}
            aria-describedby="settings-delete-error"
            data-testid="settings-delete-input"
            className={cn("py-2 px-3 bg-bg-input border rounded-sm text-md", wrong ? "border-err" : "border-border")}
          />
          <span id="settings-delete-error" role="alert" className="min-h-4 text-xs text-err">
            {wrong ? `Type ${CONFIRM_WORD} in capital letters to confirm.` : ""}
          </span>
        </label>
        <div className="flex justify-end gap-2 flex-wrap">
          <button ref={keepRef} type="button" className="btn" onClick={close} disabled={busy}>
            Keep my account
          </button>
          <button type="submit" className="btn btn--danger" data-testid="settings-delete-confirm" disabled={busy}>
            {busy ? "Deleting…" : "Delete account"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
