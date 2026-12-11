# Admin passkeys: rollout and recovery

Admin passkeys are the admin console's second factor (design and guarantees:
`SECURITY.md` §2.1.1; code: `backend/services/admin_passkeys/`). They are
behind the global `admin_passkeys` flag, seeded **off**.

| | Flag off (default) | Flag on |
| --- | --- | --- |
| Admin pages | Google sign-in within 3 days | Passkey check within 7 days |
| Risky actions (roles, broadcasts, flags, wipes, access changes) | Google sign-in within 30 min | Passkey check within 30 min |
| Adding a first passkey | Google sign-in within 30 min | same |
| Adding another passkey, removing one | Passkey check within 30 min | same |

## Rollout

1. Deploy. The migration (`20261211111855_admin_passkeys.sql`) adds the two
   tables and the flag row (off). Nothing changes for admins yet.
2. Every admin opens **Admin → Passkeys** and clicks **Add a passkey**
   (Touch ID, Windows Hello, a phone or a security key). Adding one asks for a
   Google sign-in first if theirs is older than 30 minutes. A second passkey
   (a phone as a spare) is worth adding.
3. Check the **Admins** table on the same tab: every admin should show at least
   one passkey. The status line says how many still have none.
4. Turn the flag on: **Admin → Flags → admin_passkeys → on** (a risky action,
   so it asks for a recent step-up). Other replicas pick it up in about 5 s.
5. Confirm: reload the admin console. With a fresh passkey check nothing
   happens; otherwise the banner asks for **Verify with passkey**.

An admin who had no passkey when the flag went on sees **Set up a passkey for
admin**; they add one there (after a Google sign-in if needed).

## Kill switch

If passkeys lock admins out (a broken deploy, a browser regression), set
`SAPLING_FLAG_ADMIN_PASSKEYS=off` on the API service (and the worker, which
shares every flag kill switch, `.railway/railway.ts`) and redeploy. It beats
the stored flag value, and admins fall back to the Google step-up. Turning the
flag off in Admin → Flags does the same without a deploy, if an admin can
still get in.

## Recovery: a lost or replaced device

- **Another admin can get in:** Admin → Passkeys → the admin's row →
  **Remove passkeys** (needs that admin's own passkey check within 30 min).
  Audited as `passkey.reset`.
- **No admin can get in** (the only admin lost every passkey): from `backend/`
  against the environment's env file:

  ```
  dotenv -f .env.production run -- python -m scripts.admin_passkeys list
  dotenv -f .env.production run -- python -m scripts.admin_passkeys reset --user-id <id>         # dry run
  dotenv -f .env.production run -- python -m scripts.admin_passkeys reset --user-id <id> --yes
  ```

  Audited as `passkey.reset` with actor `ops:script`. Or use the kill switch
  above.

Either way the admin then signs in with Google and adds a new passkey; with no
passkey left, a Google sign-in within 30 minutes is enough to add the first.

## Caveats

- A passkey works only on `WEBAUTHN_RP_ID` (default: `FRONTEND_URL`'s host) and
  its subdomains. Worker preview URLs and `127.0.0.1` cannot run a ceremony, so
  with the flag on the admin console does not work there. Production and
  staging passkeys are separate.
- Signing out revokes the passkey check along with every session; the next
  admin page asks for a passkey again.
- A newly granted admin bootstraps the same way as a reset one: Google sign-in,
  then a first passkey. Grant the role only to people you trust to do that
  promptly.
