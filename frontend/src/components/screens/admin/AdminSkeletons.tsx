import React from "react";
import { TopBar } from "../../TopBar";
import { SkeletonBlock as B } from "../../SkeletonBlock";
import a from "../Admin.module.css";
import w from "./AchievementWiki.module.css";
import k from "./AdminSkeletons.module.css";

/**
 * The admin console while it loads (Admin.tsx): the page before the profile
 * says whether this account is staff (the home's cards), and each section
 * before its data arrives.
 * Every skeleton is the loaded tab's own frame (its card, toolbar, table
 * head and pager) with blocks where the data goes, so nothing moves when it
 * lands. Hook-free: the route's loading.tsx renders the page one on the
 * server.
 */

/** Pick one of a few widths by row, so a column of blocks reads as data. */
function pick(row: number, widths: string[]): string {
  return widths[row % widths.length];
}

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/** The loading region inside a frame (the frame's own chrome stays outside). */
function Busy({ label, testid, className, children }: {
  label: string; testid?: string; className?: string; children: React.ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" aria-label={label} data-testid={testid} className={className}>
      {children}
    </div>
  );
}

// ── shared pieces ────────────────────────────────────────────────────────────

/** A serif lead line over a table ("12 users"). */
export function LeadSkeleton({ width = k.w96, className = a.lead }: { width?: string; className?: string }) {
  return (
    <div className={cx(className, k.lead)}>
      <B className={cx(k.textLg, width)} />
    </div>
  );
}

export type SkeletonCell =
  | "user" | "text" | "dim" | "roles" | "chip" | "date" | "actions" | "action"
  | "check" | "mono" | "num" | "payload" | "email";

/** One cell's placeholder, by what the loaded cell holds. */
function Cell({ cell, row }: { cell: SkeletonCell; row: number }) {
  switch (cell) {
    case "user":
      return (
        <div className={a.userCell}>
          <B className={k.avatar} />
          <B className={cx(k.text, pick(row, [k.w120, k.w96, k.w140, k.w104]))} />
        </div>
      );
    case "roles":
      return (
        <div className={k.cellRow}>
          {row % 3 === 0 && <B className={cx(k.chip, k.w64)} />}
          <B className={cx(k.btnSm, k.w48)} />
        </div>
      );
    case "chip":
      return <B className={cx(k.chip, pick(row, [k.w64, k.w72, k.w56]))} />;
    case "date":
      return <B className={cx(k.text, k.w72)} />;
    case "actions":
      return (
        <div className={k.actions}>
          <B className={cx(k.btnSm, k.w96)} />
          <B className={cx(k.btnSm, k.w104)} />
        </div>
      );
    case "action":
      return (
        <div className={k.actions}>
          <B className={cx(k.btnSm, k.w64)} />
        </div>
      );
    case "check":
      return <B className={k.check} />;
    case "mono":
      return <B className={cx(k.text, pick(row, [k.w160, k.w140]))} />;
    case "num":
      return <B className={cx(k.text, k.w40)} />;
    case "payload":
      return <B className={cx(k.textSm, pick(row, [k.w240, k.w200, k.w180]))} />;
    case "email":
    case "dim":
      return <B className={cx(k.text, pick(row, [k.w180, k.w160, k.w200, k.w140]))} />;
    default:
      return <B className={cx(k.text, pick(row, [k.w120, k.w96, k.w140, k.w80]))} />;
  }
}

export type SkeletonColumn = { label: string; cell: SkeletonCell };

/** An admin table: its real head row, then rows of blocks. */
export function TableSkeleton({ columns, rows = 8 }: { columns: SkeletonColumn[]; rows?: number }) {
  return (
    <div className={a.scrollX}>
      <table className={a.table}>
        <thead>
          <tr className={a.theadRow}>
            {columns.map((c, i) => (
              <th key={i} className={cx(a.th, c.cell === "check" && k.checkCol)}>
                {c.cell === "check" ? <B className={k.check} /> : c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r} className={k.row}>
              {columns.map((c, i) => (
                <td
                  key={i}
                  className={cx(
                    a.td,
                    (c.cell === "actions" || c.cell === "action") && a.actionsCell,
                    c.cell === "check" && k.checkCol,
                  )}
                >
                  <Cell cell={c.cell} row={r} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Prev / Next under a paged table. */
function PagerSkeleton() {
  return (
    <div className={a.pager}>
      <B className={cx(k.textSm, k.w120)} />
      <div className={a.pagerButtons}>
        <B className={cx(k.btnSm, k.w48)} />
        <B className={cx(k.btnSm, k.w48)} />
      </div>
    </div>
  );
}

// ── the console page ─────────────────────────────────────────────────────────

/** How many card blocks the home's skeleton draws (two rows on a wide screen). */
const HOME_CARDS = 8;

/** /admin before it knows who is asking, and its route loading state: the
 *  home's frame, a top bar over a grid of cards (admin/AdminHome.tsx). */
export function AdminConsoleSkeleton() {
  return (
    <div className={a.root} data-testid="admin-skeleton">
      <TopBar
        title="Admin Console"
        subtitle="School-wide moderation and catalog management"
        actions={<span className="chip chip--err">Staff only</span>}
      />
      <Busy label="Loading the admin console" testid="admin-home-skeleton" className="flex flex-col gap-3 px-8 py-6">
        <B className={cx(k.text, k.w56)} />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {Array.from({ length: HOME_CARDS }, (_, i) => (
            <div key={i} className="card flex flex-col gap-1.5 p-4">
              <B className={cx(k.textLg, pick(i, [k.w88, k.w64, k.w120]))} />
              <B className={cx(k.textSm, k.wMost)} />
            </div>
          ))}
        </div>
      </Busy>
    </div>
  );
}

// ── the tabs ─────────────────────────────────────────────────────────────────

const USER_COLUMNS: SkeletonColumn[] = [
  { label: "User", cell: "user" },
  { label: "Email", cell: "email" },
  { label: "Roles", cell: "roles" },
  { label: "AI plan", cell: "chip" },
  { label: "Last seen", cell: "date" },
  { label: "Joined", cell: "date" },
  { label: "", cell: "actions" },
];

/** Users: "N users", the search, the seven-column table and its pager. */
export function UsersTabSkeleton() {
  return (
    <Busy label="Loading users" testid="admin-users-skeleton">
      <LeadSkeleton />
      <div className={cx("card", a.flush)}>
        <div className={a.toolbar}>
          <B className={cx(k.field, k.search)} />
        </div>
        <TableSkeleton columns={USER_COLUMNS} />
        <PagerSkeleton />
      </div>
    </Busy>
  );
}

const AI_SPEND_COLUMNS: SkeletonColumn[] = [
  { label: "Student", cell: "text" },
  { label: "Plan", cell: "chip" },
  { label: "Spent today", cell: "num" },
  { label: "Daily limit", cell: "num" },
  { label: "Used", cell: "dim" },
  { label: "", cell: "action" },
];

/** The top-spenders card: its real head row, a few rows of blocks. */
function AiSpendTable() {
  return (
    <div className="card p-0 overflow-hidden">
      <TableSkeleton columns={AI_SPEND_COLUMNS} rows={5} />
    </div>
  );
}

/** Plans (AiPlansTab.tsx): the top-spenders table while a window first loads. */
export function AiSpendTableSkeleton() {
  return (
    <Busy label="Loading AI spend" testid="admin-ai-spend-skeleton">
      <AiSpendTable />
    </Busy>
  );
}

/** Plans before the tiers arrive: each section's heading and lead, the three
 *  tier cards (name and Edit, the limit, who is on it), the spenders table. */
export function AiPlansTabSkeleton() {
  return (
    <Busy label="Loading AI plans" testid="admin-ai-plans-skeleton" className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <div>
          <LeadSkeleton width={k.w56} className="" />
          <B className={cx(k.textSm, k.w420)} />
        </div>
        <div className="grid grid-cols-3 gap-3 max-md:grid-cols-1">
          {[k.w56, k.w48, k.w40].map((width, i) => (
            <div key={i} className="card p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <B className={cx(k.textLg, width)} />
                <B className={cx(k.btnSm, k.w40)} />
              </div>
              <B className={cx(k.textLg, k.w96)} />
              <B className={cx(k.textSm, pick(i, [k.w200, k.w72, k.w64]))} />
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <LeadSkeleton width={k.w104} className="" />
            <B className={cx(k.textSm, k.w180)} />
          </div>
          <B className={cx(k.text, k.w200)} />
        </div>
        <AiSpendTable />
      </section>
    </Busy>
  );
}

const AUDIT_COLUMNS: SkeletonColumn[] = [
  { label: "When", cell: "text" },
  { label: "Actor", cell: "mono" },
  { label: "Action", cell: "chip" },
  { label: "Target", cell: "chip" },
  { label: "Payload", cell: "payload" },
];

/** Audit: "N recorded actions", two filter fields, the log and its pager. */
export function AuditTabSkeleton() {
  return (
    <Busy label="Loading the audit log" testid="admin-audit-skeleton">
      <LeadSkeleton width={k.w160} />
      <div className={cx("card", a.flush)}>
        <div className={a.toolbar}>
          <B className={cx(k.field, k.filter)} />
          <B className={cx(k.field, k.filter)} />
        </div>
        <TableSkeleton columns={AUDIT_COLUMNS} />
        <PagerSkeleton />
      </div>
    </Busy>
  );
}

/** The console's Analytics tab: four metric cards, two sparklines, roles. */
export function AnalyticsTabSkeleton() {
  return (
    <Busy label="Loading analytics" testid="admin-analytics-tab-skeleton" className={a.analytics}>
      <div className="metric-grid">
        {[k.w48, k.w64, k.w120, k.w48].map((width, i) => (
          <div key={i} className={cx("card", a.padded)}>
            <B className={cx(k.text, width)} />
            <B className={k.metric} />
          </div>
        ))}
      </div>
      {[k.w160, k.w180].map((width, i) => (
        <div key={i} className={cx("card", a.padded)}>
          <B className={cx(k.text, width, a.labelGap)} />
          <B className={k.spark} />
        </div>
      ))}
      <div className={cx("card", a.flush)}>
        <div className={a.cardHead}>
          <B className={cx(k.text, k.w140)} />
        </div>
        {[k.w96, k.w72, k.w120].map((width, i) => (
          <div key={i} className={a.roleCountRow}>
            <B className={k.dot} />
            <div className={k.roleName}>
              <B className={cx(k.text, width)} />
            </div>
            <B className={cx(k.text, k.w24)} />
          </div>
        ))}
      </div>
    </Busy>
  );
}

/** Feedback: the feedback card and the issue-reports card, a few rows each. */
export function FeedbackTabSkeleton() {
  return (
    <Busy label="Loading feedback" testid="admin-feedback-skeleton">
      {[true, false].map((first) => (
        <div key={String(first)} className={cx("card", a.flush, first && a.feedbackCard)}>
          <div className={a.cardHead}>
            <B className={cx(k.text, first ? k.w104 : k.w128)} />
          </div>
          {Array.from({ length: 3 }, (_, r) => (
            <div key={r} className={a.fbRow}>
              <div className={k.fbMeta}>
                <B className={cx(k.text, k.w72)} />
                <B className={cx(k.text, pick(r, [k.w96, k.w120, k.w80]))} />
                <B className={cx(k.text, k.w56)} />
                <B className={cx(k.text, k.w64)} />
              </div>
              <B className={cx(k.text, pick(r, [k.wMost, k.wHalf, k.w420]))} />
            </div>
          ))}
        </div>
      ))}
    </Busy>
  );
}

const ALLOWLIST_COLUMNS: SkeletonColumn[] = [
  { label: "", cell: "check" },
  { label: "Email", cell: "email" },
  { label: "Status", cell: "chip" },
  { label: "Invite", cell: "chip" },
  { label: "Submitted", cell: "date" },
  { label: "Approved", cell: "date" },
  { label: "Joined", cell: "date" },
  { label: "", cell: "action" },
];

/** Allowlist: the counts line, search + add, the filter chips, the table. */
export function AllowlistTabSkeleton() {
  return (
    <Busy label="Loading the allowlist" testid="admin-allowlist-skeleton">
      <LeadSkeleton width={k.w420} />
      <div className={cx("card", a.flush)}>
        <div className={cx(a.toolbar, k.wrap)}>
          <B className={cx(k.field, k.allowSearch)} />
          <B className={cx(k.field, k.w240)} />
          <B className={cx(k.btnSm, k.w72)} />
        </div>
        <div className={k.filterRow}>
          {[k.w56, k.w80, k.w72, k.w88, k.w104, k.w72].map((width, i) => (
            <B key={i} className={cx(k.chip, width)} />
          ))}
          <div className={k.spacer} />
          <B className={cx(k.btnSm, k.w140)} />
        </div>
        <TableSkeleton columns={ALLOWLIST_COLUMNS} />
      </div>
    </Busy>
  );
}

const HISTORY_COLUMNS: SkeletonColumn[] = [
  { label: "Subject", cell: "text" },
  { label: "Audience", cell: "dim" },
  { label: "Status", cell: "chip" },
  { label: "Delivered", cell: "num" },
  { label: "Date", cell: "date" },
];

/** Email: the compose and preview cards side by side, then the history. */
export function EmailTabSkeleton() {
  return (
    <Busy label="Loading email broadcasts" testid="admin-email-skeleton">
      <div className={k.emailGrid}>
        <div className={cx("card", k.panel)}>
          <B className={cx(k.text, k.w64, k.labelGap)} />
          <div className={k.fieldGap}>
            <div className={k.fieldLabel}>
              <B className={cx(k.text, k.w56)} />
              <B className={cx(k.text, k.w40)} />
            </div>
            <B className={cx(k.field, k.wFull)} />
          </div>
          <div className={k.fieldGap}>
            <div className={k.fieldLabel}>
              <B className={cx(k.text, k.w40)} />
              <B className={cx(k.text, k.w56)} />
            </div>
            <B className={k.textarea} />
            <B className={cx(k.textSm, k.wFull)} />
            <B className={cx(k.textSm, k.wHalf)} />
          </div>
          <div className={k.stack}>
            <B className={cx(k.text, k.w64)} />
            {[0, 1, 2].map((i) => <B key={i} className={k.option} />)}
          </div>
          <div className={k.buttons}>
            <B className={cx(k.btn, k.w128)} />
            <B className={cx(k.btn, k.w104)} />
          </div>
        </div>
        <div className={cx("card", k.panel)}>
          <B className={cx(k.text, k.w56, k.labelGap)} />
          <div className={k.previewBox}>
            <div className={k.previewSubject}>
              <B className={cx(k.textLg, k.w200)} />
            </div>
            <div className={k.previewFrame}>
              <B className={cx(k.textLg, k.wHalf)} />
              <B className={cx(k.text, k.wFull)} />
              <B className={cx(k.text, k.wMost)} />
              <B className={cx(k.text, k.wHalf)} />
              <B className={cx(k.btn, k.w128)} />
            </div>
          </div>
        </div>
      </div>
      <div className={cx("card", a.flush)}>
        <div className={k.cardHead}>
          <B className={cx(k.text, k.w80)} />
        </div>
        <TableSkeleton columns={HISTORY_COLUMNS} rows={3} />
      </div>
    </Busy>
  );
}

/** One catalog card: badge art, name and chips, description, meta, actions. */
function AchievementCardSkeleton({ row }: { row: number }) {
  return (
    <div className={cx("card", w.card)}>
      <div className={w.cardTop}>
        <B className={k.badge} />
        <div className={w.cardBody}>
          <div className={w.cardTitleRow}>
            <B className={cx(k.text, pick(row, [k.w120, k.w96, k.w140]))} />
            <B className={cx(k.chip, k.w56)} />
            <B className={cx(k.chip, k.w72)} />
          </div>
          <B className={cx(k.textSm, k.wFull)} />
          <B className={cx(k.textSm, pick(row, [k.wMost, k.wHalf]))} />
          <B className={cx(k.textSm, k.w160)} />
        </div>
      </div>
      <div className={w.cardActions}>
        <B className={cx(k.btnSm, k.w40)} />
        <B className={cx(k.btnSm, k.w64)} />
      </div>
    </div>
  );
}

/** Achievements: the counts, the filters card and the live catalog's grid. */
export function AchievementsTabSkeleton() {
  return (
    <Busy label="Loading achievements" testid="admin-achievements-skeleton" className={w.root}>
      <LeadSkeleton width={k.w200} className={w.summary} />
      <div className={cx("card", w.filters)}>
        <B className={cx(k.field, w.search)} />
        <B className={cx(k.btnSm, k.w120)} />
        <B className={cx(k.btnSm, k.w104)} />
      </div>
      <section className={w.section}>
        <div className={w.sectionHead}>
          <B className={k.sectionTitle} />
          <B className={cx(k.chip, k.w32)} />
        </div>
        <div className={w.grid}>
          {Array.from({ length: 6 }, (_, i) => <AchievementCardSkeleton key={i} row={i} />)}
        </div>
      </section>
    </Busy>
  );
}

/** The XP rules card: its head, then a label, an amount and a toggle per rule. */
export function XpRulesSkeleton() {
  return (
    <Busy label="Loading XP rules" testid="admin-xp-rules-skeleton" className={cx("card", w.rules)}>
      <div className={w.rulesHead}>
        <B className={cx(k.text, k.w96)} />
      </div>
      {[k.w140, k.w120, k.w160, k.w104].map((width, i) => (
        <div key={i} className={w.rule}>
          <div className={k.spacer}>
            <B className={cx(k.text, width)} />
          </div>
          <B className={cx(k.field, k.w88)} />
          <B className={cx(k.text, k.w64)} />
        </div>
      ))}
    </Busy>
  );
}

/** Flags: the intro line, then two groups of flag rows. */
export function FlagsTabSkeleton() {
  return (
    <Busy label="Loading feature flags" testid="admin-flags-skeleton" className="flags">
      <div className="flags__intro">
        <B className={cx(k.text, k.w420)} />
        <B className={k.icon} />
      </div>
      {[3, 4].map((count, g) => (
        <section key={g} className="flags__group">
          <B className={cx(k.text, g === 0 ? k.w64 : k.w88)} />
          <div className="card flags__list">
            {Array.from({ length: count }, (_, r) => (
              <div key={r} className={cx("flag-row", k.flagRow)}>
                <div className="flag-row__main">
                  <B className={cx(k.textLg, pick(r, [k.w160, k.w120, k.w180]))} />
                  <B className={cx(k.textSm, k.w280)} />
                </div>
                <div className="flag-row__chips">
                  {r % 2 === 0 && <B className={cx(k.chip, k.w56)} />}
                </div>
                <B className={cx(k.textSm, k.w80)} />
                <div className={k.flagState}>
                  <B className={cx(k.text, k.w32)} />
                  <B className={k.toggle} />
                </div>
                <B className={k.icon} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </Busy>
  );
}
