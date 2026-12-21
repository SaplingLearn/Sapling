"use client";
import React from "react";
import { useSearchParams } from "next/navigation";
import { Eye, MessageSquare, Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { SaplingWordmark } from "@/components/SaplingWordmark";
import { useUser } from "@/context/UserContext";
import { humanizeError, statusOf } from "@/lib/errorMessage";
import { decideConsentRequest, getConsentRequest, safeRedirect, type McpConsentRequest } from "@/lib/mcpApi";
import { startReauth } from "@/lib/reauth";
import { ClaudeMark } from "./ClaudeMark";
import { initials } from "./format";

const ABILITIES = [
  { icon: Eye, title: "See your courses and progress", body: "Concepts, deadlines and how you are doing" },
  { icon: Plus, title: "Add notes, files and deadlines", body: "Each one is marked as from Claude" },
  { icon: MessageSquare, title: "Send bug reports for you", body: "With what happened and the steps to get there" },
] as const;

export type ConsentState =
  | { kind: "loading" }
  | { kind: "ready"; request: McpConsentRequest }
  | { kind: "signed_out" }
  | { kind: "expired" }
  | { kind: "error"; message: string };

/** Too many decisions in a short time (the backend's MCP_CONSENT limit). */
const TOO_MANY = "Too many tries. Wait a minute, then try again.";

/** An unknown, used or expired request all read the same to the student. */
const GONE = new Set([400, 404, 409, 410]);

/**
 * `/connect/claude?request=<id>` (Trov #168): the one approval between
 * Claude's sign-in and the connection. Reads the pending request, then posts
 * Allow or Cancel and follows the backend's `redirect_to` back to Claude.
 */
export function ClaudeConsent() {
  const requestId = useSearchParams().get("request") ?? "";
  const { signOut } = useUser();
  const [state, setState] = React.useState<ConsentState>(requestId ? { kind: "loading" } : { kind: "expired" });
  const [deciding, setDeciding] = React.useState<"allow" | "cancel" | null>(null);
  const [decideError, setDecideError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    if (!requestId) return;
    setState({ kind: "loading" });
    try {
      setState({ kind: "ready", request: await getConsentRequest(requestId) });
    } catch (e) {
      const status = statusOf(e);
      if (status === 401) setState({ kind: "signed_out" });
      else if (status !== undefined && GONE.has(status)) setState({ kind: "expired" });
      else setState({ kind: "error", message: humanizeError(e, "Try again.") });
    }
  }, [requestId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const decide = async (allow: boolean) => {
    setDeciding(allow ? "allow" : "cancel");
    setDecideError(null);
    try {
      const { redirect_to } = await decideConsentRequest(requestId, allow);
      const target = safeRedirect(redirect_to);
      if (!target) throw new Error("Sapling couldn't send you back to Claude.");
      window.location.assign(target);
      // Keep the buttons disabled while the browser leaves.
    } catch (e) {
      const status = statusOf(e);
      setDeciding(null);
      if (status === 401) setState({ kind: "signed_out" });
      else if (status !== undefined && GONE.has(status)) setState({ kind: "expired" });
      else if (status === 429) setDecideError(TOO_MANY);
      else setDecideError(humanizeError(e, "Something went wrong. Try again."));
    }
  };

  const notYou = async () => {
    await signOut();
    setState({ kind: "signed_out" });
  };

  return (
    <ConsentView
      state={state}
      deciding={deciding}
      decideError={decideError}
      onAllow={() => void decide(true)}
      onCancel={() => void decide(false)}
      onNotYou={() => void notYou()}
      onRetry={() => void load()}
      onSignIn={startReauth}
    />
  );
}

const noop = () => {};

/** The page before the request param is read (the route's Suspense fallback). */
export function ConsentLoading() {
  return <ConsentView state={{ kind: "loading" }} onAllow={noop} onCancel={noop} onNotYou={noop} onRetry={noop} onSignIn={noop} />;
}

/** The consent page's one card, in each of its states. Presentational. */
export function ConsentView({
  state,
  deciding = null,
  decideError = null,
  onAllow,
  onCancel,
  onNotYou,
  onRetry,
  onSignIn,
}: {
  state: ConsentState;
  deciding?: "allow" | "cancel" | null;
  decideError?: string | null;
  onAllow: () => void;
  onCancel: () => void;
  onNotYou: () => void;
  onRetry: () => void;
  /** Google sign-in, coming back to this same page (and request). */
  onSignIn: () => void;
}) {
  return (
    <main
      data-testid="mcp-consent"
      className="min-h-screen box-border flex flex-col items-center pt-14 px-5 pb-16 bg-bg text-text font-sans text-base"
    >
      <SaplingWordmark width={110} className="mb-8" />
      <div className="w-full max-w-120 bg-bg-panel border border-border rounded-md shadow-lg overflow-hidden">
        {state.kind === "ready" ? (
          <ConsentBody
            request={state.request}
            deciding={deciding}
            decideError={decideError}
            onAllow={onAllow}
            onCancel={onCancel}
            onNotYou={onNotYou}
          />
        ) : (
          <ConsentNotice state={state} onRetry={onRetry} onSignIn={onSignIn} />
        )}
      </div>
      {state.kind === "ready" && (
        <p className="mt-5 mb-0 text-sm text-text-muted text-center">
          You can change this or disconnect anytime in Settings.
        </p>
      )}
    </main>
  );
}

function Logos() {
  return (
    <div aria-hidden className="flex items-center gap-3">
      <div className="w-13 h-13 rounded-sm bg-accent-soft border border-accent-border flex items-center justify-center">
        <img src="/sapling-icon.svg" alt="" className="h-7.5 w-auto" />
      </div>
      <div className="flex gap-1">
        <span className="w-1 h-1 rounded-full bg-ink-300" />
        <span className="w-1 h-1 rounded-full bg-ink-300" />
        <span className="w-1 h-1 rounded-full bg-ink-300" />
      </div>
      <ClaudeMark size="xl" />
    </div>
  );
}

function ConsentBody({
  request,
  deciding,
  decideError,
  onAllow,
  onCancel,
  onNotYou,
}: {
  request: McpConsentRequest;
  deciding: "allow" | "cancel" | null;
  decideError: string | null;
  onAllow: () => void;
  onCancel: () => void;
  onNotYou: () => void;
}) {
  const client = request.client_name || "Claude";
  return (
    <>
      <div className="pt-8 px-8 pb-6 flex flex-col items-center text-center">
        <Logos />
        <h1 data-testid="mcp-consent-title" className="h-serif mt-5.5 mb-0 text-3xl">
          Allow {client} to use your Sapling account?
        </h1>
        <p className="mt-2.5 mb-0 text-base text-text-dim max-w-90">
          {client} will work from your courses while you study and save things back to Sapling for you.
        </p>
      </div>

      <div className="mx-8 py-2.5 px-3 flex items-center gap-2.5 bg-bg-subtle rounded-sm">
        <div
          aria-hidden
          className="w-7 h-7 rounded-full bg-sap-100 text-sap-800 flex items-center justify-center text-xs font-bold"
        >
          {initials(request.user_display_name)}
        </div>
        <div data-testid="mcp-consent-account" className="flex-1 text-sm text-text-dim">
          Signed in as <span className="text-text font-semibold">{request.user_display_name}</span>
        </div>
        <Button variant="link" className="text-sm font-semibold text-brand-forest" onClick={onNotYou} data-testid="mcp-consent-not-you">
          Not you?
        </Button>
      </div>

      <ul className="list-none m-0 pt-5.5 px-8 pb-2 flex flex-col gap-3.5">
        {ABILITIES.map(({ icon: Glyph, title, body }) => (
          <li key={title} className="flex gap-3">
            <Glyph aria-hidden size={18} strokeWidth={2} className="shrink-0 mt-px text-brand-forest" />
            <span>
              <span className="block text-md font-semibold text-text">{title}</span>
              <span className="block text-sm text-text-muted">{body}</span>
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-2 mx-8 mb-0 py-3 px-3.5 rounded-sm bg-bg-inset text-sm text-text-dim">
        Claude can&apos;t answer quizzes or flashcards for you, change grades or delete anything.
      </p>

      <div className="pt-6 px-8 pb-7 flex flex-col gap-3.5">
        {decideError && (
          <p role="alert" data-testid="mcp-consent-decide-error" className="m-0 text-md text-err text-center">
            {decideError}
          </p>
        )}
        <Button
          variant="primary"
          size="lg"
          className="justify-center"
          onClick={onAllow}
          disabled={deciding !== null}
          data-testid="mcp-consent-allow"
        >
          {deciding === "allow" ? "Allowing…" : "Allow"}
        </Button>
        <Button
          variant="link"
          className="self-center"
          onClick={onCancel}
          disabled={deciding !== null}
          data-testid="mcp-consent-cancel"
        >
          Cancel
        </Button>
        {request.redirect_host && (
          <p data-testid="mcp-consent-redirect-host" className="m-0 text-sm text-text-muted text-center">
            You&apos;ll go back to {request.redirect_host}.
          </p>
        )}
      </div>
    </>
  );
}

function ConsentNotice({
  state,
  onRetry,
  onSignIn,
}: {
  state: Exclude<ConsentState, { kind: "ready" }>;
  onRetry: () => void;
  onSignIn: () => void;
}) {
  return (
    <div data-testid={`mcp-consent-${state.kind.replace("_", "-")}`} className="py-8 px-8 flex flex-col items-center text-center gap-3">
      <Logos />
      {state.kind === "loading" && (
        <p role="status" className="mt-3 mb-0 text-base text-text-dim">
          Loading…
        </p>
      )}
      {state.kind === "signed_out" && (
        <>
          <h1 className="h-serif mt-3 mb-0 text-2xl">Sign in to Sapling to continue</h1>
          <p className="m-0 text-base text-text-dim max-w-90">
            Sign in with your Sapling account and you&apos;ll come right back here to allow Claude.
          </p>
          <Button variant="primary" size="lg" className="mt-2" onClick={onSignIn} data-testid="mcp-consent-sign-in">
            Sign in
          </Button>
        </>
      )}
      {state.kind === "expired" && (
        <>
          <h1 className="h-serif mt-3 mb-0 text-2xl">This link has expired</h1>
          <p className="m-0 text-base text-text-dim max-w-90">
            It may be old, already used or incomplete. Go back to Claude and connect again to get a new one.
          </p>
        </>
      )}
      {state.kind === "error" && (
        <>
          <h1 className="h-serif mt-3 mb-0 text-2xl">Couldn&apos;t load this request</h1>
          <p role="alert" className="m-0 text-base text-text-dim max-w-90">
            {state.message}
          </p>
          <Button onClick={onRetry} className="mt-2" data-testid="mcp-consent-retry">
            Try again
          </Button>
        </>
      )}
    </div>
  );
}
