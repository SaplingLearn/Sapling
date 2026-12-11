"use client";

import React from "react";
import { KeyRound, ShieldAlert } from "lucide-react";
import { ApiError } from "@/lib/apiError";
import { readableError } from "@/lib/errorMessage";
import { addPasskey, PasskeyError, verifyWithPasskey } from "@/lib/passkeys";
import {
  describeWindow,
  notifyReauthResolved,
  onReauthRequired,
  PASSKEY_REQUIRED,
  PASSKEY_SETUP_REQUIRED,
  REAUTH_REQUIRED,
  startReauth,
  type StepUpCode,
  type StepUpInfo,
} from "@/lib/reauth";

/**
 * Admin step-up prompt (lib/reauth.ts). An admin route answers 401 with a
 * step-up code; `fetchJSON` reports it through `onReauthRequired`, and this
 * banner says what happened and offers the step-up:
 *
 * - `reauth_required`: sign in with Google again (a full navigation; the
 *   callback brings the admin back to this page).
 * - `passkey_required`: verify with a passkey, in place.
 * - `passkey_setup_required`: add a first passkey, in place (it counts as a
 *   check). Adding a first passkey needs a Google sign-in from the last 30
 *   minutes; when the server asks for one, the banner goes to Google first.
 *
 * A passkey step-up reports itself resolved (`notifyReauthResolved`), so a
 * screen whose LOAD failed loads again; a failed action is left for the
 * admin to retry, so nothing they were composing is lost. The banner sticks
 * to the top of the page, and its live region is on the page from the start,
 * so every prompt and result is announced.
 */

interface Prompt {
  code: StepUpCode;
  windowSeconds?: number;
  reload: boolean;
}

const TITLES: Record<StepUpCode, string> = {
  [REAUTH_REQUIRED]: "Your admin sign-in has expired",
  [PASSKEY_REQUIRED]: "Confirm it's you",
  [PASSKEY_SETUP_REQUIRED]: "Set up a passkey for admin",
};

const BUTTONS: Record<StepUpCode, string> = {
  [REAUTH_REQUIRED]: "Sign in again",
  [PASSKEY_REQUIRED]: "Verify with passkey",
  [PASSKEY_SETUP_REQUIRED]: "Set up passkey",
};

function body(code: StepUpCode, windowSeconds?: number): string {
  const recent = windowSeconds ? `in the last ${describeWindow(windowSeconds)}` : "recently";
  if (code === PASSKEY_REQUIRED) {
    return `For security, admin pages need a passkey check (fingerprint, face or device PIN) ${recent}. It takes a second, and nothing on this page is lost.`;
  }
  if (code === PASSKEY_SETUP_REQUIRED) {
    return "Admin pages now need a passkey: your fingerprint, face or device PIN, on this device or your phone. It takes a few seconds. If you last signed in with Google more than 30 minutes ago, you'll do that first and come back here.";
  }
  return `For security, admin pages need you to have signed in with Google ${recent}, so this page couldn't load or save. Nothing is wrong with your account. Sign in with Google again and you'll come back to this page.`;
}

function merge(prev: Prompt | null, info: StepUpInfo): Prompt {
  const reload = (prev?.reload ?? false) || (info.method ?? "GET").toUpperCase() === "GET";
  // Within one step-up the strictest window asked for wins: a destructive
  // action's 30 minutes is the one the next check has to satisfy.
  const sameCode = prev?.code === info.code;
  const windows = [sameCode ? prev?.windowSeconds : undefined, info.maxAgeSeconds].filter(
    (w): w is number => w !== undefined,
  );
  return { code: info.code, reload, windowSeconds: windows.length ? Math.min(...windows) : undefined };
}

function failureText(err: unknown): string {
  if (err instanceof PasskeyError) return err.message;
  return readableError(err, "That didn't work. Try again.");
}

export function AdminReauthBanner() {
  const [prompt, setPrompt] = React.useState<Prompt | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  React.useEffect(
    () =>
      onReauthRequired((info) => {
        setPrompt((prev) => merge(prev, info));
        setError(null);
        setDone(null);
      }),
    [],
  );
  React.useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 6000);
    return () => clearTimeout(timer);
  }, [done]);

  const act = async () => {
    if (!prompt) return;
    if (prompt.code === REAUTH_REQUIRED) {
      startReauth();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (prompt.code === PASSKEY_SETUP_REQUIRED) await addPasskey();
      else await verifyWithPasskey();
      const reload = prompt.reload;
      setPrompt(null);
      setDone(prompt.code === PASSKEY_SETUP_REQUIRED ? "Passkey added. You're verified." : "Verified with your passkey.");
      notifyReauthResolved(reload);
    } catch (err) {
      // A first passkey needs a fresh Google sign-in: go and come back.
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) {
        startReauth();
        return;
      }
      setError(failureText(err));
    } finally {
      setBusy(false);
    }
  };

  const Icon = prompt?.code === REAUTH_REQUIRED ? ShieldAlert : KeyRound;

  return (
    <div role="status" aria-live="polite" data-testid="admin-reauth-region" className="sticky top-0 z-20">
      {prompt && (
        <div
          data-testid="admin-reauth-banner"
          data-code={prompt.code}
          className="mt-3 mx-8 mb-0 py-3 px-4 rounded-sm bg-warn-soft text-warn text-md flex gap-3 items-start flex-wrap shadow-sm"
        >
          <Icon aria-hidden="true" className="shrink-0 mt-0.5" size={18} />
          <div className="flex-[1_1_240px]">
            <strong className="block font-semibold">{TITLES[prompt.code]}</strong>
            <span>{body(prompt.code, prompt.windowSeconds)}</span>
            {error && (
              <span data-testid="admin-reauth-error" className="block mt-1 font-semibold">{error}</span>
            )}
          </div>
          <button
            type="button"
            className="btn btn--sm btn--primary self-center"
            data-testid="admin-reauth-signin"
            onClick={act}
            disabled={busy}
            aria-busy={busy}
          >
            {busy ? "Waiting for your passkey…" : BUTTONS[prompt.code]}
          </button>
        </div>
      )}
      {!prompt && done && (
        <div data-testid="admin-reauth-done" className="mt-3 mx-8 mb-0 py-2 px-4 rounded-sm bg-bg-subtle text-text text-md">
          {done}
        </div>
      )}
    </div>
  );
}
