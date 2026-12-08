import { ConnectedAccountsLoading } from "@/components/screens/ConnectedAccounts";

// /settings/connections' first paint: its own page in the "Checking…" state.
// The Profile form's loading.tsx sits in settings/(main)/, so it never stands
// in front of this route.
export default function Loading() {
  return <ConnectedAccountsLoading />;
}
