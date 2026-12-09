import { AdminConsoleSkeleton } from "@/components/screens/admin/AdminSkeletons";

// The admin console's first paint, on a full load and on every navigation to
// it: the console's own frame (top bar, tabs, the users table), not the
// shell's generic skeleton.
export default function AdminLoading() {
  return <AdminConsoleSkeleton />;
}
