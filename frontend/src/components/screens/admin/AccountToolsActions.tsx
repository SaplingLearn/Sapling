"use client";
import React from "react";
import { Button } from "@/components/ui/Button";
import { CustomSelect } from "@/components/CustomSelect";
import { SeedSourceCard } from "@/components/seed/SeedSourceCard";
import type { AdminAccountsMeta, SeedSource } from "@/lib/types";
import type { Action } from "./accountToolsModel";

/** One action: a heading, a sentence, its controls. */
function ActionSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="border-t border-t-border pt-4 mt-4 first:border-t-0 first:pt-0 first:mt-0">
      <h3 id={id} className="text-base font-semibold text-text m-0 mb-1">{title}</h3>
      {children}
    </section>
  );
}

const LEAD = "text-md text-text-dim leading-[1.5] m-0 mb-3";

/**
 * Step 1 of the account tools: the three actions. Nothing here runs: each
 * button opens the review (what will be deleted, with counts) and only the
 * review's final button acts.
 */
export function AccountToolsActions({ meta, sources, sourceKey, onSource, selectedSource, peer, canOpen, onOpen, onClose }: {
  meta: AdminAccountsMeta | null;
  sources: SeedSource[];
  sourceKey: string;
  onSource: (key: string) => void;
  selectedSource: SeedSource | null;
  peer: string | null;
  canOpen: boolean;
  onOpen: (action: Action) => void;
  onClose: () => void;
}) {
  const id = React.useId();
  return (
    <>
      <ActionSection id={`${id}-seed`} title="Seed with sample data">
        <p className={LEAD}>
          Replaces this account&apos;s courses and study data with a sample semester. Nothing is stacked: what is
          there now is wiped first.
        </p>
        <div className="grid gap-2.5">
          <CustomSelect
            value={sourceKey}
            onChange={onSource}
            ariaLabel="Sample data"
            testId="admin-account-major"
            disabled={!canOpen || sources.length === 0}
            placeholder={sources.length === 0 ? "No sample data available" : "Choose sample data"}
            options={sources.map((s) => ({ value: s.key, label: s.label }))}
          />
          {selectedSource && (
            <SeedSourceCard
              source={selectedSource}
              compact
              testid="admin-account-major-preview"
              coursesTestid="admin-account-major-courses"
            />
          )}
          <div>
            <Button
              variant="primary"
              data-testid="admin-account-seed"
              disabled={!canOpen || !selectedSource}
              onClick={() => onOpen("seed")}
            >
              {selectedSource ? `Seed ${selectedSource.label}…` : "Seed…"}
            </Button>
          </div>
        </div>
      </ActionSection>

      <ActionSection id={`${id}-wipe`} title="Wipe study data">
        <p className={LEAD}>
          Removes courses, materials, coursework, flashcards, quizzes, guides, tutor chats, concepts, XP and
          achievements. Keeps the account, profile, settings, roles and social.
        </p>
        <Button variant="danger" data-testid="admin-account-wipe" disabled={!canOpen} onClick={() => onOpen("wipe")}>
          Wipe data…
        </Button>
      </ActionSection>

      <ActionSection id={`${id}-copy`} title="Copy between environments">
        {!meta ? null : !meta.sync.configured ? (
          <p data-testid="admin-account-copy-unconfigured" className="text-md text-text-muted m-0">
            Copying isn&apos;t configured on this environment.
          </p>
        ) : (
          <>
            <p className={LEAD}>
              Overwrites the <strong>destination&apos;s</strong> data for this account with the source&apos;s. The
              account must have signed in on both.
            </p>
            {peer === null && (
              <p data-testid="admin-account-copy-unreachable" role="status" className="text-md text-warn m-0 mb-3">
                The other environment is unreachable right now, so copying is unavailable.
              </p>
            )}
            <div className="flex gap-2 flex-wrap">
              <Button
                data-testid="admin-account-copy-push"
                disabled={!canOpen || peer === null}
                onClick={() => onOpen("push")}
                title={peer ? `Overwrite ${peer}'s data for this account with ${meta.env}'s` : undefined}
              >
                {`Copy to ${peer ?? "peer"}…`}
              </Button>
              <Button
                data-testid="admin-account-copy-pull"
                disabled={!canOpen || peer === null}
                onClick={() => onOpen("pull")}
                title={peer ? `Overwrite ${meta.env}'s data for this account with ${peer}'s` : undefined}
              >
                {`Copy from ${peer ?? "peer"}…`}
              </Button>
            </div>
          </>
        )}
      </ActionSection>

      <div className="flex justify-end mt-5">
        <Button data-testid="admin-account-close" onClick={onClose}>Close</Button>
      </div>
    </>
  );
}
