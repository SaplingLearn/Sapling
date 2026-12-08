import { Settings } from "@/components/screens/Settings";

// In the (main) route group so its loading.tsx wraps /settings alone: one in
// settings/ would also stand in front of /settings/connections.
export default function SettingsPage() {
  return <Settings />;
}
