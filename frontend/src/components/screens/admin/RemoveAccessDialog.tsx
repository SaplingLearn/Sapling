"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui/Button";
import type { AdminUserListItem as AdminUser } from "@/lib/types";
import s from "../Admin.module.css";

/** In-page confirm for "Remove access" (never window.confirm). The middleware
 *  re-checks approval via /api/auth/me on every app page request, so the copy
 *  says they lose access on their next page load: the session itself isn't
 *  revoked, so "signed out" would overstate it. */
export function RemoveAccessDialog({ user, onCancel, onConfirm }: {
  user: AdminUser | null;
  onCancel: () => void;
  onConfirm: (u: AdminUser) => Promise<void>;
}) {
  const [saving, setSaving] = React.useState(false);
  if (!user) return null;
  const who = user.name || user.email;

  const confirm = async () => {
    setSaving(true);
    try { await onConfirm(user); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open onClose={onCancel} size="sm" title={`Remove ${who}'s access?`}>
      <p data-testid="admin-user-remove-body" className={s.dialogBody}>
        They&apos;ll lose access to Sapling the next time they load a page, and move to the Allowlist as a
        signup. Their account and data are kept, and approving them on the Allowlist lets them back in when
        they next sign in.
      </p>
      <div className={s.dialogActions}>
        <Button data-testid="admin-user-remove-cancel" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" data-testid="admin-user-remove-confirm" disabled={saving} onClick={() => void confirm()}>
          {saving ? "Removing…" : "Remove access"}
        </Button>
      </div>
    </Dialog>
  );
}
