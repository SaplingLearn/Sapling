"use client";

/**
 * What connecting an account means, before the student chooses it. Choosing
 * records the choice only: the account connects after the profile is saved.
 * The app's Dialog: focus moves in, Tab stays inside, Esc or the backdrop
 * closes it, and focus goes back to the button that opened it.
 */
import React, { useRef } from "react";
import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui";
import type { Connection } from "./flow";

export function ConsentSheet({ connection, onConfirm, onClose }: {
  connection: Connection;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const goRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open onClose={onClose} size="sm" title={`Connect ${connection.name}`} showCloseButton={false} initialFocusRef={goRef}>
      <div data-testid="onboarding-consent" className="flex flex-col gap-5">
        <dl className="m-0 flex flex-col gap-2.5 text-base leading-normal text-text-dim">
          {(connection.consent ?? []).map(([label, text]) => (
            <div key={label} className="flex gap-3">
              <dt className="min-w-14 text-sm font-semibold leading-[1.75] text-accent">{label}</dt>
              <dd className="m-0">{text}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap justify-end gap-2">
          <Button data-testid="onboarding-consent-cancel" onClick={onClose}>
            Not now
          </Button>
          <Button ref={goRef} variant="primary" data-testid="onboarding-consent-continue" onClick={onConfirm}>
            Connect after setup
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
