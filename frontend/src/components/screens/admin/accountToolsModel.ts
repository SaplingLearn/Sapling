import type {
  AccountTableCounts, AdminAccountSummary, AdminAccountsMeta, AdminCopyPreview, AdminUserListItem, SeedSource,
} from "@/lib/types";
import type { CountSection } from "@/components/seed/SeedResultPanel";
import { itemTotal, items } from "@/components/seed/seedSummary";

/** The pure state behind `AccountToolsDialog` (see that file for the flow). */

export type Action = "seed" | "wipe" | "push" | "pull";

export type ReviewData =
  | { kind: "local"; summary: AdminAccountSummary }
  | { kind: "copy"; preview: AdminCopyPreview };

export type ReviewState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: ReviewData };

/** A run's end, shown in the dialog. `sections` in seedSummary's words. */
export type Outcome =
  | { kind: "success"; action: Action; heading: string; sections: CountSection[] }
  | { kind: "error"; action: Action; message: string; detail: string | null };

export const UNREADABLE = "Unreadable record";

/**
 * What the admin types to confirm, and the name the dialog uses for the
 * account. An undecryptable row has no email to type; its id is the
 * next-best unambiguous handle, and it is named "Unreadable record" (the
 * Users table's word for it), with the id shown under the title.
 */
export function accountHandles(user: AdminUserListItem): {
  target: string;
  targetIsEmail: boolean;
  who: string;
  unreadable: boolean;
} {
  const email = (user.email ?? "").trim();
  const target = email || user.id;
  const targetIsEmail = Boolean(email);
  const unreadable = Boolean(user.undecryptable) || (!user.name && !email);
  const who = user.name || email || UNREADABLE;
  return { target, targetIsEmail, who, unreadable };
}

/** A loaded copy review whose source or destination account doesn't exist. */
export function isCopyBlocked(review: ReviewState | null): boolean {
  return review?.status === "ready" && review.data.kind === "copy"
    ? !review.data.preview.source.summary.exists || !review.data.preview.destination.summary.exists
    : false;
}

/**
 * The sources the admin seed can write: the majors. A current backend lists
 * them in `sources` (with blurb and contents); an older one only in `majors`.
 * The local demo is the local seed's, not this route's.
 */
export function seedSources(meta: AdminAccountsMeta | null): SeedSource[] {
  if (!meta) return [];
  const listed = meta.sources && meta.sources.length > 0 ? meta.sources : meta.majors;
  return listed
    .filter((s) => (s.kind ?? "major") === "major")
    .map((s) => ({ ...s, kind: "major" as const }));
}

/** The selected source, the peer environment, and this environment, off `/meta`. */
export function metaView(meta: AdminAccountsMeta | null, sourceKey: string) {
  return {
    selectedSource: seedSources(meta).find((m) => m.key === sourceKey) ?? null,
    peer: meta?.sync.peer_env ?? null,
    env: meta?.env ?? "",
  };
}

/** The source to select after `/meta` loads: the current one if still offered, else the first. */
export function keepOrFirst(meta: AdminAccountsMeta, current: string): string {
  const list = seedSources(meta);
  return current && list.some((s) => s.key === current) ? current : list[0]?.key ?? "";
}

/** The final button runs only with a loaded, unblocked review, the typed handle, and nothing running. */
export function canConfirmReview({ ready, armed, busy, blocked, meta }: {
  ready: ReviewData | null;
  armed: boolean;
  busy: boolean;
  blocked: boolean;
  meta: AdminAccountsMeta | null;
}): boolean {
  return ready !== null && armed && !busy && !blocked && meta !== null;
}

/** The counts a finished run shows, by action, in seedSummary's words. */
export function seedOutcome(who: string, label: string, r: { created: AccountTableCounts; wiped: AccountTableCounts }): Outcome {
  return {
    kind: "success",
    action: "seed",
    heading: `${label} is on ${who}'s account`,
    sections: [
      { label: "Added", counts: r.created, testid: "admin-account-result-added" },
      { label: "Replaced", counts: r.wiped, testid: "admin-account-result-replaced" },
    ],
  };
}

export function wipeOutcome(who: string, wiped: AccountTableCounts): Outcome {
  return {
    kind: "success",
    action: "wipe",
    heading: `${who}'s study data is wiped`,
    sections: [{ label: "Removed", counts: wiped, testid: "admin-account-result-removed" }],
  };
}

export function copyOutcome(who: string, action: "push" | "pull", peerEnv: string, counts: AccountTableCounts): Outcome {
  return {
    kind: "success",
    action,
    heading: action === "push" ? `Copied ${who} to ${peerEnv}` : `Copied ${who} from ${peerEnv}`,
    sections: [{ label: "Copied", counts, testid: "admin-account-result-copied" }],
  };
}

/** One line for a toast (a run that ended after its dialog was closed). */
export function outcomeToast(o: Extract<Outcome, { kind: "success" }>): string {
  const parts = o.sections.map((s) => `${s.label.toLowerCase()} ${items(itemTotal(s.counts))}`);
  return `${o.heading}: ${parts.join(", ")}.`;
}
