"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { useToast } from "@/components/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import {
  adminPasskeyOverview, listMyPasskeys, removeMyPasskey, resetAdminPasskeys,
  type AdminPasskeyStatus, type MyPasskeys,
} from "@/lib/api";
import { adminErrorMessage } from "@/lib/adminErrors";
import { ApiError } from "@/lib/apiError";
import { addPasskey, PasskeyError } from "@/lib/passkeys";
import { onReauthResolved, REAUTH_REQUIRED, startReauth } from "@/lib/reauth";
import { relativeTime } from "./flagLabels";
import s from "../Admin.module.css";

/**
 * Admin → Passkeys (backend services/admin_passkeys/). Two parts:
 *
 * - Your passkeys: add one (Touch ID, Windows Hello, a phone or a security
 *   key) or remove one. Adding your first needs a Google sign-in from the
 *   last 30 minutes; adding or removing one after that needs a passkey check
 *   that recent, so the banner may ask for one first.
 * - Admins: who has a passkey, for the rollout (turn on the `admin_passkeys`
 *   flag once everyone has one) and for recovery (remove a lost device's
 *   passkeys; that admin adds a new one after a fresh Google sign-in).
 */

const TH = "py-2.5 px-4 font-medium text-text-muted whitespace-nowrap text-left";
const TD = "py-2.5 px-4";

function lastUsed(iso: string | null): string {
  return iso ? relativeTime(iso) : "never";
}

export function PasskeysTab() {
  const toast = useToast();
  const [mine, setMine] = React.useState<MyPasskeys | null>(null);
  const [admins, setAdmins] = React.useState<AdminPasskeyStatus[] | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [resetting, setResetting] = React.useState<AdminPasskeyStatus | null>(null);

  const load = React.useCallback(async () => {
    try {
      setMine(await listMyPasskeys());
      setAdmins((await adminPasskeyOverview()).admins);
    } catch (err) {
      toast.error(adminErrorMessage("Load failed", err));
    }
  }, [toast]);
  React.useEffect(() => { void load(); }, [load]);
  React.useEffect(() => onReauthResolved(() => { void load(); }), [load]);

  const add = async () => {
    setAdding(true);
    try {
      const passkey = await addPasskey();
      toast.success(`Passkey added: ${passkey.name}`);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) startReauth();
      else toast.error(err instanceof PasskeyError ? err.message : adminErrorMessage("Couldn't add a passkey", err));
    } finally {
      setAdding(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await removeMyPasskey(id);
      toast.success("Passkey removed");
      await load();
    } catch (err) {
      toast.error(adminErrorMessage("Remove failed", err));
    }
  };

  const reset = async (admin: AdminPasskeyStatus) => {
    try {
      const { removed } = await resetAdminPasskeys(admin.user_id);
      toast.success(`Removed ${removed} passkey${removed === 1 ? "" : "s"} for ${admin.email ?? admin.user_id}`);
      setResetting(null);
      await load();
    } catch (err) {
      toast.error(adminErrorMessage("Reset failed", err));
    }
  };

  const missing = (admins ?? []).filter((a) => a.passkeys === 0).length;

  return (
    <div className="flex flex-col gap-6" data-testid="admin-passkeys">
      <section className="flex flex-col gap-3">
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-semibold m-0">Your passkeys</h2>
            <p className="text-sm text-text-dim mt-1 mb-0">
              A passkey is your fingerprint, face or device PIN on this computer, your phone, or a security key.
              {mine?.enforced
                ? " Admin pages ask for one every 7 days, and again before risky actions."
                : " Passkeys aren't required yet: add one now so you're ready when they are."}
            </p>
          </div>
          <Button variant="primary" data-testid="admin-passkeys-add" disabled={adding} onClick={() => void add()}>
            {adding ? "Waiting for your passkey…" : "Add a passkey"}
          </Button>
        </div>
        {mine && mine.passkeys.length === 0 && (
          <div className="card p-6 text-md text-text-muted" data-testid="admin-passkeys-none">
            You have no passkeys yet.
          </div>
        )}
        {mine && mine.passkeys.length > 0 && (
          <ul className="card p-0 m-0 list-none" data-testid="admin-passkeys-mine">
            {mine.passkeys.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5 px-4 border-b border-border last:border-b-0">
                <span className="font-medium">{p.name}</span>
                {p.backed_up && <Chip>Synced</Chip>}
                <span className="text-sm text-text-dim flex-1">
                  Added {relativeTime(p.created_at)} · last used {lastUsed(p.last_used_at)}
                </span>
                <Button size="sm" data-testid={`admin-passkeys-remove-${p.id}`} onClick={() => void remove(p.id)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold m-0">Admins</h2>
          <p className="text-sm text-text-dim mt-1 mb-0" data-testid="admin-passkeys-status">
            {mine?.enforced
              ? "Passkeys are required for admin (the admin_passkeys flag is on)."
              : missing > 0
                ? `Passkeys aren't required yet. ${missing} admin${missing === 1 ? " has" : "s have"} no passkey: turn on the admin_passkeys flag once everyone has one.`
                : "Passkeys aren't required yet. Every admin has one, so the admin_passkeys flag can be turned on."}
          </p>
        </div>
        {admins && (
          <div className="card p-0 overflow-x-auto">
            <table className="w-full border-collapse text-md" data-testid="admin-passkeys-admins">
              <thead>
                <tr className="bg-bg-subtle">
                  <th scope="col" className={TH}>Admin</th>
                  <th scope="col" className={TH}>Passkeys</th>
                  <th scope="col" className={TH}>Last used</th>
                  <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {admins.map((a) => (
                  <tr key={a.user_id} className="border-t border-border">
                    <td className={TD}>{a.email ?? a.user_id}</td>
                    <td className={TD}>{a.passkeys === 0 ? <Chip>None</Chip> : a.passkeys}</td>
                    <td className={TD}>{lastUsed(a.last_used_at)}</td>
                    <td className={`${TD} text-right`}>
                      {a.passkeys > 0 && (
                        <Button size="sm" data-testid={`admin-passkeys-reset-${a.user_id}`} onClick={() => setResetting(a)}>
                          Remove passkeys
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {resetting && (
        <Dialog open onClose={() => setResetting(null)} size="sm" title={`Remove ${resetting.email ?? "this admin"}'s passkeys?`}>
          <p className={s.dialogBody}>
            For a lost or replaced device. All {resetting.passkeys} of their passkeys stop working at once. They can add a
            new one after signing in with Google again.
          </p>
          <div className={s.dialogActions}>
            <Button onClick={() => setResetting(null)}>Cancel</Button>
            <Button variant="primary" data-testid="admin-passkeys-reset-confirm" onClick={() => void reset(resetting)}>
              Remove passkeys
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
