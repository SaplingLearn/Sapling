"use client";
import React from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { AccountTableCounts } from "@/lib/types";
import { countParts, groupCounts, itemTotal, items } from "./seedSummary";

/** One block of counts in a result: "Added" (created), "Replaced" (wiped), … */
export interface CountSection {
  label: string;
  counts: AccountTableCounts;
  testid?: string;
}

interface Common {
  heading: React.ReactNode;
  /** Buttons at the foot (`<Button>`s). */
  actions?: React.ReactNode;
  testid?: string;
  /** Take focus on mount (the control that started the run is gone). */
  autoFocus?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export type SeedResultPanelProps =
  | (Common & {
      tone: "success";
      /** The first is listed by area; any after it as one line each. */
      sections: CountSection[];
    })
  | (Common & {
      tone: "error";
      /** A short sentence (humanizeError's, or the backend's `error`). */
      message: string;
      /** The raw failure, behind "Show details" with a Copy button. Hidden
       *  when empty or the same as `message`. */
      detail?: string | null;
      /** "Attempt 2 · next retry in 28 s". */
      meta?: React.ReactNode;
      messageTestid?: string;
    });

/**
 * How a seed (or a wipe, or a copy) ended, in the dialog or on the page that
 * ran it, not in a toast that leaves. Success lists what was written by area
 * (seedSummary: the same words and item total the review used); failure says
 * what went wrong in a sentence, keeps the raw error one click away with a
 * Copy button, and carries the way on (Retry / Continue) as buttons.
 */
export function SeedResultPanel(props: SeedResultPanelProps) {
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const id = React.useId();
  React.useEffect(() => {
    if (props.autoFocus) headingRef.current?.focus({ preventScroll: false });
  // Once, as it appears.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (props.tone === "error") return <Failure {...props} headingRef={headingRef} id={id} />;

  const [first, ...rest] = props.sections;
  return (
    <section
      aria-labelledby={`${id}-h`}
      data-testid={props.testid}
      data-tone="success"
      className={cn("rounded-md border border-accent-border bg-accent-soft p-4 grid gap-3", props.className)}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden className="w-6 h-6 rounded-full bg-accent text-accent-fg flex items-center justify-center shrink-0">
          <Check size={14} strokeWidth={3} />
        </span>
        <h3 id={`${id}-h`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-text m-0">{props.heading}</h3>
      </div>
      {first && <AreaTable section={first} />}
      {rest.map((s) => {
        const n = itemTotal(s.counts);
        const parts = countParts(s.counts);
        return (
          <p key={s.label} data-testid={s.testid} className="text-sm text-text-dim m-0">
            <span className="font-semibold text-text">{s.label} {items(n)}</span>
            {parts.length > 0 && <>: {parts.join(", ")}</>}
          </p>
        );
      })}
      {props.children}
      {props.actions && <div className="flex flex-wrap gap-2 justify-end">{props.actions}</div>}
    </section>
  );
}

function AreaTable({ section }: { section: CountSection }) {
  const areas = groupCounts(section.counts);
  const total = itemTotal(section.counts);
  return (
    <div data-testid={section.testid}>
      <p className="text-md font-semibold text-text m-0 mb-1.5" data-testid={section.testid ? `${section.testid}-total` : undefined}>
        {section.label} {items(total)}
      </p>
      {areas.length === 0 ? (
        <p className="text-sm text-text-dim m-0">Nothing to count.</p>
      ) : (
        <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm rounded-sm bg-bg-panel border border-border py-2.5 px-3">
          {areas.map((a) => (
            <React.Fragment key={a.key}>
              <dt className={cn("font-medium", a.key === "other" ? "text-text-dim" : "text-text")}>{a.label}</dt>
              <dd className="m-0 text-text-dim" data-area={a.key}>{a.parts.join(", ")}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}

function Failure({ heading, message, detail, meta, actions, testid, messageTestid, className, children, headingRef, id }: Extract<SeedResultPanelProps, { tone: "error" }> & {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  id: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const raw = (detail ?? "").trim();
  const hasDetail = raw.length > 0 && raw !== message.trim();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div
      role="alert"
      aria-labelledby={`${id}-h`}
      data-testid={testid}
      data-tone="error"
      className={cn("rounded-md border border-err bg-err-soft p-4 grid gap-2", className)}
    >
      <h3 id={`${id}-h`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-text m-0">{heading}</h3>
      <p data-testid={messageTestid} className="text-md text-text m-0 [overflow-wrap:anywhere]">{message}</p>
      {meta && <p className="text-sm text-text-dim m-0">{meta}</p>}
      {hasDetail && (
        <div>
          <Button
            variant="link"
            aria-expanded={open}
            aria-controls={`${id}-detail`}
            data-testid={testid ? `${testid}-details-toggle` : undefined}
            onClick={() => { setOpen((o) => !o); setCopied(false); }}
            className="text-text underline underline-offset-2"
          >
            {open ? "Hide details" : "Show details"}
          </Button>
          {open && (
            <div id={`${id}-detail`} className="mt-1.5 grid gap-1.5">
              <pre
                data-testid={testid ? `${testid}-details` : undefined}
                className="m-0 font-code text-sm text-text bg-bg-panel border border-border rounded-sm p-3 whitespace-pre-wrap [overflow-wrap:anywhere] max-h-48 overflow-auto"
              >
                {raw}
              </pre>
              <div>
                <Button size="sm" onClick={() => void copy()} data-testid={testid ? `${testid}-copy` : undefined}>
                  {copied ? "Copied" : "Copy details"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      {children}
      {actions && <div className="flex flex-wrap gap-2 justify-end mt-1">{actions}</div>}
    </div>
  );
}
