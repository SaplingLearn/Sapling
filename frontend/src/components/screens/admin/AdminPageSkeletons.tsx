import React from "react";
import { TopBar } from "../../TopBar";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import { AdminBackLink } from "./AdminHome";
import an from "../AdminAnalytics.module.css";
import c from "../AdminCheckItems.module.css";
import k from "./AdminSkeletons.module.css";

/**
 * /admin/analytics and /admin/check-items while they load: the page before
 * the profile says whether this account is staff (and the route's
 * loading.tsx), and the parts that wait on data once it is. Each is the
 * loaded page's frame with blocks where its figures, charts and questions
 * go. Hook-free, so loading.tsx renders them on the server.
 */

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

// ── /admin/analytics ─────────────────────────────────────────────────────────

/** A headline figure while its query loads (AdminAnalytics' Stat value). */
export function StatValueSkeleton() {
  return <B className={k.statValue} />;
}

export type PanelSkeletonKind = "chart" | "table" | "loop";

/** The five panels, in page order, and what each holds once loaded. */
const PANELS: { title: string; kind: PanelSkeletonKind }[] = [
  { title: "Usage", kind: "chart" },
  { title: "Top users", kind: "table" },
  { title: "LLM cost", kind: "chart" },
  { title: "Errors", kind: "chart" },
  { title: "Learning loop", kind: "loop" },
];

function TableLines({ rows = 6 }: { rows?: number }) {
  return (
    <div className={k.lines}>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className={k.lineRow}>
          <B className={cx(k.text, r % 2 ? k.w140 : k.w180)} />
          <B className={cx(k.text, k.w48)} />
          <B className={cx(k.text, k.w56)} />
          <B className={cx(k.text, k.w40)} />
        </div>
      ))}
    </div>
  );
}

/** A panel's body while its query loads (in place of "Loading…"). */
export function PanelBodySkeleton({ kind }: { kind: PanelSkeletonKind }) {
  if (kind === "table") {
    return (
      <div role="status" aria-busy="true" aria-label="Loading">
        <TableLines />
      </div>
    );
  }
  if (kind === "loop") {
    return (
      <div role="status" aria-busy="true" aria-label="Loading">
        <div className={k.statRow}>
          {[k.w80, k.w96, k.w72, k.w88].map((width, i) => (
            <div key={i}>
              <B className={cx(k.text, width)} />
              <B className={k.stat} />
            </div>
          ))}
        </div>
        <TableLines rows={4} />
      </div>
    );
  }
  return (
    <div className={k.chartBody} role="status" aria-busy="true" aria-label="Loading">
      <B className={k.chart} />
      {/* "View data", the chart's table twin. */}
      <B className={cx(k.chartDetails, k.w140)} />
      <B className={cx(k.chartTitle, k.w120)} />
      <div className={k.bars}>
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={k.barRow}>
            <B className={cx(k.textSm, i % 2 ? k.w96 : k.w120)} />
            <B className={k.bar} />
            <B className={cx(k.textSm, k.w24, k.barCount)} />
          </div>
        ))}
      </div>
      <B className={cx(k.chartDetails, k.w140)} />
    </div>
  );
}

/** /admin/analytics before it knows who is asking, and its route loading state. */
export function AnalyticsPageSkeleton() {
  return (
    <div className={an.page} data-testid="admin-analytics-skeleton">
      <TopBar
        breadcrumb={<AdminBackLink />}
        title="Analytics"
        subtitle="Usage, LLM cost, and errors"
        actions={<span className="chip chip--err">Staff only</span>}
      />
      <div className={an.rangeBar} aria-hidden>
        <B className={cx(k.text, k.w40)} />
        {[0, 1, 2].map((i) => <B key={i} className={cx(k.btnSm, k.w40)} />)}
        <B className={k.date} />
        <B className={cx(k.text, k.w12)} />
        <B className={k.date} />
      </div>
      <div className={an.body} role="status" aria-busy="true" aria-label="Loading analytics">
        <div className={an.headline}>
          {[k.w80, k.w80, k.w56, k.w64].map((width, i) => (
            <div key={i}>
              <B className={cx(k.text, width)} />
              <StatValueSkeleton />
            </div>
          ))}
        </div>
        {PANELS.map((p) => (
          <section key={p.title} className={cx("card", an.panel)}>
            <h2 className={cx("h-serif", an.panelTitle)}>{p.title}</h2>
            <PanelBodySkeleton kind={p.kind} />
          </section>
        ))}
      </div>
    </div>
  );
}

// ── /admin/check-items ───────────────────────────────────────────────────────

/** One question in the review queue: meta chips, prompt, options, actions. */
function QueueCardSkeleton({ row }: { row: number }) {
  return (
    <section className={cx("card", c.card)}>
      <div className={k.meta}>
        <B className={cx(k.textSm, row % 2 ? k.w200 : k.w180)} />
        <B className={cx(k.chip, k.w140)} />
        <B className={cx(k.chip, row % 2 ? k.w104 : k.w128)} />
      </div>
      <div>
        <B className={cx(k.textLg, k.wFull)} />
        <B className={cx(k.textLg, row % 2 ? k.wHalf : k.wMost)} />
      </div>
      <div className={k.options}>
        {[k.w200, k.w160, k.w240, k.w180].map((width, i) => (
          <B key={i} className={cx(k.textLg, width)} />
        ))}
      </div>
      <div className={c.row}>
        <B className={cx(k.btnSm, k.w72)} />
        <B className={cx(k.btnSm, k.w64)} />
      </div>
    </section>
  );
}

/** The queue while it loads: its count line, then a few question cards. */
export function QueueSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading the review queue"
      data-testid="admin-items-skeleton"
      className={k.queue}
    >
      <div>
        <B className={cx(k.text, k.wFull)} />
        <B className={cx(k.text, k.wHalf)} />
      </div>
      <div className={c.rows}>
        {[0, 1, 2].map((i) => <QueueCardSkeleton key={i} row={i} />)}
      </div>
    </div>
  );
}

/** /admin/check-items before it knows who is asking, and its route loading state. */
export function CheckItemsPageSkeleton() {
  return (
    <div data-testid="admin-check-items-skeleton">
      <TopBar
        breadcrumb={<AdminBackLink />}
        title="Check-item review"
        subtitle="Learning-loop questions the linter flagged, a key check held or students reported"
        actions={<span className="chip chip--err">Staff only</span>}
      />
      <div className={c.tabs} aria-hidden>
        {[k.w88, k.w72].map((width, i) => (
          <div key={i} className={c.tab}>
            <B className={cx(k.tabText, width)} />
          </div>
        ))}
      </div>
      <div className={c.body}>
        <div className={c.form} aria-hidden>
          <B className={cx(k.field, k.queueField)} />
          <B className={cx(k.btnSm, k.w160)} />
        </div>
        <QueueSkeleton />
      </div>
    </div>
  );
}
