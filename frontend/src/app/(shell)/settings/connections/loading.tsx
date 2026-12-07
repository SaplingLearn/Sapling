import { ConnectedAccountsLoading } from "@/components/screens/ConnectedAccounts";

// /settings/connections' first paint: its own page in the "Checking…" state,
// not the Settings form above it (settings/loading.tsx would otherwise apply).
export default function Loading() {
  return <ConnectedAccountsLoading />;
}
