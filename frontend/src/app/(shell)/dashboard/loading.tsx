import { DashboardSkeleton } from "@/components/dashboard/DashboardSkeleton";

// The dashboard's first paint, on a full load and on every navigation to it:
// the page's own skeleton, not the shell's generic one (loading.tsx above).
export default function DashboardLoading() {
  return <DashboardSkeleton />;
}
