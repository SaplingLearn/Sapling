"use client";

/**
 * The Terms of Service and Privacy Policy screens. The document is the one
 * the public /terms and /privacy pages publish (lib/legal/documents.ts), and
 * its version is what the onboarding save says the student accepted. The box
 * can be ticked only once the student has scrolled to the end.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { legalDateLabel, type LegalDocument, type LegalSection } from "@/lib/legal/documents";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { PANEL, Screen, ScreenHead } from "./ScreenHead";

/** The end counts as reached within this many pixels of the bottom. */
const END_SLACK_PX = 8;

const CLAUSE_TEXT = "mx-0 mt-1.5 mb-0 text-md leading-relaxed text-text-dim";
const CLAUSE_LIST = cn(CLAUSE_TEXT, "list-disc pl-4.5");

function Clause({ section: s }: { section: LegalSection }) {
  return (
    <div className="border-t border-border py-3.5">
      <h2 className="h-sans m-0 text-base text-text">{s.title}</h2>
      {s.body && (
        <p className={CLAUSE_TEXT}>
          {s.body}
          {s.link && <a className="text-accent underline underline-offset-2" href={s.link.href}>{s.link.label}</a>}
          {s.bodySuffix}
        </p>
      )}
      {s.list && <ul className={CLAUSE_LIST}>{s.list.map(li => <li key={li}>{li}</li>)}</ul>}
      {s.subsections?.map(sub => (
        <div key={sub.label} className="mt-1.5">
          <p className={cn(CLAUSE_TEXT, "font-semibold text-text")}>{sub.label}</p>
          <ul className={CLAUSE_LIST}>{sub.list.map(li => <li key={li}>{li}</li>)}</ul>
        </div>
      ))}
      {s.highlights && (
        <ul className={CLAUSE_LIST}>
          {s.highlights.map(h => (
            <li key={h.label}><strong className="font-semibold text-text">{h.label}</strong> {h.text}</li>
          ))}
        </ul>
      )}
      {s.bodyAfter && <p className={CLAUSE_TEXT}>{s.bodyAfter}</p>}
    </div>
  );
}

export function LegalStep({ doc, reachedEnd, agreed, notice, onReachEnd, onAgree }: {
  doc: LegalDocument;
  reachedEnd: boolean;
  agreed: boolean;
  notice?: React.ReactNode;
  onReachEnd: () => void;
  onAgree: (v: boolean) => void;
}) {
  const [pct, setPct] = useState(reachedEnd ? 1 : 0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const hintId = useId();

  const measure = useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    const room = el.scrollHeight - el.clientHeight;
    // Pixels left below the view, not a share of the scroll: on a long
    // document even 1.5% is a paragraph unread. A panel tall enough to show
    // the whole document has nothing left, so it is at the end at once.
    const atEnd = room - el.scrollTop <= END_SLACK_PX;
    setPct(atEnd ? 1 : el.scrollTop / room);
    if (atEnd && !reachedEnd) onReachEnd();
  }, [reachedEnd, onReachEnd]);

  useEffect(() => {
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", measure); };
  }, [measure]);

  return (
    <Screen fill>
      <ScreenHead title={doc.title} notice={notice} />
      <div className="flex min-h-0 w-full flex-[1_1_0] flex-col items-center gap-3 pt-1">
        <div className={cn(PANEL, "flex min-h-0 w-full max-w-220 flex-[1_1_0] flex-col overflow-hidden")}>
          <div className="h-0.75 bg-border" aria-hidden="true">
            <div className="h-0.75 bg-accent [transition:width_var(--dur-fast)_linear]" style={{ width: `${Math.round(pct * 100)}%` }} />
          </div>
          <div
            ref={bodyRef}
            className="min-h-0 flex-[1_1_0] overflow-y-auto overscroll-contain px-8 pt-6 pb-2 [scrollbar-width:thin] max-[720px]:px-5"
            onScroll={measure}
            tabIndex={0}
            role="region"
            aria-label={doc.title}
            data-testid="onboarding-legal-body"
          >
            <div className="mb-3 text-sm font-medium text-text-muted" data-testid="onboarding-legal-updated">
              Last updated: {legalDateLabel(doc.version)}
            </div>
            <p className="mx-0 mt-0 mb-3.5 text-md leading-relaxed text-text-dim">{doc.preamble}</p>
            {doc.sections.map(s => <Clause key={s.title} section={s} />)}
            <div className="border-t border-border pt-4.5 pb-5.5 text-center text-sm font-medium text-text-muted">
              End of the {doc.title}
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="onboarding-agree"
          className={cn(
            PANEL,
            "group flex shrink-0 cursor-pointer items-center gap-3 rounded-md px-4.5 py-2.5 text-base font-medium text-text",
            "[transition:border-color_var(--dur-fast)_var(--ease),background_var(--dur-fast)_var(--ease)]",
            "hover:border-border-strong aria-checked:border-accent aria-checked:bg-accent-soft",
            "disabled:cursor-not-allowed disabled:text-text-muted disabled:hover:border-border",
          )}
          role="checkbox"
          aria-checked={agreed}
          aria-describedby={reachedEnd ? undefined : hintId}
          disabled={!reachedEnd}
          onClick={() => onAgree(!agreed)}
        >
          <span
            className="flex size-5 flex-none items-center justify-center rounded-xs border border-border-strong bg-bg-input text-accent-fg group-enabled:border-accent group-aria-checked:bg-accent"
            aria-hidden="true"
          >
            {agreed && <Icon name="check" size={13} />}
          </span>
          I agree to the {doc.title}
        </button>
        {!reachedEnd && (
          <p
            id={hintId}
            className="m-0 shrink-0 text-md text-text-dim [text-shadow:var(--ob-halo)]"
            data-testid="onboarding-agree-hint"
          >
            Scroll to the end to accept.
          </p>
        )}
      </div>
    </Screen>
  );
}
