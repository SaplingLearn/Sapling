"use client";
import React from "react";
import { CalendarDays, FileText, Lock, TriangleAlert } from "lucide-react";
import { Button, Chip } from "@/components/ui";
import { ConnectionCard, ConnectionFooter } from "@/components/connections/ConnectionCard";

const ABILITIES = [
  {
    icon: FileText,
    title: "Saves notes and files to the right course",
    body: "Pasted text, summaries of your chat, PDFs and slides",
  },
  { icon: CalendarDays, title: "Adds your deadlines", body: "Exams and assignments, straight from a syllabus" },
  {
    icon: TriangleAlert,
    title: "Reports bugs for you",
    body: "With what happened, the steps and the error, so we can fix it fast",
  },
] as const;

export type CopyState = "idle" | "copied" | "failed";

/** How a student adds Sapling in Claude (Claude's "Add a connector that isn't
 *  in the directory": Customize > Connectors > Add custom connector). */
export const CONNECT_STEPS = [
  "In Claude, open Customize, then Connectors.",
  "Choose Add custom connector and paste the server URL below.",
  "Sign in with your Sapling account and choose Allow.",
] as const;

/**
 * Settings > Connected accounts, Claude not connected: what connecting does,
 * the Connect button, an example of a note Claude saved, and the server URL
 * for Claude Code or another MCP app. Presentational: `ClaudeSection` owns the
 * read and the clipboard.
 */
export function ClaudeConnectCard({
  serverUrl,
  onConnect,
  onCopy,
  copyState = "idle",
  showSteps = false,
  onToggleSteps,
  connectRef,
  open = true,
  onToggleOpen,
}: {
  serverUrl: string;
  /** Copies the server URL and shows the steps. */
  onConnect: () => void;
  onCopy: () => void;
  copyState?: CopyState;
  /** The steps to add Sapling in Claude are open. */
  showSteps?: boolean;
  onToggleSteps: () => void;
  /** The visible Connect button (the header's while collapsed), for a caller that hands focus to it. */
  connectRef?: React.Ref<HTMLButtonElement>;
  /** The card's body is shown (Collapse / Expand in its header). */
  open?: boolean;
  onToggleOpen: () => void;
}) {
  return (
    <ConnectionCard
      idBase="mcp"
      testid="mcp-card"
      name="Claude"
      status={{ label: "Not connected", tone: "off" }}
      open={open}
      onToggleOpen={onToggleOpen}
      quickAction={
        <Button
          ref={open ? undefined : connectRef}
          variant="primary"
          size="sm"
          onClick={onConnect}
          aria-label="Connect Claude"
          data-testid="mcp-connect-collapsed"
        >
          Connect
        </Button>
      }
    >
      <div className="flex flex-wrap">
        <div className="grow shrink basis-95 py-7.5 px-8 flex flex-col gap-4.5">
          <Chip variant="info" className="self-start">New</Chip>
          <div>
            <h4 id="mcp-claude-heading" className="h-serif m-0 text-3xl">
              Study with Claude, keep it all in Sapling
            </h4>
            <p className="mt-2.5 mb-0 text-base text-text-dim max-w-105">
              Connect Claude and it can work from your courses while you study, then save what matters
              back here. Everything it adds is marked, so you stay in charge.
            </p>
          </div>
          <ul className="list-none m-0 p-0 flex flex-col gap-3">
            {ABILITIES.map(({ icon: Glyph, title, body }) => (
              <li key={title} className="flex gap-3 items-start">
                <span
                  aria-hidden
                  className="w-7.5 h-7.5 shrink-0 rounded-xs bg-accent-soft border border-accent-border flex items-center justify-center text-brand-forest"
                >
                  <Glyph size={16} strokeWidth={2} />
                </span>
                <span>
                  <span className="block text-md font-semibold text-text">{title}</span>
                  <span className="block text-sm text-text-muted">{body}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-4.5 flex-wrap mt-1">
            <Button ref={open ? connectRef : undefined} variant="primary" size="lg" onClick={onConnect} data-testid="mcp-connect">
              Connect Claude
            </Button>
            <Button
              variant="link"
              onClick={onToggleSteps}
              aria-expanded={showSteps}
              aria-controls="mcp-connect-steps"
              data-testid="mcp-how-it-works"
            >
              How it works
            </Button>
          </div>
          <div id="mcp-connect-steps" aria-live="polite">
            {showSteps && (
              <ol data-testid="mcp-connect-steps" className="m-0 pl-5 flex flex-col gap-1 text-md text-text-dim">
                {CONNECT_STEPS.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
          </div>
          <p className="m-0 flex gap-2 items-center text-sm text-text-muted">
            <Lock aria-hidden size={14} strokeWidth={2} className="shrink-0" />
            Claude never answers quizzes for you, changes grades or deletes anything.
          </p>
        </div>

        <ExampleIllustration />
      </div>

      <ConnectionFooter
        note={
          <>
            <span className="block font-semibold text-text">Using Claude Code or another MCP app?</span>
            <span className="block">Add this server, then sign in with your Sapling account.</span>
          </>
        }
      >
        <code
          data-testid="mcp-server-url"
          className="font-code text-sm bg-bg-panel border border-border-strong rounded-sm py-1.5 px-2.5 break-all text-text"
        >
          {serverUrl}
        </code>
        <Button size="sm" onClick={onCopy} data-testid="mcp-copy-url" aria-describedby="mcp-copy-status">
          {copyState === "copied" ? "Copied" : "Copy"}
        </Button>
        <span id="mcp-copy-status" role="status" className="sr-only">
          {copyState === "copied" ? "Server URL copied" : copyState === "failed" ? "Couldn't copy. Select the URL and copy it." : ""}
        </span>
      </ConnectionFooter>
    </ConnectionCard>
  );
}

/** The example on the right: a request, Claude's answer, and the note it saved. */
function ExampleIllustration() {
  return (
    <div
      role="img"
      aria-label="Example: saving a note from Claude"
      className="grow shrink basis-80 bg-accent-soft border-l border-sap-100 py-7.5 px-7 flex flex-col justify-center gap-3"
    >
      <div aria-hidden className="self-end max-w-62.5 bg-brand-forest text-text-on-fill text-md py-2.5 px-3.5 rounded-md rounded-br-xs">
        Save that DP recap to my CS 330 notes
      </div>
      <div aria-hidden className="self-start max-w-67.5 bg-bg-panel border border-border text-md py-2.5 px-3.5 rounded-md rounded-bl-xs font-serif text-text">
        Done. It&apos;s in CS 330 as a new note.
        <div className="mt-2 flex items-center gap-1.5 font-code text-xs text-text-muted">
          <span className="w-1.5 h-1.5 rounded-full bg-positive" />
          sapling · save_note
        </div>
      </div>
      <div aria-hidden className="mt-2 bg-bg-panel border border-border rounded-md shadow-md py-3.5 px-4">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-c-sky" />
          <span className="text-xs font-semibold text-text-muted">CS 330</span>
          <Chip variant="accent" className="ml-auto text-xs">From Claude</Chip>
        </div>
        <div className="h-serif mt-2 text-xl">Dynamic programming recap</div>
        <div className="mt-1 text-sm text-text-dim">Define the cell, write the recurrence, pick the fill order.</div>
      </div>
    </div>
  );
}
